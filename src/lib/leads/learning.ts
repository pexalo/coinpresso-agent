import { store } from './store';
import type { Lead } from './types';

const POSITIVE_STAGES = /responded|call booked|qualified|proposal|negotiation|closed won/i;
const NEGATIVE_STAGES = /closed lost/i;

/**
 * Turns the sales team's verdicts into a short brief that goes into every triage and research prompt.
 * Sources: 👍/👎 + notes on the dashboard, and stages Liam sets in the sheet (synced back).
 */
export function preferenceBrief(limit = 12): string {
  const leads = store.leads();
  const good: Lead[] = [];
  const bad: Lead[] = [];
  for (const l of [...leads].reverse()) {
    if (l.feedback?.verdict === 'good' || (l.stage && POSITIVE_STAGES.test(l.stage))) good.push(l);
    else if (l.feedback?.verdict === 'bad' || (l.stage && NEGATIVE_STAGES.test(l.stage))) bad.push(l);
  }
  if (!good.length && !bad.length) return '';
  const line = (l: Lead) =>
    `- ${l.project} — ${l.signal}${l.feedback?.note ? ` — note: "${l.feedback.note}"` : ''}${l.stage ? ` [stage: ${l.stage}]` : ''}`;
  return [
    good.length && `GOOD leads (find more like these):\n${good.slice(0, limit).map(line).join('\n')}`,
    bad.length && `BAD leads (avoid these patterns):\n${bad.slice(0, limit).map(line).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n');
}
