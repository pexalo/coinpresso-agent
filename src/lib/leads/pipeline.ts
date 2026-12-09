import { recordLeadGenSpend } from '@/lib/spend-log';
import { notify, sendLeadDigest } from './alerts';
import { config } from './config';
import { newestSignal, research } from './enrich/research';
import { pool } from './http';
import { applyAppSettings } from './runtime';
import { preferenceBrief } from './learning';
import { appendLeads, existingCompanies, sheetConfigured, stagesByLeadId } from './sheet';
import { collectSignals } from './sources/index';
import { BudgetError, Meter, budgetStatus } from './spend';
import { normaliseKey, runLock, store } from './store';
import { localDay, localStamp } from './time';
import { triage } from './triage';
import type { Lead, RunRecord } from './types';

let running: Promise<RunRecord> | undefined;

export function isRunning() {
  return !!running;
}

export function runPipeline(trigger: RunRecord['trigger']): Promise<RunRecord> {
  if (running) return running;
  running = doRun(trigger).finally(() => {
    running = undefined;
  });
  return running;
}

/** Write leads that never reached the sheet (earlier write failed). Safe to repeat. */
export async function flushPendingToSheet(): Promise<{ written: number; error?: string }> {
  if (!sheetConfigured() || config.mock) return { written: 0 };
  const pending = store.leads().filter((l) => l.sheetPending);
  if (!pending.length) return { written: 0 };
  try {
    const rows = await appendLeads(pending);
    const patches: Record<string, Partial<Lead>> = {};
    for (const l of pending) if (rows[l.id]) patches[l.id] = { sheetPending: false, sheetRow: rows[l.id] };
    store.updateLeads(patches);
    return { written: Object.keys(patches).length };
  } catch (e: any) {
    return { written: 0, error: e.message };
  }
}

async function doRun(trigger: RunRecord['trigger']): Promise<RunRecord> {
  applyAppSettings(); // pick up anything changed on the Settings page
  const meter = new Meter();
  const run: RunRecord = {
    id: new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14),
    startedAt: new Date().toISOString(),
    status: 'running',
    trigger,
    mock: config.mock,
    counts: { signals: 0, candidates: 0, afterDedupe: 0, researched: 0, written: 0 },
    bySource: {},
    costUsd: 0,
    costBreakdown: {},
    errors: [],
    log: [],
  };
  const log = (m: string) => {
    run.log.push(`${localStamp(new Date().toISOString())} ${m}`);
    console.log(`[leads ${run.id}] ${m}`);
  };

  // one run at a time across the service AND the CLI
  const lock = runLock.acquire();
  if (!lock.ok) {
    run.status = 'failed';
    run.errors.push(`Another run is already in progress (${lock.holder}) — skipped`);
    run.finishedAt = new Date().toISOString();
    store.saveRun(run);
    return run;
  }
  store.saveRun(run);

  try {
    // 0. retry leads whose sheet write failed last time
    const flushed = await flushPendingToSheet();
    if (flushed.written) log(`retried ${flushed.written} lead(s) that hadn't reached the sheet`);
    if (flushed.error) run.errors.push(`Retry of earlier sheet write failed: ${flushed.error}`);

    const before = budgetStatus();
    if (before.blockedReason) throw new BudgetError(`${before.blockedReason} — run skipped`);
    log(`budget: $${before.available.toFixed(2)} available today, $${before.monthRemaining.toFixed(2)} left this month`);

    // 1. signals
    const { signals, errors, bySource } = await collectSignals(meter);
    run.errors.push(...errors);
    run.bySource = bySource;
    run.counts.signals = signals.length;
    log(`collected ${signals.length} signals ${JSON.stringify(bySource)}`);

    // 2. triage into project candidates
    const prefs = preferenceBrief();
    const t = await triage(signals, prefs, meter);
    run.errors.push(...t.errors);
    const candidates = t.candidates;
    run.counts.candidates = candidates.length;
    log(`triage → ${candidates.length} candidate projects`);

    // 3. dedupe against the tracker and recent history
    const blocked = new Set<string>();
    const cutoff = Date.now() - config.dedupeDays * 86400_000;
    for (const [k, d] of Object.entries(store.seen())) if (new Date(d).getTime() > cutoff) blocked.add(k);
    for (const l of store.leads()) blocked.add(l.key);
    if (sheetConfigured() && !config.mock) {
      try {
        for (const c of await existingCompanies()) blocked.add(normaliseKey(c));
      } catch (e: any) {
        run.errors.push(`Could not read tracker for de-dupe: ${e.message}`);
      }
    }
    const fresh = candidates.filter((c) => !blocked.has(c.key));
    run.counts.afterDedupe = fresh.length;
    log(`${fresh.length} new after de-dupe (${candidates.length - fresh.length} already known)`);

    // 4. research the best of them — each call is budget-guarded
    // skip projects whose newest signal is too old to be worth contacting about
    const byId = new Map(signals.map((s) => [s.id, s]));
    const maxAge = config.maxSignalAgeDays * 86400_000;
    const current = fresh.filter((c) => {
      const d = newestSignal(c.signalIds.map((id) => byId.get(id)).filter((s): s is NonNullable<typeof s> => !!s));
      return !d || Date.now() - Date.parse(d) <= maxAge;
    });
    if (current.length < fresh.length) log(`skipped ${fresh.length - current.length} with signals older than ${config.maxSignalAgeDays} days`);
    const pick = current.slice(0, config.enrichPool);
    const leads: Lead[] = [];
    await pool(pick, 3, async (c) => {
      if (!meter.canSpend(config.reserve.research)) return;
      try {
        const lead = await research(c, signals, prefs, meter, run.id);
        if (lead) leads.push(lead);
      } catch (e: any) {
        if (!(e instanceof BudgetError)) run.errors.push(`research ${c.project}: ${e.message}`);
      }
    });
    run.counts.researched = leads.length;
    // only projects actually researched are parked for LEADS_DEDUPE_DAYS — failed or
    // budget-skipped candidates stay eligible for the next run
    store.markSeen(leads.map((l) => l.key));
    log(`researched ${leads.length} of ${pick.length}`);

    // 5. keep the best N and write them to the sheet
    // weak or unverifiable leads (research scored them below LEADS_MIN_SCORE) never reach Liam's sheet
    const weak = leads.filter((l) => l.score < config.minScore);
    if (weak.length) log(`dropped ${weak.length} weak lead(s) below score ${config.minScore}: ${weak.map((l) => l.project).join(', ')}`);
    const keep = leads.filter((l) => l.score >= config.minScore).sort((a, b) => b.score - a.score).slice(0, config.dailyTarget);
    if (sheetConfigured() && !config.mock && keep.length) {
      try {
        const rows = await appendLeads(keep);
        keep.forEach((l) => (l.sheetRow = rows[l.id]));
        log(`wrote ${keep.length} rows to "${config.sheet.tab}"`);
      } catch (e: any) {
        keep.forEach((l) => (l.sheetPending = true));
        run.errors.push(`Sheet write failed — will retry on the next run: ${e.message}`);
      }
    } else if (!sheetConfigured() && !config.mock) {
      keep.forEach((l) => (l.sheetPending = true));
      run.errors.push('Sheet not configured — leads saved to the dashboard and queued for the sheet');
    }
    store.addLeads(keep);
    run.counts.written = keep.length;
    run.status = 'done';
  } catch (e: any) {
    run.status = 'failed';
    run.errors.push(e.message);
    log(`failed: ${e.message}`);
  } finally {
    if (meter.blocked) run.budgetStop = meter.blocked;
    run.finishedAt = new Date().toISOString();
    run.costUsd = +meter.total.toFixed(4);
    run.costBreakdown = meter.breakdown;
    log(`done — $${run.costUsd.toFixed(2)} ${JSON.stringify(run.costBreakdown)}`);
    store.saveRun(run);
    runLock.release();
    if (!config.mock) {
      const b = run.costBreakdown;
      await recordLeadGenSpend(config.clientRef, {
        id: run.id,
        claudeUsd: (b.research ?? 0) + (b.triage ?? 0),
        searchUsd: b.web_search ?? 0,
        // X is paid directly on Coinpresso's card — not re-billed
      }).catch((e) => run.errors.push(`Could not add this run to API costs: ${e.message}`));
    }
    await afterRun(run);
  }
  return run;
}

async function afterRun(run: RunRecord) {
  if (config.mock) return;
  const s = budgetStatus();
  if (run.status === 'failed') {
    await notify(`❌ Run failed (${run.trigger})\n${run.errors.slice(-3).join('\n')}`);
  } else {
    await notify(
      [
        `✅ ${run.counts.written} new leads in "${config.sheet.tab}" · $${run.costUsd.toFixed(2)}`,
        run.budgetStop && `⚠️ Stopped early: ${run.budgetStop}`,
        run.errors.length ? `${run.errors.length} issue(s) — see Runs page` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
    // then the leads themselves, so Liam can work them straight from Telegram
    const runLeads = store.leads().filter((l) => l.runId === run.id).sort((a, b) => b.score - a.score);
    if (runLeads.length) {
      const sheetUrl = config.sheet.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${config.sheet.spreadsheetId}/edit` : undefined;
      await sendLeadDigest(runLeads, `📋 Today's leads — ${localDay()}`, sheetUrl).catch(() => undefined);
    }
  }
  // monthly budget threshold alerts (once per threshold per month)
  const pct = (s.spentMonth / Math.max(0.01, s.settings.monthlyBudgetUsd)) * 100;
  const sent = s.settings.alertsSent?.[s.month] ?? 0;
  const thresholds = [s.settings.alertPct, 100].filter((t) => pct >= t && t > sent);
  if (thresholds.length) {
    const t = Math.max(...thresholds);
    await notify(
      `💸 Lead Gen has used ${pct.toFixed(0)}% of this month's $${s.settings.monthlyBudgetUsd} budget ($${s.spentMonth.toFixed(2)}).${
        t >= 100 ? ' Paid calls are stopped until next month or until the budget is raised.' : ''
      }`,
    );
    store.saveBudget({ alertsSent: { ...(s.settings.alertsSent ?? {}), [s.month]: t } });
  }
}

/** Pull stages Liam set in the sheet back onto leads (feeds the learning loop). */
export async function syncStages() {
  if (!sheetConfigured() || config.mock) return 0;
  const stages = await stagesByLeadId();
  const patches: Record<string, Partial<Lead>> = {};
  for (const l of store.leads()) {
    const s = stages[l.id];
    if (s !== undefined && s !== l.stage) patches[l.id] = { stage: s };
  }
  return store.updateLeads(patches);
}

/** true if a run has already started today (local) at or after `minutes` past midnight */
export function ranTodayAfter(minutes: number) {
  const today = localDay();
  return store.runs().some((r) => {
    if (localDay(r.startedAt) !== today) return false;
    const d = new Date(r.startedAt);
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(d)
      .split(':')
      .map(Number);
    return local[0] * 60 + local[1] >= minutes - 1;
  });
}
