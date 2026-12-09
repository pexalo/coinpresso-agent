import { config } from './config';
import { isRunning, ranTodayAfter, runPipeline, syncStages } from './pipeline';
import { applyAppSettings } from './runtime';
import { budgetStatus } from './spend';
import { localMinutes, simpleCronMinutes } from './time';

/**
 * In-process daily scheduler for Lead Generator. Started once from src/instrumentation.ts
 * when the Next server boots (Railway runs one long-lived instance).
 *
 * Every minute: if today's run time has passed and no run has started since then, run.
 * That single rule covers both the normal run and catching up after a redeploy or restart
 * (until 22:00). Stage sync from the sheet every 2 hours.
 */
export function startLeadScheduler() {
  const g = globalThis as any;
  if (g.__leadSchedulerStarted) return;
  g.__leadSchedulerStarted = true;

  let lastSync = 0;
  const tick = () => {
    try {
      applyAppSettings(); // run time can change on the Settings page
      const at = simpleCronMinutes(config.schedule);
      const now = localMinutes();
      if (at !== undefined && !isRunning() && now >= at && now <= 22 * 60 && !ranTodayAfter(at)) {
        const late = now - at > 10;
        if (late && !config.catchUp) return;
        if (budgetStatus().blockedReason) return; // the run would only record a budget stop
        console.log(`[lead-gen] ${late ? 'catching up today\'s missed run' : 'starting the daily run'}`);
        void runPipeline(late ? 'catchup' : 'schedule').catch((e) => console.error('[lead-gen] run failed', e));
      }
      if (Date.now() - lastSync > 2 * 3600_000) {
        lastSync = Date.now();
        void syncStages().catch((e) => console.error('[lead-gen] stage sync failed', e.message));
      }
    } catch (e: any) {
      console.error('[lead-gen] scheduler tick failed', e.message);
    }
  };
  setTimeout(tick, 30_000);
  setInterval(tick, 60_000);
  console.log(`[lead-gen] scheduler on — daily at ${config.schedule} (${config.timezone})`);
}
