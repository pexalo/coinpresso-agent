import crypto from 'node:crypto';
import fs from 'node:fs';
import { config } from './config';
import { localDay } from './time';
import type { Lead } from './types';

/**
 * Writes to "Liam Coinpresso Sales Tracker" → tab "New Prospects".
 * Columns are found BY HEADER NAME in row 1, so Liam can insert, move or rename other columns
 * freely. Missing headers are added at the right-hand end. The file must be a Google Sheet
 * (not .xlsm) shared with the service account as Editor.
 */
type Cell = string | number;
interface Column {
  header: string;
  aliases?: string[];
  value: (l: Lead) => Cell;
}

const COLUMNS: Column[] = [
  // Liam's existing columns
  { header: 'Name', value: (l) => l.decisionMaker ?? '' },
  { header: 'Company', value: (l) => l.project },
  { header: 'Contact Method', value: (l) => l.contactMethod },
  { header: 'Telegram Handle', value: (l) => l.dmTelegram ?? '' },
  { header: 'X Handle', value: (l) => (l.dmX ? `${l.dmX}${l.dmXVerified === false ? ' (unverified)' : ''}` : '') },
  { header: 'Email', value: (l) => l.dmEmail ?? '' },
  { header: 'Stage', value: () => 'Not Contacted' },
  { header: 'Next Action', value: (l) => l.nextAction },
  { header: 'Notes', value: (l) => `${l.signal}. ${l.scoreReason}`.slice(0, 450) },
  // added by the agent
  { header: 'Date Added', value: (l) => l.day ?? localDay(l.createdAt) },
  // when the news/post behind the lead came out — so stale leads are easy to spot
  { header: 'Signal Date', value: (l) => (l.signalDate ? localDay(l.signalDate) : '') },
  { header: 'Lead Score', value: (l) => l.score },
  { header: 'Signal', value: (l) => l.signal },
  { header: 'Decision-maker Role', aliases: ['Role'], value: (l) => l.decisionMakerRole ?? '' },
  { header: 'Website', value: (l) => l.website ?? '' },
  { header: 'Project X', value: (l) => l.projectX ?? '' },
  { header: 'Community Telegram', value: (l) => l.communityTelegram ?? '' },
  { header: 'Discord', value: (l) => l.discord ?? '' },
  { header: 'Most Active On', value: (l) => l.mostActive },
  { header: 'Rapport Notes', value: (l) => l.rapport },
  { header: 'Suggested Opener', aliases: ['Opener'], value: (l) => l.opener },
  { header: 'Sources', value: (l) => [...l.sources, l.redditThread].filter(Boolean).join('\n') },
  { header: 'Lead ID', value: (l) => l.id },
];

export function sheetConfigured() {
  return !!(config.sheet.spreadsheetId && credentials());
}

/** Lead Gen's own key if set, otherwise the platform's GOOGLE_SERVICE_ACCOUNT_B64 (same bot as the Docs export). */
function credentials(): { client_email: string; private_key: string } | undefined {
  try {
    const raw =
      config.sheet.serviceAccountJson ||
      (config.sheet.serviceAccountFile && fs.readFileSync(config.sheet.serviceAccountFile, 'utf8')) ||
      (config.sheet.serviceAccountB64 && Buffer.from(config.sheet.serviceAccountB64, 'base64').toString('utf8'));
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export function serviceAccountEmail() {
  return credentials()?.client_email;
}

const b64url = (b: Buffer | string) =>
  Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let cached: { token: string; exp: number } | undefined;

async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const sa = credentials();
  if (!sa) throw new Error('No Google service account configured');
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const sig = b64url(crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(sa.private_key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
    signal: AbortSignal.timeout(20_000),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(`Google auth failed: ${j.error_description ?? j.error ?? res.status}`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}

async function api(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${config.sheet.spreadsheetId}${path}`, {
    ...init,
    signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Sheets ${res.status}: ${body?.error?.message ?? res.statusText}`);
  return body;
}

const range = (tab: string, a1: string) => encodeURIComponent(`'${tab.replace(/'/g, "''")}'!${a1}`);

export function colLetter(i: number) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

async function grid(tab: string): Promise<string[][]> {
  const r = await api(`/values/${range(tab, 'A1:ZZ5000')}?majorDimension=ROWS`);
  return r.values ?? [];
}

const norm = (h: unknown) => String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** header name → column index, from row 1 */
function headerMap(row: string[]) {
  const m = new Map<string, number>();
  row.forEach((h, i) => {
    const k = norm(h);
    if (k && !m.has(k)) m.set(k, i);
  });
  return m;
}

function findCol(m: Map<string, number>, c: Column) {
  for (const h of [c.header, ...(c.aliases ?? [])]) {
    const i = m.get(norm(h));
    if (i !== undefined) return i;
  }
  return undefined;
}

/** Company names already in either tab — never re-add them. */
export async function existingCompanies(): Promise<string[]> {
  const out: string[] = [];
  for (const tab of [config.sheet.tab, config.sheet.existingTab]) {
    try {
      const g = await grid(tab);
      const col = headerMap(g[0] ?? []).get('company') ?? 1;
      out.push(...g.slice(1).map((r) => r[col]).filter(Boolean));
    } catch (e: any) {
      if (tab === config.sheet.tab) throw e; // the main tab must exist
    }
  }
  return out;
}

/**
 * Appends leads below the last used row. Idempotent: leads whose Lead ID is already in the sheet
 * are skipped, so a retry after a half-finished write never duplicates rows.
 * Returns lead id → row number for every lead now in the sheet.
 */
export async function appendLeads(leads: Lead[]): Promise<Record<string, number>> {
  const tab = config.sheet.tab;
  const g = await grid(tab);
  const header = [...(g[0] ?? [])];
  const m = headerMap(header);

  // add any missing headers at the right-hand end
  const cols = COLUMNS.map((c) => {
    let i = findCol(m, c);
    if (i === undefined) {
      i = Math.max(header.length, 0);
      header[i] = c.header;
      m.set(norm(c.header), i);
    }
    return { ...c, i };
  });
  if (header.length !== (g[0] ?? []).length) {
    await api(`/values/${range(tab, `A1:${colLetter(header.length - 1)}1`)}?valueInputOption=RAW`, {
      method: 'PUT',
      body: JSON.stringify({ values: [header.map((h) => h ?? null)] }),
    });
  }

  const idCol = cols.find((c) => c.header === 'Lead ID')!.i;
  const keyCols = cols.filter((c) => ['Name', 'Company', 'Lead ID'].includes(c.header)).map((c) => c.i);
  const rowsById: Record<string, number> = {};
  let last = 1; // header row
  g.forEach((r, idx) => {
    if (idx === 0) return;
    if (keyCols.some((ci) => String(r[ci] ?? '').trim())) last = idx + 1;
    const id = String(r[idCol] ?? '').trim();
    if (id) rowsById[id] = idx + 1;
  });

  const toWrite = leads.filter((l) => !rowsById[l.id]);
  if (!toWrite.length) return rowsById;

  const width = Math.max(...cols.map((c) => c.i)) + 1;
  const values = toWrite.map((l) => {
    // null = leave that cell alone (Liam's own columns keep whatever they have)
    const row: (Cell | null)[] = new Array(width).fill(null);
    for (const c of cols) row[c.i] = c.value(l);
    return row;
  });
  const first = last + 1;
  // RAW = stored exactly as text/number, never evaluated as a formula
  await api(`/values/${range(tab, `A${first}:${colLetter(width - 1)}${first + toWrite.length - 1}`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values }),
  });
  toWrite.forEach((l, i) => (rowsById[l.id] = first + i));
  return rowsById;
}

/** Lead ID -> Stage, so the dashboard and learning loop see what Liam did with each lead. */
export async function stagesByLeadId(): Promise<Record<string, string>> {
  const g = await grid(config.sheet.tab);
  const m = headerMap(g[0] ?? []);
  const idCol = m.get('lead id');
  const stageCol = m.get('stage');
  if (idCol === undefined || stageCol === undefined) return {};
  const out: Record<string, string> = {};
  for (const r of g.slice(1)) {
    const id = String(r[idCol] ?? '').trim();
    if (id) out[id] = String(r[stageCol] ?? '');
  }
  return out;
}
