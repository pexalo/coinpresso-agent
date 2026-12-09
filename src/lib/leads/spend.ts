import { config } from './config';
import { store, type BudgetSettings } from './store';
import { daysInMonth, daysLeftInMonth, localDay, localMonth } from './time';

export class BudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetError';
  }
}

export interface BudgetStatus {
  settings: BudgetSettings;
  month: string;
  today: string;
  spentToday: number;
  spentMonth: number;
  spentMonthBeforeToday: number;
  /** today's cap after pacing: min(daily cap, what's left of the month / days left) */
  effectiveDailyCap: number;
  pacedDailyAllowance: number;
  monthRemaining: number;
  todayRemaining: number;
  /** what a paid call may use right now */
  available: number;
  projectedMonth: number;
  byLine: Record<string, number>;
  byDay: { day: string; total: number }[];
  blockedReason?: string;
}

/** Spend + budget, read fresh from disk so the dashboard, service and CLI agree. */
export function budgetStatus(reserved = 0): BudgetStatus {
  const settings = store.budget();
  const ledger = store.ledger();
  const month = localMonth();
  const today = localDay();
  let spentMonth = 0;
  const byLine: Record<string, number> = {};
  const byDay: { day: string; total: number }[] = [];
  for (const [day, d] of Object.entries(ledger)) {
    if (!day.startsWith(month)) continue;
    spentMonth += d.total;
    byDay.push({ day, total: d.total });
    for (const [k, v] of Object.entries(d.lines)) byLine[k] = (byLine[k] ?? 0) + v;
  }
  const spentToday = ledger[today]?.total ?? 0;
  const spentMonthBeforeToday = spentMonth - spentToday;
  const monthRemaining = Math.max(0, settings.monthlyBudgetUsd - spentMonth);
  const pacedDailyAllowance = Math.max(0, (settings.monthlyBudgetUsd - spentMonthBeforeToday) / daysLeftInMonth());
  const effectiveDailyCap = settings.pace ? Math.min(settings.dailyBudgetUsd, pacedDailyAllowance) : settings.dailyBudgetUsd;
  const todayRemaining = Math.max(0, effectiveDailyCap - spentToday);
  const available = settings.paused ? 0 : Math.max(0, Math.min(todayRemaining, monthRemaining) - reserved);
  const dayOfMonth = Number(today.slice(8, 10));
  const projectedMonth = dayOfMonth > 0 ? (spentMonth / dayOfMonth) * daysInMonth(month) : spentMonth;

  let blockedReason: string | undefined;
  if (settings.paused) blockedReason = 'Paid calls are paused on the Budget page';
  else if (monthRemaining <= 0) blockedReason = `Monthly budget $${settings.monthlyBudgetUsd} used up`;
  else if (todayRemaining <= 0) blockedReason = `Today's limit $${effectiveDailyCap.toFixed(2)} used up`;

  byDay.sort((a, b) => a.day.localeCompare(b.day));
  return {
    settings, month, today, spentToday, spentMonth, spentMonthBeforeToday, effectiveDailyCap,
    pacedDailyAllowance, monthRemaining, todayRemaining, available, projectedMonth, byLine, byDay, blockedReason,
  };
}

/**
 * Per-run cost meter with hard limits. Every paid call goes through guard(): it reserves a
 * worst-case estimate first and is refused if that could take spend past today's limit or the
 * monthly budget. Actual cost is recorded when the call returns and the reservation released.
 */
export class Meter {
  total = 0;
  breakdown: Record<string, number> = {};
  private reserved = 0;
  /** set once a call was refused, so the run can say why it stopped */
  blocked?: string;

  add(line: string, usd: number) {
    if (!usd || config.mock) return;
    this.total += usd;
    this.breakdown[line] = +((this.breakdown[line] ?? 0) + usd).toFixed(5);
    store.addSpend(line, usd);
  }

  tokens(line: string, model: string, input: number, output: number) {
    const [pin, pout] = config.prices[model] ?? [3, 15];
    this.add(line, (input * pin + output * pout) / 1_000_000);
  }

  status() {
    return budgetStatus(this.reserved);
  }

  canSpend(estimate: number) {
    if (config.mock) return true;
    const s = this.status();
    if (s.available + 1e-9 < estimate) {
      this.blocked ??= s.blockedReason ?? `Budget left ($${s.available.toFixed(2)}) is below the next call's reserve ($${estimate.toFixed(2)})`;
      return false;
    }
    return true;
  }

  /** Reserve `estimate`, run the paid call, release. Throws BudgetError if it can't be afforded. */
  async guard<T>(line: string, estimate: number, fn: () => Promise<T>): Promise<T> {
    if (!this.canSpend(estimate)) throw new BudgetError(`${line} skipped — ${this.blocked}`);
    this.reserved += estimate;
    try {
      return await fn();
    } finally {
      this.reserved -= estimate;
    }
  }

  get overBudget() {
    return !this.canSpend(Math.min(config.reserve.triage, config.reserve.research));
  }
}

/** Lead Generator spend for one month (YYYY-MM, local time), by line. */
export function leadCostsForMonth(month: string) {
  const byLine: Record<string, number> = {};
  let total = 0;
  for (const [day, d] of Object.entries(store.ledger())) {
    if (!day.startsWith(month)) continue;
    total += d.total;
    for (const [k, v] of Object.entries(d.lines)) byLine[k] = (byLine[k] ?? 0) + v;
  }
  return { byLine, total };
}
