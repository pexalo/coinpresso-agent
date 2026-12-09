import { readSettings, sendTelegram } from '@/lib/settings';
import { config } from './config';

/**
 * Lead Gen alerts go to the client's internal Telegram chat — the same bot and chat set on
 * the workspace Settings page. Never throws: an alert failing must not break a run.
 */
export async function alertsConfigured() {
  try {
    const s = await readSettings(config.clientRef);
    return !!(s.delivery.telegram.botToken && s.delivery.telegram.chatId);
  } catch {
    return false;
  }
}

export async function notify(text: string) {
  console.log(`[lead-gen alert] ${text.replace(/\n/g, ' | ')}`);
  if (config.mock) return;
  try {
    await sendTelegram(config.clientRef, `Lead Generator\n${text}`);
  } catch (e: any) {
    console.error('Lead Gen Telegram alert failed:', e.message);
  }
}
