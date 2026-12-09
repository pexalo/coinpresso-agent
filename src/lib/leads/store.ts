import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { localDay } from './time';
import type { Lead, RunRecord } from './types';

/** Small JSON-file store under DATA_DIR (same approach as the Coinpresso platform). */
function file(name: string) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  return path.join(config.dataDir, name);
}

function read<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function write(name: string, value: unknown) {
  const f = file(name);
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, f); // atomic
}

export interface BudgetSettings {
  monthlyBudgetUsd: number;
  dailyBudgetUsd: number;
  /** spread the monthly budget evenly over the days left */
  pace: boolean;
  /** kill switch — no paid calls at all */
  paused: boolean;
  /** Telegram alert when the month passes this % of budget */
  alertPct: number;
  /** month -> highest alert % already sent */
  alertsSent?: Record<string, number>;
}

export interface DayLedger {
  total: number;
  lines: Record<string, number>;
}

export const store = {
  leads: () => read<Lead[]>('leads.json', []),
  saveLeads: (l: Lead[]) => write('leads.json', l),
  addLeads(newLeads: Lead[]) {
    const all = store.leads();
    all.push(...newLeads);
    store.saveLeads(all);
  },
  updateLead(id: string, patch: Partial<Lead>) {
    const all = store.leads();
    const i = all.findIndex((l) => l.id === id);
    if (i < 0) return undefined;
    all[i] = { ...all[i], ...patch };
    store.saveLeads(all);
    return all[i];
  },
  updateLeads(patches: Record<string, Partial<Lead>>) {
    const all = store.leads();
    let n = 0;
    for (const l of all) {
      const p = patches[l.id];
      if (p) {
        Object.assign(l, p);
        n++;
      }
    }
    if (n) store.saveLeads(all);
    return n;
  },

  runs: () => read<RunRecord[]>('runs.json', []),
  saveRun(run: RunRecord) {
    const all = store.runs().filter((r) => r.id !== run.id);
    all.unshift(run);
    write('runs.json', all.slice(0, 200));
  },

  /** projects already handled: key -> ISO date last seen */
  seen: () => read<Record<string, string>>('seen.json', {}),
  markSeen(keys: string[]) {
    if (!keys.length) return;
    const s = store.seen();
    const now = new Date().toISOString();
    for (const k of keys) s[k] = now;
    write('seen.json', s);
  },

  /** spend ledger by LOCAL day, split by line (research, web_search, x_posts…) */
  ledger(): Record<string, DayLedger> {
    const raw = read<Record<string, number | DayLedger>>('spend.json', {});
    const out: Record<string, DayLedger> = {};
    for (const [day, v] of Object.entries(raw)) out[day] = typeof v === 'number' ? { total: v, lines: { unknown: v } } : v;
    return out;
  },
  addSpend(line: string, usd: number) {
    const l = store.ledger();
    const day = localDay();
    const d = (l[day] ??= { total: 0, lines: {} });
    d.total = +(d.total + usd).toFixed(5);
    d.lines[line] = +((d.lines[line] ?? 0) + usd).toFixed(5);
    write('spend.json', l);
  },

  budget(): BudgetSettings {
    return {
      monthlyBudgetUsd: config.monthlyBudgetUsd,
      dailyBudgetUsd: config.dailyBudgetUsd,
      pace: true,
      paused: false,
      alertPct: 80,
      ...read<Partial<BudgetSettings>>('settings.json', {}),
    };
  },
  saveBudget(patch: Partial<BudgetSettings>) {
    write('settings.json', { ...store.budget(), ...patch });
  },

  /** random per-install secret for signing dashboard sessions */
  sessionSecret() {
    const f = file('session-secret');
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      const s = crypto.randomUUID() + crypto.randomUUID();
      fs.writeFileSync(f, s, { mode: 0o600 });
      return s;
    }
  },
};

/** Cross-process lock so the service and `npm run run:once` can never run at the same time. */
export const runLock = {
  path: () => file('run.lock'),
  acquire(): { ok: true } | { ok: false; holder: string } {
    const p = runLock.path();
    try {
      fs.writeFileSync(p, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
      return { ok: true };
    } catch {
      let holder = 'unknown';
      try {
        const cur = JSON.parse(fs.readFileSync(p, 'utf8'));
        holder = `pid ${cur.pid} since ${cur.at}`;
        const alive = (() => {
          try {
            process.kill(cur.pid, 0);
            return true;
          } catch {
            return false;
          }
        })();
        const stale = Date.now() - new Date(cur.at).getTime() > 3 * 3600_000;
        if (!alive || stale) {
          fs.rmSync(p, { force: true });
          return runLock.acquire();
        }
      } catch {
        fs.rmSync(p, { force: true });
        return runLock.acquire();
      }
      return { ok: false, holder };
    }
  },
  release() {
    try {
      const cur = JSON.parse(fs.readFileSync(runLock.path(), 'utf8'));
      if (cur.pid === process.pid) fs.rmSync(runLock.path(), { force: true });
    } catch {
      /* already gone */
    }
  },
};

export function normaliseKey(name: string) {
  // Reddit posters with no project name stay distinct per author
  const reddit = name.match(/^unnamed project \(u\/([\w-]+)\)/i);
  if (reddit) return `reddit-${reddit[1].toLowerCase()}`;
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/\b(protocol|network|labs|finance|foundation|dao|io|xyz|app|inc|ltd)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}
