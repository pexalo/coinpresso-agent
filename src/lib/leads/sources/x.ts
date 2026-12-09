import { config } from '../config';
import { getJson } from '../http';
import type { Meter } from '../spend';
import type { Signal } from '../types';

const API = 'https://api.x.com/2';

function auth() {
  return { authorization: `Bearer ${config.xBearer}` };
}

export interface XUser {
  id: string;
  username: string;
  name: string;
  description?: string;
  url?: string;
  location?: string;
  followers?: number;
  expandedUrl?: string;
}

function toUser(u: any): XUser {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    description: u.description,
    location: u.location,
    followers: u.public_metrics?.followers_count,
    url: `https://x.com/${u.username}`,
    expandedUrl: u.entities?.url?.urls?.[0]?.expanded_url,
  };
}

/**
 * Recent-search over the configured queries. X pay-per-use bills $0.005 per post returned,
 * so the run is capped at X_MAX_POSTS_PER_RUN posts across all queries.
 */
export async function searchX(meter: Meter): Promise<{ signals: Signal[]; errors: string[] }> {
  if (!config.xBearer) return { signals: [], errors: ['X: no X_BEARER_TOKEN — skipped'] };
  const perQuery = Math.max(10, Math.min(100, Math.floor(config.xMaxPostsPerRun / config.xQueries.length)));
  const signals: Signal[] = [];
  const errors: string[] = [];
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();

  const perUserCost = config.xBillExpandedUsers ? config.xUserPrice : 0;
  for (const q of config.xQueries) {
    // worst case for this query: every post plus its author profile billed
    const reserve = perQuery * (config.xPostPrice + perUserCost);
    if (!meter.canSpend(reserve)) {
      errors.push(`X search stopped by budget: ${meter.blocked}`);
      break;
    }
    try {
      const params = new URLSearchParams({
        query: q,
        max_results: String(perQuery),
        start_time: since,
        'tweet.fields': 'created_at,public_metrics,author_id,entities',
        expansions: 'author_id',
        'user.fields': 'username,name,description,public_metrics,entities,location',
      });
      const res = await meter.guard('x_posts', reserve, () =>
        getJson<any>(`${API}/tweets/search/recent?${params}`, { headers: auth() }),
      );
      const tweets: any[] = res.data ?? [];
      meter.add('x_posts', tweets.length * config.xPostPrice);
      meter.add('x_users_expanded', (res.includes?.users?.length ?? 0) * perUserCost);
      const users = new Map<string, XUser>((res.includes?.users ?? []).map((u: any) => [u.id, toUser(u)]));
      for (const t of tweets) {
        const u = users.get(t.author_id);
        const m = t.public_metrics ?? {};
        const engagement = (m.like_count ?? 0) + 2 * (m.retweet_count ?? 0) + (m.reply_count ?? 0);
        signals.push({
          id: `x:${t.id}`,
          source: 'x',
          kind: /hiring/i.test(t.text) ? 'hiring' : /raised|seed|series/i.test(t.text) ? 'funding' : 'x',
          title: `@${u?.username ?? 'unknown'}: ${t.text.slice(0, 120)}`,
          // The poster may be a recruiter, KOL, investor or news account — not the project.
          // Their handle/site go in as "posted by" context only; triage decides the project's own.
          text: `${t.text}\n[posted by @${u?.username} — ${u?.name}; ${u?.followers ?? '?'} followers; bio: ${u?.description ?? ''}; link in bio: ${u?.expandedUrl ?? 'none'}]`,
          url: `https://x.com/${u?.username ?? 'i'}/status/${t.id}`,
          date: t.created_at,
          meta: { engagement, followers: u?.followers, author: u?.username, authorSite: u?.expandedUrl },
        });
      }
    } catch (e: any) {
      errors.push(`X query failed (${q.slice(0, 40)}…): ${e.message}`);
    }
  }
  return { signals, errors };
}

export type XLookup = { status: 'found'; user: XUser } | { status: 'not_found' } | { status: 'error'; error: string };

/** Look up one profile ($0.01). Distinguishes "doesn't exist" from "lookup failed". */
export async function xUser(username: string, meter: Meter): Promise<XLookup> {
  if (!config.xBearer) return { status: 'error', error: 'no X token' };
  const clean = username.replace(/^@/, '').replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '').split(/[/?]/)[0];
  if (!/^[A-Za-z0-9_]{1,15}$/.test(clean)) return { status: 'not_found' };
  try {
    const res = await meter.guard('x_users', config.xUserPrice, () =>
      fetch(`${API}/users/by/username/${clean}?user.fields=description,public_metrics,entities,location,url`, {
        headers: auth(),
        signal: AbortSignal.timeout(15_000),
      }),
    );
    if (res.status === 404) return { status: 'not_found' };
    if (!res.ok) return { status: 'error', error: `X ${res.status}` };
    const body: any = await res.json();
    meter.add('x_users', config.xUserPrice);
    if (body.data) return { status: 'found', user: toUser(body.data) };
    // X answers 200 + errors[] for suspended / non-existent accounts
    return body.errors?.length ? { status: 'not_found' } : { status: 'error', error: 'empty response' };
  } catch (e: any) {
    return { status: 'error', error: e.message };
  }
}
