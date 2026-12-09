import { config } from '../config';
import { getJson, sleep } from '../http';
import type { Signal } from '../types';

function headers(): Record<string, string> {
  return config.coingeckoKey ? { 'x-cg-demo-api-key': config.coingeckoKey } : {};
}

/**
 * Trending small/mid caps on CoinGecko = momentum (marketcap growth, social buzz).
 * Skips large caps (rank <= 150) — they aren't Coinpresso's buyers.
 */
export async function trendingCoins(): Promise<Signal[]> {
  const data = await getJson<{ coins: { item: any }[] }>('https://api.coingecko.com/api/v3/search/trending', {
    headers: headers(),
  });
  const out: Signal[] = [];
  for (const { item } of data.coins ?? []) {
    if (item.market_cap_rank && item.market_cap_rank <= 150) continue;
    const change = item.data?.price_change_percentage_24h?.usd;
    const mcap = item.data?.market_cap;
    const title = `${item.name} (${item.symbol}) trending on CoinGecko${
      typeof change === 'number' ? `, ${change > 0 ? '+' : ''}${change.toFixed(1)}% 24h` : ''
    }`;
    out.push({
      id: `cg:${item.id}:${new Date().toISOString().slice(0, 10)}`,
      source: 'coingecko',
      kind: 'trending',
      title,
      text: `${title}. Market cap ${mcap ?? 'n/a'}, rank ${item.market_cap_rank ?? 'unranked'}.`,
      url: `https://www.coingecko.com/en/coins/${item.id}`,
      date: new Date().toISOString(),
      project: item.name,
      meta: { coingeckoId: item.id, rank: item.market_cap_rank, change24h: change, marketCap: mcap },
    });
  }
  return out;
}

/** Official links for a CoinGecko coin: website, X, Telegram, Discord. */
export async function coinLinks(id: string) {
  await sleep(2500); // free tier ~30 calls/min
  const c = await getJson<any>(
    `https://api.coingecko.com/api/v3/coins/${id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`,
    { headers: headers() },
  );
  const l = c.links ?? {};
  return {
    website: (l.homepage ?? []).find((u: string) => u) as string | undefined,
    xHandle: l.twitter_screen_name || undefined,
    telegram: l.telegram_channel_identifier ? `https://t.me/${l.telegram_channel_identifier}` : undefined,
    discord: (l.chat_url ?? []).find((u: string) => /discord/i.test(u)) as string | undefined,
  };
}
