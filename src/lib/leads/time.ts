import { config } from './config';

/** All "days" and "months" are in LEADS_TZ (Kuala Lumpur by default), never UTC. */
const fmt = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

function parts(d: Date) {
  const p = Object.fromEntries(fmt().formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute };
}

/** YYYY-MM-DD in LEADS_TZ */
export function localDay(d: Date | string = new Date()) {
  const p = parts(typeof d === 'string' ? new Date(d) : d);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** YYYY-MM in LEADS_TZ */
export function localMonth(d: Date | string = new Date()) {
  return localDay(d).slice(0, 7);
}

/** minutes since local midnight */
export function localMinutes(d: Date = new Date()) {
  const p = parts(d);
  return p.h * 60 + p.mi;
}

/** "07 Dec 14:32" in LEADS_TZ, for display */
export function localStamp(iso: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: config.timezone,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

export function daysInMonth(month = localMonth()) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** days left in the month including today */
export function daysLeftInMonth() {
  return daysInMonth() - Number(localDay().slice(8, 10)) + 1;
}

/** "M H * * *" → minutes after midnight; undefined for any other cron shape */
export function simpleCronMinutes(cron: string) {
  const m = cron.trim().match(/^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/);
  return m ? Number(m[2]) * 60 + Number(m[1]) : undefined;
}
