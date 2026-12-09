import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from './config';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) CoinpressoLeadAgent/0.1';

interface GetOpts {
  timeoutMs?: number;
  headers?: Record<string, string>;
  maxBytes?: number;
}

/** Hide API keys that live in URLs (e.g. DefiLlama Pro) from error messages and logs. */
export function redact(s: string) {
  let out = s;
  for (const secret of [config.defillamaKey, config.coingeckoKey, config.xBearer, config.anthropicKey]) {
    if (secret && secret.length > 6) out = out.split(secret).join('***');
  }
  return out;
}

async function readCapped(res: Response, maxBytes: number) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      chunks.push(value.subarray(0, Math.max(0, value.byteLength - (size - maxBytes))));
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Fetch from a fixed, trusted API host (X, CoinGecko, Reddit, feeds). Size-capped. */
export async function getText(url: string, opts: GetOpts = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    redirect: 'follow',
    headers: { 'user-agent': UA, accept: '*/*', ...opts.headers },
  }).catch((e) => {
    throw new Error(redact(`${e.message} — ${url}`));
  });
  if (!res.ok) throw new Error(redact(`${res.status} ${res.statusText} — ${url}`));
  return readCapped(res, opts.maxBytes ?? 8_000_000);
}

export async function getJson<T = any>(url: string, opts: GetOpts = {}) {
  const text = await getText(url, { ...opts, headers: { accept: 'application/json', ...opts.headers } });
  return JSON.parse(text) as T;
}

// ── untrusted URLs (project websites found in tweets, bios, model output) ─────────────

function ipv4Private(ip: string) {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return ipv4Private(ip);
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

async function assertPublicUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`blocked scheme ${u.protocol}`);
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error(`blocked port ${u.port}`);
  if (u.username || u.password) throw new Error('blocked credentials in URL');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new Error(`blocked host ${host}`);
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error(`blocked private address for ${host}`);
  return u;
}

/**
 * Fetch a URL we don't control. Only public http(s) hosts on 80/443, redirects re-checked hop
 * by hop, 1.5 MB cap. Stops a planted link from making the agent read the Mac's own network.
 */
export async function safeGetText(url: string, opts: GetOpts = {}) {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicUrl(current);
    const res = await fetch(current, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
      redirect: 'manual',
      headers: { 'user-agent': UA, accept: 'text/html,*/*;q=0.5', ...opts.headers },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${current}`);
    const type = res.headers.get('content-type') ?? '';
    if (type && !/text|html|xml/i.test(type)) throw new Error(`not a web page (${type})`);
    return readCapped(res, opts.maxBytes ?? 1_500_000);
  }
  throw new Error('too many redirects');
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** run fn over items with limited concurrency */
export async function pool<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export function hoursAgo(iso: string) {
  return (Date.now() - new Date(iso).getTime()) / 3_600_000;
}
