// Lead Gen module settings. Env vars are read from the platform's environment (Railway / .env.local).
// Most can be changed at runtime on the Lead Gen › Settings and Budget pages.
import path from 'node:path';
import { dataDir } from '@/lib/data-dir';

const env = (k: string, d = '') => (process.env[k] ?? d).trim();
const num = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && process.env[k] !== '' && process.env[k] !== undefined ? v : d;
};
const list = (k: string, d: string[]) => {
  const v = env(k);
  return v ? v.split(/\s*[,\n]\s*/).filter(Boolean) : d;
};

const mock = env('LEADS_MOCK') === '1';

export const config = {
  mock,
  /** which platform client this module belongs to */
  clientRef: env('LEADS_CLIENT_REF', 'coinpresso'),
  /** DATA_DIR/leads (a Railway volume in production); mock runs use a separate folder */
  dataDir: path.join(dataDir('leads'), mock ? 'mock' : '.'),
  timezone: env('LEADS_TZ', 'Asia/Bangkok'),
  /** cron in LEADS_TZ — default 07:40 every day */
  schedule: env('LEADS_CRON', '40 7 * * *'),
  dailyTarget: num('LEADS_PER_DAY', 30),
  /** leads scoring below this after research are kept on the dashboard but not written to the sheet */
  minScore: num('LEADS_MIN_SCORE', 40),
  /** projects whose newest signal is older than this are skipped before research */
  maxSignalAgeDays: num('LEADS_MAX_SIGNAL_AGE_DAYS', 7),
  /** how many candidates get the (paid) deep research step; the best `dailyTarget` are kept */
  enrichPool: num('LEADS_ENRICH_POOL', 40),
  /** defaults only — the Budget page overrides these (stored in data/settings.json) */
  dailyBudgetUsd: num('LEADS_DAILY_BUDGET_USD', 8),
  monthlyBudgetUsd: num('LEADS_MONTHLY_BUDGET_USD', 200),
  /** money held back before each paid call so a call can't push spend past the budget */
  reserve: {
    research: num('LEADS_RESERVE_RESEARCH_USD', 0.4),
    triage: num('LEADS_RESERVE_TRIAGE_USD', 0.05),
  },
  /** catch up a missed daily run (Mac asleep at run time) later the same day */
  catchUp: env('LEADS_CATCHUP', '1') === '1',

  dedupeDays: num('LEADS_DEDUPE_DAYS', 60),

  anthropicKey: env('ANTHROPIC_API_KEY'),
  model: env('LEADS_MODEL', 'claude-sonnet-5'),
  triageModel: env('LEADS_TRIAGE_MODEL', 'claude-haiku-4-5'),
  /** USD per million tokens [input, output] — check Anthropic's price page and update */
  prices: {
    [env('LEADS_MODEL', 'claude-sonnet-5')]: [num('LEADS_MODEL_PRICE_IN', 2), num('LEADS_MODEL_PRICE_OUT', 10)],
    [env('LEADS_TRIAGE_MODEL', 'claude-haiku-4-5')]: [num('LEADS_TRIAGE_PRICE_IN', 1), num('LEADS_TRIAGE_PRICE_OUT', 5)],
  } as Record<string, [number, number]>,
  webSearchPerCall: 0.01,
  researchMaxSearches: num('LEADS_RESEARCH_MAX_SEARCHES', 3),

  xBearer: env('X_BEARER_TOKEN'),
  xPostPrice: 0.005,
  xUserPrice: 0.01,
  /** hard cap on posts pulled from X per run (each post billed) */
  xMaxPostsPerRun: num('X_MAX_POSTS_PER_RUN', 300),
  /** count the author profiles returned with each search as billed reads (safe side). Set 0 once the X console shows they aren't. */
  xBillExpandedUsers: env('X_BILL_EXPANDED_USERS', '1') === '1',
  xQueries: list('X_QUERIES', [
    '("looking for" OR "need" OR "recommend") ("crypto marketing" OR "web3 marketing" OR "KOL agency" OR "marketing agency") -is:retweet lang:en',
    '("we raised" OR "excited to announce" OR "closed our") ("seed round" OR "pre-seed" OR "series A" OR "strategic round") (web3 OR crypto OR blockchain OR defi) -is:retweet lang:en',
    '("hiring" OR "we\'re hiring") ("head of growth" OR "head of marketing" OR "CMO" OR "community manager" OR "marketing lead") (web3 OR crypto OR defi) -is:retweet lang:en',
    '("mainnet is live" OR "TGE" OR "token launch" OR "testnet is live") -is:retweet lang:en -airdrop',
  ]),

  redditClientId: env('REDDIT_CLIENT_ID'),
  redditClientSecret: env('REDDIT_CLIENT_SECRET'),
  subreddits: list('REDDIT_SUBREDDITS', [
    'CryptoMarketing', 'web3', 'ethdev', 'solana', 'defi', 'CryptoCurrency', 'startups', 'ethereum',
  ]),
  redditQuery: env(
    'REDDIT_QUERY',
    '"marketing agency" OR "KOL" OR "need marketing" OR "grow our community" OR "looking for marketer" OR "launch marketing"',
  ),

  rssFeeds: list('RSS_FEEDS', [
    'https://www.coindesk.com/arc/outboundfeeds/rss/',
    'https://cointelegraph.com/rss',
    'https://decrypt.co/feed',
    'https://www.theblock.co/rss.xml',
    'https://blockworks.co/feed',
    'https://thedefiant.io/api/feed',
    'https://cryptoslate.com/feed/',
  ]),
  coingeckoKey: env('COINGECKO_DEMO_KEY'),
  /** DefiLlama's /raises moved to the paid Pro API — optional */
  defillamaKey: env('DEFILLAMA_API_KEY'),

  /** projects too big or not a fit — never leads */
  exclude: list('LEADS_EXCLUDE', [
    'Bitcoin', 'Ethereum', 'Binance', 'Coinbase', 'Kraken', 'OKX', 'Bybit', 'Tether', 'Circle', 'Ripple',
    'Solana Foundation', 'BlackRock', 'Fidelity', 'MicroStrategy', 'Strategy', 'Robinhood', 'a16z', 'Paradigm',
    'Grayscale', 'SEC', 'Federal Reserve',
  ]),

  sheet: {
    /** the platform's own service account (GOOGLE_SERVICE_ACCOUNT_B64) is used unless these are set */
    serviceAccountFile: env('LEADS_GOOGLE_SERVICE_ACCOUNT_FILE'),
    serviceAccountJson: env('LEADS_GOOGLE_SERVICE_ACCOUNT_JSON'),
    serviceAccountB64: env('GOOGLE_SERVICE_ACCOUNT_B64'),
    spreadsheetId: env('LEADS_SHEET_ID'),
    tab: env('LEADS_SHEET_TAB', 'New Prospects'),
    existingTab: env('LEADS_SHEET_EXISTING_TAB', 'Existing Network'),
  },
};

export type Config = typeof config;
