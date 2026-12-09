import { config } from '../config';
import { mockSignals } from '../mock';
import type { Meter } from '../spend';
import type { Signal } from '../types';
import { trendingCoins } from './coingecko';
import { fundingRounds } from './defillama';
import { redditThreads } from './reddit';
import { newsFeeds } from './rss';
import { searchX } from './x';

export async function collectSignals(meter: Meter): Promise<{ signals: Signal[]; errors: string[]; bySource: Record<string, number> }> {
  if (config.mock) {
    const signals = mockSignals();
    return { signals, errors: [], bySource: countBy(signals) };
  }
  const errors: string[] = [];
  const safe = async (name: string, fn: () => Promise<Signal[]>) => {
    try {
      return await fn();
    } catch (e: any) {
      errors.push(`${name}: ${e.message}`);
      return [];
    }
  };
  const [funding, news, trending, x, reddit] = await Promise.all([
    safe('DefiLlama', () => fundingRounds(7)),
    safe('RSS', async () => {
      const r = await newsFeeds(config.rssFeeds);
      errors.push(...r.errors);
      return r.signals;
    }),
    safe('CoinGecko', () => trendingCoins()),
    safe('X', async () => {
      const r = await searchX(meter);
      errors.push(...r.errors);
      return r.signals;
    }),
    safe('Reddit', async () => {
      const r = await redditThreads();
      errors.push(...r.errors);
      return r.signals;
    }),
  ]);
  const all = [...funding, ...news, ...trending, ...x, ...reddit];
  // de-duplicate identical ids (same article in two feeds etc.)
  const byId = new Map(all.map((s) => [s.id, s]));
  const signals = [...byId.values()];
  return { signals, errors, bySource: countBy(signals) };
}

function countBy(signals: Signal[]) {
  const out: Record<string, number> = {};
  for (const s of signals) {
    const k = s.source.startsWith('rss:') ? 'news' : s.source;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}
