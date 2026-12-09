import { anthropicRoute } from '@/lib/providers/routing';
import { config } from './config';
import { mockLlm } from './mock';
import type { Meter } from './spend';

export interface LlmCall {
  name: 'triage' | 'research';
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  /** worst-case $ held back before the call (budget guard) */
  reserve: number;
  webSearches?: number; // >0 enables Anthropic web search with this cap
  /** passed to the mock so it can answer deterministically */
  mockInput?: unknown;
}

/** Same route as the rest of the platform: Pexalo AI gateway if configured, else direct. */
async function messages(body: Record<string, unknown>) {
  const route = anthropicRoute({ clientRef: config.clientRef, stage: 'lead-gen' });
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(route.url, {
      method: 'POST',
      headers: route.headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(240_000),
    });
    if (res.ok) return (await res.json()) as any;
    const text = await res.text().catch(() => '');
    // overloaded / rate limited / transient — two retries with backoff
    if ((res.status === 429 || res.status === 529 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    throw new Error(`Anthropic ${res.status}: ${text.slice(0, 300)}`);
  }
}

async function callOnce(call: LlmCall, maxTokens: number, meter: Meter) {
  const tools = call.webSearches
    ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: call.webSearches }]
    : undefined;
  const msgs: any[] = [{ role: 'user', content: call.user }];
  let text = '';
  let stop: string | null = null;

  // A server-side web search can pause a long turn; continue it (max 3 times) instead of
  // throwing away a call that was already paid for.
  for (let turn = 0; turn < 4; turn++) {
    const res = await messages({
      model: call.model,
      max_tokens: maxTokens,
      system: call.system,
      thinking: { type: 'disabled' }, // reasoning is billed as output — never on
      messages: msgs,
      ...(tools ? { tools } : {}),
    });
    const u = res.usage ?? {};
    meter.tokens(
      call.name,
      call.model,
      (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1,
      u.output_tokens ?? 0,
    );
    meter.add('web_search', (u.server_tool_use?.web_search_requests ?? 0) * config.webSearchPerCall);
    // citations split text into several blocks — join with "" not "\n"
    text += (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    stop = res.stop_reason;
    if (stop !== 'pause_turn') break;
    msgs.push({ role: 'assistant', content: res.content });
  }
  return { text, stop };
}

/**
 * One JSON-returning model call, behind the budget guard. If the answer was cut off at
 * max_tokens it is retried once with double the room (also budget-guarded).
 */
export async function llmJson<T>(call: LlmCall, meter: Meter): Promise<T> {
  if (config.mock) return mockLlm(call.name, call.mockInput) as T;

  const first = await meter.guard(call.name, call.reserve, () => callOnce(call, call.maxTokens, meter));
  try {
    return parseJson<T>(first.text);
  } catch (e) {
    if (first.stop !== 'max_tokens') throw e;
  }
  const second = await meter.guard(call.name, call.reserve * 1.5, () => callOnce(call, call.maxTokens * 2, meter));
  return parseJson<T>(second.text);
}

export function parseJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  if (start < 0 || end < start) throw new Error(`Model returned no JSON: ${text.slice(0, 200)}`);
  return JSON.parse(body.slice(start, end + 1)) as T;
}
