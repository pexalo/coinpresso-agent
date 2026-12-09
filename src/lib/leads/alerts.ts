import { config } from './config';
import { appSettings } from './runtime';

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
