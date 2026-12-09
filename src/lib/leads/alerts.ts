import { config } from './config';
import { appSettings } from './runtime';
import { localDay } from './time';

/**
 * Lead Generator alerts go to ITS OWN Telegram bot and chat (Lead Generator → Settings),
 * not the workspace chat used by the blog and daily report. Not set = no alerts.
 * Never throws: an alert failing must not break a run.
 */
export function leadTelegram() {
  const s = appSettings();
  const token = s.telegramBotToken?.trim();
  const chatId = s.telegramChatId?.trim();
  return token && chatId ? { token, chatId } : undefined;
}

export async function alertsConfigured() {
  return !!leadTelegram();
}

export async function sendLeadTelegram(text: string): Promise<{ ok: boolean; detail: string }> {
  const t = leadTelegram();
  if (!t) return { ok: false, detail: 'Set the bot token and chat ID first.' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${t.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: t.chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15_000),
    });
    const j: any = await res.json().catch(() => ({}));
    if (res.ok && j.ok) return { ok: true, detail: 'Sent.' };
    return { ok: false, detail: `Telegram said: ${j.description ?? res.status}` };
  } catch (e: any) {
    return { ok: false, detail: e.message };
  }
}

export async function notify(text: string) {
  console.log(`[lead-gen alert] ${text.replace(/\n/g, ' | ')}`);
  if (config.mock || !leadTelegram()) return;
  const r = await sendLeadTelegram(`Lead Generator\n${text}`);
  if (!r.ok) console.error('Lead Gen Telegram alert failed:', r.detail);
}

/** Post a list of leads to the Lead Generator chat, split to stay under Telegram's 4096-char limit. */
export async function sendLeadDigest(
  leads: import('./types').Lead[],
  title: string,
  sheetUrl?: string,
): Promise<{ ok: boolean; detail: string }> {
  const day = (iso?: string) => (iso ? localDay(iso) : '');
  const blocks = leads.map((l, i) => {
    const who = [l.decisionMaker, l.decisionMakerRole].filter(Boolean).join(', ');
    const handles = [l.dmX && `X ${l.dmX}`, l.dmTelegram && `TG ${l.dmTelegram}`, l.dmEmail].filter(Boolean).join(' · ');
    return [
      `${i + 1}. ${l.project} (${l.score}) — ${l.signal}${l.signalDate ? ` · ${day(l.signalDate)}` : ''}`,
      who && `👤 ${who}${handles ? ` · ${handles}` : ''}`,
      !who && handles && `👤 ${handles}`,
      [l.website, l.projectX].filter(Boolean).length ? `🌐 ${[l.website, l.projectX].filter(Boolean).join(' · ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  });
  const footer = sheetUrl ? `\n📄 Full details, openers and sources: ${sheetUrl}` : '';
  const chunks: string[] = [];
  let cur = `${title}\n`;
  for (const b of blocks) {
    if ((cur + '\n' + b).length > 3500) {
      chunks.push(cur);
      cur = '';
    }
    cur += `\n${b}\n`;
  }
  chunks.push(cur + footer);
  for (const c of chunks) {
    const r = await sendLeadTelegram(c.trim());
    if (!r.ok) return r;
  }
  return { ok: true, detail: `Sent ${leads.length} lead(s) in ${chunks.length} message(s).` };
}
