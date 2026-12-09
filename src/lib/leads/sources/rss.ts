import Parser from 'rss-parser';
import { getText, hoursAgo } from '../http';
import type { Signal } from '../types';

const parser = new Parser();

/** Headlines worth a look: raises, launches, milestones, hires, partnerships, growth. */
const SIGNAL = /\b(rais(e|es|ed|ing)|funding|seed|series [abc]|pre-seed|backed|launch(es|ed)?|mainnet|testnet|TGE|token generation|airdrop|listing|lists on|partners? with|partnership|integrat(es|ion)|hits?|surpass(es)?|milestone|record|TVL|users|hires?|appoints?|names .* (CMO|head)|expands?|rebrand|acquir(es|ed))\b/i;
/** Macro/market noise we never want. */
const NOISE = /\b(price prediction|price analysis|bitcoin price|ETF flows|fed\b|inflation|SEC sues|lawsuit|hack(ed)?|exploit|scam|arrested|weekly recap|market wrap)\b/i;

export async function newsFeeds(feeds: string[], maxAgeHours = 48): Promise<{ signals: Signal[]; errors: string[] }> {
  const signals: Signal[] = [];
  const errors: string[] = [];
  await Promise.all(
    feeds.map(async (url) => {
      try {
        const xml = await getText(url, { timeoutMs: 20_000 });
        const feed = await parser.parseString(xml);
        const host = new URL(url).hostname.replace(/^www\./, '');
        for (const item of feed.items ?? []) {
          const date = item.isoDate ?? (item.pubDate ? new Date(item.pubDate).toISOString() : undefined);
          if (!date || hoursAgo(date) > maxAgeHours) continue;
          const title = (item.title ?? '').trim();
          const text = `${title}. ${(item.contentSnippet ?? '').slice(0, 500)}`;
          if (!SIGNAL.test(text) || NOISE.test(title)) continue;
          signals.push({
            id: `rss:${item.link ?? title}`,
            source: `rss:${host}`,
            kind: /hire|hires|appoint|names/i.test(title) ? 'hiring' : /rais|fund|seed|series/i.test(title) ? 'funding' : 'news',
            title,
            text,
            url: item.link ?? url,
            date,
          });
        }
      } catch (e: any) {
        errors.push(`RSS ${url}: ${e.message}`);
      }
    }),
  );
  return { signals, errors };
}
