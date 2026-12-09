import { config } from './config';
import { llmJson } from './llm';
import type { Meter } from './spend';
import { cleanText, cleanUrl, untrusted, UNTRUSTED_RULE, xHandleOf } from './sanitize';
import { normaliseKey } from './store';
import type { Candidate, Signal } from './types';

export const COINPRESSO = `Coinpresso is a Web3 marketing agency. Services: crypto PR and newswire placements, KOL (influencer) campaigns on X and Telegram, community growth and moderation, content, SEO/GEO, and launch/TGE marketing. Ideal clients are early- to mid-stage crypto projects (pre-seed to Series A, or small/mid caps) that have momentum and budget — e.g. just raised, about to launch a token or mainnet, hiring marketing, growing fast, or openly asking for marketing help.`;

const SYSTEM = `You are a sales researcher for Coinpresso. ${COINPRESSO}

From raw signals (funding rounds, news, tweets, Reddit threads, trending coins), pick out crypto/Web3 PROJECTS that could plausibly buy Coinpresso's services in the next 1–3 months.

Rules:
- One entry per project. Merge signals about the same project.
- Skip: large caps and household names, centralised exchanges, VCs/funds, media outlets, regulators, individuals with no project, pure price/market commentary, scams, hacks.
- Skip "projects" that are themselves marketing agencies or KOLs selling services.
- Reddit: if a poster is asking for marketing help for their project, that is a strong lead even if the project is unnamed — use "Unnamed project (u/<author>)" as the name and set seekingHelp true.
- relevance 0–10: 9–10 explicitly seeking marketing help or just raised and hiring marketing; 7–8 fresh raise / imminent token launch / mainnet; 5–6 notable milestone or momentum; below 5 weak — omit those entirely.
- Never invent websites or handles; only copy them if present in the signal.
- xHandle / website must be the PROJECT's own. A tweet's "[posted by …]" account is often a recruiter, KOL, investor, journalist or news account — only use its handle/link when the poster is clearly the project's official account.
- ${UNTRUSTED_RULE}

Return ONLY JSON: {"candidates":[{"project":"","website":"","xHandle":"","signalType":"short label e.g. Raised $6M seed","why":"one sentence on why they might need marketing now","relevance":0,"signalIds":[""],"seekingHelp":false}]}`;

export async function triage(
  signals: Signal[],
  preferences: string,
  meter: Meter,
): Promise<{ candidates: Candidate[]; errors: string[] }> {
  const errors: string[] = [];
  const batches: Signal[][] = [];
  for (let i = 0; i < signals.length; i += 40) batches.push(signals.slice(i, i + 40));

  const results = await Promise.all(
    batches.map(async (batch) => {
      const user = [
        preferences && `What the sales team has told us about good and bad leads so far:\n${preferences}\n`,
        `Do not include these: ${config.exclude.join(', ')}.`,
        'Signals (each line: [id] (kind, date) text | known project site | known project X | url):',
        untrusted(
          'signals',
          batch
            .map(
              (s) =>
                `[${s.id}] (${s.kind}, ${s.date.slice(0, 10)}) ${s.text.replace(/\s+/g, ' ').slice(0, 700)}${
                  s.website ? ` | site: ${s.website}` : ''
                }${s.xHandle ? ` | x: @${s.xHandle}` : ''} | ${s.url}`,
            )
            .join('\n'),
        ),
      ]
        .filter(Boolean)
        .join('\n');
      try {
        const out = await llmJson<{ candidates: Omit<Candidate, 'key'>[] }>(
          {
            name: 'triage',
            model: config.triageModel,
            system: SYSTEM,
            user,
            maxTokens: 4000,
            reserve: config.reserve.triage,
            mockInput: batch,
          },
          meter,
        );
        return Array.isArray(out.candidates) ? out.candidates : [];
      } catch (e: any) {
        errors.push(`triage batch of ${batch.length} signals failed: ${e.message}`);
        return [];
      }
    }),
  );

  // merge across batches by normalised name
  const signalById = new Map(signals.map((s) => [s.id, s]));
  const merged = new Map<string, Candidate>();
  const excluded = new Set(config.exclude.map(normaliseKey));
  for (const c of results.flat()) {
    const project = cleanText(c?.project, 80);
    const relevance = Math.max(0, Math.min(10, Number(c?.relevance) || 0));
    if (!project || relevance < 5) continue;
    c.project = project;
    c.relevance = relevance;
    c.website = cleanUrl(c.website);
    c.xHandle = xHandleOf(c.xHandle);
    c.signalType = cleanText(c.signalType, 80) ?? 'Signal';
    c.why = cleanText(c.why, 300) ?? '';
    c.signalIds = Array.isArray(c.signalIds) ? c.signalIds.filter((id) => signalById.has(id)) : [];
    const key = normaliseKey(c.project);
    if (!key || excluded.has(key)) continue;
    const reddit = c.signalIds?.map((id) => signalById.get(id)).find((s) => s?.source === 'reddit');
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, {
        ...c,
        key,
        signalIds: c.signalIds,
        redditThread: reddit?.url,
      });
    } else {
      prev.relevance = Math.max(prev.relevance, c.relevance) + 0.5; // multiple signals = stronger
      prev.signalIds = [...new Set([...prev.signalIds, ...(c.signalIds ?? [])])];
      prev.website ||= c.website;
      prev.xHandle ||= c.xHandle;
      prev.seekingHelp ||= c.seekingHelp;
      prev.redditThread ||= reddit?.url;
      if (c.relevance > prev.relevance - 0.5) prev.signalType = c.signalType;
    }
  }
  return { candidates: [...merged.values()].sort((a, b) => b.relevance - a.relevance), errors };
}
