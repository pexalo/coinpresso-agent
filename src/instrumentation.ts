/**
 * Runs once when the Next.js server starts. Used to start background jobs that must not
 * depend on someone having the dashboard open — today, Lead Generator's daily run.
 *
 * Production only by default (Railway). Set LEADS_SCHEDULER=1 to run it under `next dev`,
 * or LEADS_SCHEDULER=0 to switch it off anywhere.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const flag = process.env.LEADS_SCHEDULER?.trim();
  const on = flag ? flag === '1' : process.env.NODE_ENV === 'production';
  if (!on) return;
  const { startLeadScheduler } = await import('./lib/leads/scheduler');
  startLeadScheduler();
}
