/**
 * LEADS_MOCK=1 — runs the whole pipeline offline with made-up fixtures and no paid calls.
 * Every project name below is fictional; mock leads are never written to the sheet.
 */
import type { Candidate, Signal } from './types';

const now = () => new Date().toISOString();

const FIXTURES: Array<Partial<Signal> & { project?: string }> = [
  { kind: 'funding', source: 'defillama', project: 'Mockchain Alpha', title: 'Mockchain Alpha raised $6M (Seed)', text: 'Mockchain Alpha raised $6M (Seed). Category: Restaking. Investors: Example Ventures' },
  { kind: 'funding', source: 'defillama', project: 'Testnet Bravo', title: 'Testnet Bravo raised $2.5M (Pre-seed)', text: 'Testnet Bravo raised $2.5M (Pre-seed). Category: Gaming' },
  { kind: 'funding', source: 'defillama', project: 'Sample Charlie', title: 'Sample Charlie raised $12M (Series A)', text: 'Sample Charlie raised $12M (Series A). Category: RWA' },
  { kind: 'news', source: 'rss:example.com', project: 'Demo Delta', title: 'Demo Delta mainnet goes live with 40 partners', text: 'Demo Delta mainnet goes live with 40 partners' },
  { kind: 'hiring', source: 'x', project: 'Fixture Echo', title: '@fixtureecho: We are hiring a Head of Growth', text: "We're hiring a Head of Growth to lead our TGE marketing — @fixtureecho", xHandle: 'fixtureecho' },
  { kind: 'x', source: 'x', project: 'Placeholder Foxtrot', title: '@pfoxtrot: any recommendations for a web3 marketing agency?', text: 'Any recommendations for a web3 marketing agency ahead of our token launch? — @pfoxtrot', xHandle: 'pfoxtrot' },
  { kind: 'reddit', source: 'reddit', title: 'r/CryptoMarketing: Need help marketing our DeFi app launch', text: 'We launch next month and have zero community. Looking for an agency or KOLs. — u/mock_founder', meta: { author: 'mock_founder' } },
  { kind: 'trending', source: 'coingecko', project: 'Stub Golf', title: 'Stub Golf (SGLF) trending on CoinGecko, +38% 24h', text: 'Stub Golf trending, rank 612' },
  { kind: 'news', source: 'rss:example.com', project: 'Binance', title: 'Binance announces new listing rules', text: 'Binance announces new listing rules' },
  { kind: 'news', source: 'rss:example.com', title: 'Bitcoin price analysis: what next?', text: 'Bitcoin price analysis' },
];

export function mockSignals(): Signal[] {
  return FIXTURES.map((f, i) => ({
    id: `mock:${i}`,
    source: f.source ?? 'mock',
    kind: f.kind ?? 'news',
    title: f.title ?? '',
    text: f.text ?? '',
    url: `https://example.com/mock/${i}`,
    date: now(),
    project: f.project,
    xHandle: f.xHandle,
    meta: f.meta,
  }));
}

export function mockLlm(name: string, input: unknown): unknown {
  if (name === 'triage') {
    const batch = input as Signal[];
    return {
      candidates: batch
        .filter((s) => (s.project || s.source === 'reddit') && !/binance/i.test(s.project ?? '') && !/price analysis/i.test(s.title))
        .map((s) => ({
          project: s.project ?? `Unnamed project (u/${(s.meta as any)?.author})`,
          xHandle: s.xHandle,
          signalType: s.title.replace(/^@\w+: /, '').slice(0, 60),
          why: `Mock reason based on: ${s.kind}`,
          relevance: s.source === 'reddit' || /agency|hiring/i.test(s.text) ? 9 : s.kind === 'funding' ? 8 : 6,
          signalIds: [s.id],
          seekingHelp: /agency|help|recommend/i.test(s.text),
        })),
    };
  }
  if (name === 'research') {
    const c = input as Candidate;
    const slug = c.key || 'mock';
    return {
      project: c.project,
      website: `https://${slug}.example`,
      projectX: c.xHandle ?? slug,
      projectEmail: `hello@${slug}.example`,
      communityTelegram: `https://t.me/${slug}`,
      discord: '',
      decisionMaker: 'Alex Example',
      decisionMakerRole: 'Head of Growth',
      dmX: `${slug}_alex`,
      dmTelegram: '',
      dmEmail: '',
      contactMethod: 'X DM',
      mostActive: 'X — posts daily; Telegram community ~3k members',
      rapport: `${c.signalType}. Mock fact two.`,
      opener: `Hey Alex — congrats on the news (${c.signalType}). We help teams at this stage turn it into community growth with KOL + PR pushes. Open to a quick chat?`,
      nextAction: 'Send opener via X DM',
      score: Math.round(c.relevance * 10 - 5),
      scoreReason: c.why,
      sources: [],
    };
  }
  throw new Error(`no mock for ${name}`);
}
