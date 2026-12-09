import { config } from '../config';
import { getJson } from '../http';
import type { Signal } from '../types';

/** Fundraising rounds from DefiLlama (free, no key). https://api.llama.fi/raises */
export async function fundingRounds(maxAgeDays = 7): Promise<Signal[]> {
  // /raises is a Pro endpoint now; without a key it is skipped and funding comes from the news feeds + X
  if (!config.defillamaKey) return [];
  const data = await getJson<{ raises: any[] }>(`https://pro-api.llama.fi/${config.defillamaKey}/api/raises`, { timeoutMs: 30_000 });
  const cutoff = Date.now() / 1000 - maxAgeDays * 86400;
  return (data.raises ?? [])
    .filter((r) => typeof r.date === 'number' && r.date >= cutoff && r.name)
    .map((r) => {
      const amount = typeof r.amount === 'number' ? `$${r.amount}M` : 'undisclosed amount';
      const investors = [...(r.leadInvestors ?? []), ...(r.otherInvestors ?? [])].slice(0, 6).join(', ');
      const title = `${r.name} raised ${amount}${r.round ? ` (${r.round})` : ''}`;
      return {
        id: `llama:${r.name}:${r.date}`,
        source: 'defillama',
        kind: 'funding' as const,
        title,
        text: [
          title,
          r.category && `Category: ${r.category}`,
          r.chains?.length && `Chains: ${r.chains.join(', ')}`,
          investors && `Investors: ${investors}`,
          r.valuation && `Valuation: $${r.valuation}M`,
        ]
          .filter(Boolean)
          .join('. '),
        url: r.source || 'https://defillama.com/raises',
        date: new Date(r.date * 1000).toISOString(),
        project: r.name,
        meta: { amountM: r.amount, round: r.round, category: r.category, investors },
      };
    });
}
