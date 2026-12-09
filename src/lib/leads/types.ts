export type SignalKind = 'funding' | 'news' | 'x' | 'reddit' | 'trending' | 'hiring';

/** One raw piece of evidence from a source (a funding round, an article, a tweet, a thread). */
export interface Signal {
  id: string;
  source: string; // 'defillama' | 'rss:<host>' | 'x' | 'reddit' | 'coingecko'
  kind: SignalKind;
  title: string;
  text: string;
  url: string;
  date: string; // ISO
  /** structured hints a source already knows */
  project?: string;
  website?: string;
  xHandle?: string;
  meta?: Record<string, unknown>;
}

/** A project the triage step thinks could be a lead, before research. */
export interface Candidate {
  key: string; // normalised project name
  project: string;
  website?: string;
  xHandle?: string;
  signalType: string; // e.g. "Raised $6M seed", "Hiring head of growth"
  why: string;
  relevance: number; // 0–10 from triage
  signalIds: string[];
  seekingHelp: boolean; // explicitly asking for marketing help
  redditThread?: string;
}

export interface Lead {
  id: string;
  createdAt: string; // ISO
  /** local day (LEADS_TZ) the lead was found — what the sheet and dashboard show */
  day?: string;
  /** when the newest news item / post / thread behind this lead was published (ISO) */
  signalDate?: string;
  runId: string;
  project: string;
  key: string;
  score: number; // 0–100
  signal: string;
  scoreReason: string;
  website?: string;
  projectX?: string;
  projectEmail?: string;
  communityTelegram?: string;
  discord?: string;
  decisionMaker?: string;
  decisionMakerRole?: string;
  dmX?: string;
  dmXVerified?: boolean;
  dmTelegram?: string;
  dmEmail?: string;
  contactMethod: string;
  mostActive: string;
  rapport: string;
  opener: string;
  nextAction: string;
  sources: string[];
  redditThread?: string;
  sheetRow?: number;
  /** sheet write failed — retried on the next run */
  sheetPending?: boolean;
  stage?: string; // synced back from the sheet
  feedback?: { verdict: 'good' | 'bad'; note?: string; at: string };
}

export interface RunRecord {
  id: string;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'done' | 'failed';
  trigger: 'schedule' | 'manual' | 'cli' | 'catchup';
  mock: boolean;
  counts: { signals: number; candidates: number; afterDedupe: number; researched: number; written: number };
  bySource: Record<string, number>;
  costUsd: number;
  /** why paid work stopped early, if it did */
  budgetStop?: string;
  costBreakdown: Record<string, number>;
  errors: string[];
  log: string[];
}
