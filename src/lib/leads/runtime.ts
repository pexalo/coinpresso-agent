import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';

/**
 * Settings changed on the Lead Gen › Settings page (stored in DATA_DIR/leads/app-settings.json).
 * They override the env defaults. API keys stay in the environment — never through the browser.
 */
export interface AppSettings {
  dailyTarget?: number;
  enrichPool?: number;
  /** "HH:MM" in LEADS_TZ */
  runTime?: string;
  xMaxPostsPerRun?: number;
  exclude?: string[];
  /** Google Sheet id (or full link) of the sales tracker */
  sheetId?: string;
  /** IANA time zone for the run time, "today" and the budget day/month */
  timezone?: string;
  /** Lead Generator's own Telegram bot + chat (separate from the blog/daily report chat) */
  telegramBotToken?: string;
  telegramChatId?: string;
}

export const TIMEZONES: [string, string][] = [
  ['Asia/Bangkok', 'Indochina time — Phuket, Bangkok, Ho Chi Minh (UTC+7)'],
  ['Asia/Kuala_Lumpur', 'Kuala Lumpur, Singapore (UTC+8)'],
  ['Asia/Jakarta', 'Jakarta (UTC+7)'],
  ['Asia/Hong_Kong', 'Hong Kong (UTC+8)'],
  ['Asia/Dubai', 'Dubai (UTC+4)'],
  ['Europe/London', 'London (UTC+0/+1)'],
  ['Pacific/Auckland', 'Auckland (UTC+12/+13)'],
  ['UTC', 'UTC'],
];

export function validTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const ENV_DEFAULTS = {
  dailyTarget: config.dailyTarget,
  enrichPool: config.enrichPool,
  schedule: config.schedule,
  xMaxPostsPerRun: config.xMaxPostsPerRun,
  exclude: [...config.exclude],
  sheetId: config.sheet.spreadsheetId,
  timezone: config.timezone,
};

const file = (name: string) => {
  fs.mkdirSync(config.dataDir, { recursive: true });
  return path.join(config.dataDir, name);
};

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name: string, v: unknown) {
  const f = file(name);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(v, null, 2), { mode: 0o600 });
  fs.renameSync(`${f}.tmp`, f);
}

export const runTimeToCron = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${m} ${h} * * *`;
};
export const cronToRunTime = (cron: string) => {
  const m = cron.trim().match(/^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/);
  return m ? `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}` : undefined;
};

export function appSettings(): AppSettings {
  return readJson<AppSettings>('app-settings.json', {});
}

/** Apply dashboard overrides onto the live config (call before each run and at startup). */
export function applyAppSettings() {
  const s = appSettings();
  config.dailyTarget = s.dailyTarget ?? ENV_DEFAULTS.dailyTarget;
  config.enrichPool = s.enrichPool ?? ENV_DEFAULTS.enrichPool;
  config.schedule = s.runTime ? runTimeToCron(s.runTime) : ENV_DEFAULTS.schedule;
  config.xMaxPostsPerRun = s.xMaxPostsPerRun ?? ENV_DEFAULTS.xMaxPostsPerRun;
  config.exclude = s.exclude ?? ENV_DEFAULTS.exclude;
  config.sheet.spreadsheetId = s.sheetId || ENV_DEFAULTS.sheetId;
  config.timezone = s.timezone && validTimezone(s.timezone) ? s.timezone : ENV_DEFAULTS.timezone;
}

/** "https://docs.google.com/spreadsheets/d/<id>/edit…" or a bare id → id */
export function sheetIdFrom(input: string) {
  const s = input.trim();
  const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : undefined;
}

export function saveAppSettings(patch: AppSettings) {
  writeJson('app-settings.json', { ...appSettings(), ...patch });
  applyAppSettings();
}

export function resetAppSettings() {
  // keep the Telegram connection — "reset" is about the agent's tuning, not its alerts
  const { telegramBotToken, telegramChatId } = appSettings();
  writeJson('app-settings.json', { telegramBotToken, telegramChatId });
  applyAppSettings();
}

