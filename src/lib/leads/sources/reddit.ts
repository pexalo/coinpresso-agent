import { config } from '../config';
import { getJson, hoursAgo } from '../http';
import type { Signal } from '../types';

let token: { value: string; exp: number } | undefined;

async function redditToken() {
  if (!config.redditClientId || !config.redditClientSecret) return undefined;
  if (token && token.exp > Date.now()) return token.value;
  const res = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      authorization: 'Basic ' + Buffer.from(`${config.redditClientId}:${config.redditClientSecret}`).toString('base64'),
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': 'coinpresso-lead-agent/0.1',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Reddit auth ${res.status}`);
  const j: any = await res.json();
  token = { value: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return token.value;
}

/**
 * Threads where founders/marketers ask for marketing help, in crypto subreddits.
 * Uses OAuth (REDDIT_CLIENT_ID/SECRET, free "script" app) when set; public JSON otherwise.
 */
export async function redditThreads(maxAgeHours = 72): Promise<{ signals: Signal[]; errors: string[] }> {
  const signals: Signal[] = [];
  const errors: string[] = [];
  // Reddit now blocks anonymous API access (403) — without an approved app, skip quietly
  if (!config.redditClientId || !config.redditClientSecret) return { signals, errors };
  let tok: string | undefined;
  try {
    tok = await redditToken();
  } catch (e: any) {
    errors.push(`Reddit auth failed, using public JSON: ${e.message}`);
  }
  const base = tok ? 'https://oauth.reddit.com' : 'https://www.reddit.com';
  const headers: Record<string, string> = { 'user-agent': 'coinpresso-lead-agent/0.1' };
  if (tok) headers.authorization = `Bearer ${tok}`;

  for (const sub of config.subreddits) {
    try {
      const params = new URLSearchParams({ q: config.redditQuery, restrict_sr: '1', sort: 'new', t: 'week', limit: '25' });
      const res = await getJson<any>(`${base}/r/${sub}/search.json?${params}`, { headers });
      for (const { data: p } of res.data?.children ?? []) {
        const date = new Date(p.created_utc * 1000).toISOString();
        if (hoursAgo(date) > maxAgeHours) continue;
        signals.push({
          id: `reddit:${p.id}`,
          source: 'reddit',
          kind: 'reddit',
          title: `r/${sub}: ${p.title}`,
          text: `${p.title}\n${(p.selftext ?? '').slice(0, 1200)}\n— u/${p.author}, ${p.num_comments} comments, ${p.score} upvotes`,
          url: `https://www.reddit.com${p.permalink}`,
          date,
          meta: { author: p.author, subreddit: sub },
        });
      }
    } catch (e: any) {
      errors.push(`Reddit r/${sub}: ${e.message}`);
    }
  }
  return { signals, errors };
}
