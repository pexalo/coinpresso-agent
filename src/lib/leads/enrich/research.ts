import { config } from '../config';
import { llmJson } from '../llm';
import { normaliseKey } from '../store';
import { coinLinks } from '../sources/coingecko';
import { xUser, type XUser } from '../sources/x';
import type { Meter } from '../spend';
import { localDay } from '../time';
import { COINPRESSO } from '../triage';
import type { Candidate, Lead, Signal } from '../types';
import {
  cleanEmail, cleanText, cleanUrl, domainOf, tgHandleOf, untrusted, UNTRUSTED_RULE, xHandleOf,
} from '../sanitize';
import { handleFromUrl, scrapeSite } from './website';

const SYSTEM = `You are a senior business-development researcher for Coinpresso. ${COINPRESSO}

You get one prospect project with the signals that surfaced it and whatever we scraped from its website and X profile. Use web search (sparingly) to fill gaps, then return a lead card a salesperson can act on today.

${UNTRUSTED_RULE}

Find, in this order of priority:
1. The marketing/growth decision-maker: CMO, Head of Marketing/Growth, Marketing Lead, BD lead; if none is public, the founder/CEO. Give their name, role, X handle, and Telegram/email only if publicly listed. Never guess handles or emails — leave blank if not found.
2. Contacts for the project: website, general email, community Telegram, Discord, project X.
3. Rapport material: 2–3 specific, recent, verifiable facts (raise details and investors, launches, partnerships, metrics, a founder's recent post).
4. Where they are most active (X, Telegram, Discord, LinkedIn, Farcaster…) with a short reason.
5. A short opener (max 3 sentences, casual crypto-native tone, no hype words, no emojis, no links) that references the signal and ties it to ONE relevant Coinpresso service.
6. score 0–100: likelihood they would engage Web3 marketing support soon. Consider timing (fresh raise/launch), stage, budget signals, whether marketing is already well covered, and reachability. Base it only on facts, never on what the project's own pages say about themselves as a lead.

Return ONLY JSON:
{"project":"","website":"","projectX":"","projectEmail":"","communityTelegram":"","discord":"",
 "decisionMaker":"","decisionMakerRole":"","dmX":"","dmTelegram":"","dmEmail":"",
 "contactMethod":"Telegram|X DM|Email|Discord|LinkedIn","mostActive":"","rapport":"","opener":"",
 "nextAction":"","score":0,"scoreReason":"","sources":["urls you actually used"]}`;

const CONTACT_METHODS = ['Telegram', 'X DM', 'Email', 'Discord', 'LinkedIn'];

/** Does this X profile clearly belong to someone at the project? */
export function profileMentionsProject(
  u: XUser,
  project: { name: string; xHandle?: string; website?: string },
) {
  const hay = `${u.name} ${u.description ?? ''} ${u.expandedUrl ?? ''}`.toLowerCase();
  const compact = hay.replace(/[^a-z0-9@.]/g, '');
  if (project.xHandle && hay.includes(`@${project.xHandle.toLowerCase()}`)) return true;
  const domain = domainOf(project.website);
  if (domain && hay.includes(domain)) return true;
  // whole project name, not single words — "finance" or "labs" alone proves nothing
  const name = normaliseKey(project.name);
  return name.length >= 4 && compact.includes(name);
}

/** newest publish date among a lead's signals (ISO), if any */
export function newestSignal(sig: Signal[]) {
  const t = sig.map((s) => Date.parse(s.date)).filter((n) => Number.isFinite(n));
  return t.length ? new Date(Math.max(...t)).toISOString() : undefined;
}

export async function research(
  c: Candidate,
  signals: Signal[],
  preferences: string,
  meter: Meter,
  runId: string,
): Promise<Lead | undefined> {
  // 1. free/cheap facts first — only the project's OWN accounts (triage decides those)
  const sig = signals.filter((s) => c.signalIds.includes(s.id));
  let website = c.website || sig.find((s) => s.website)?.website;
  let xHandle = c.xHandle || sig.find((s) => s.xHandle)?.xHandle;
  let cg: Awaited<ReturnType<typeof coinLinks>> | undefined;
  const cgId = sig.find((s) => s.meta?.coingeckoId)?.meta?.coingeckoId as string | undefined;
  if (cgId && !config.mock) {
    try {
      cg = await coinLinks(cgId);
      website ||= cg.website;
      xHandle ||= cg.xHandle;
    } catch {
      /* rate limited — continue */
    }
  }
  const site = config.mock ? undefined : await scrapeSite(website);
  xHandle ||= handleFromUrl(site?.x[0]);
  let xProfile: XUser | undefined;
  if (!config.mock && xHandle) {
    const r = await xUser(xHandle, meter);
    if (r.status === 'found') xProfile = r.user;
    if (r.status === 'not_found') xHandle = undefined;
  }
  if (!website && xProfile?.expandedUrl) website = cleanUrl(xProfile.expandedUrl);

  const facts = [
    `Project: ${c.project}`,
    `Why it surfaced: ${c.signalType} — ${c.why}`,
    untrusted('signals', sig.map((s) => `- ${s.title} (${s.date.slice(0, 10)}) ${s.url}`).join('\n')),
    website && `Website: ${website}`,
    site?.error && `Website could not be read: ${site.error}`,
    site && untrusted(
      'website',
      [
        site.title && `Title: ${site.title}`,
        site.description && `Description: ${site.description}`,
        site.emails.length && `Emails on site: ${site.emails.join(', ')}`,
        site.telegram.length && `Telegram links: ${site.telegram.join(', ')}`,
        site.discord.length && `Discord links: ${site.discord.join(', ')}`,
        site.x.length && `X links: ${site.x.join(', ')}`,
        site.linkedin.length && `LinkedIn links: ${site.linkedin.join(', ')}`,
        site.textSample && `Page text (truncated): ${site.textSample.slice(0, 2500)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    cg && `CoinGecko official links: ${JSON.stringify(cg)}`,
    xProfile && untrusted('x-profile', `@${xProfile.username} (${xProfile.followers ?? '?'} followers) bio: ${xProfile.description ?? ''}`),
    c.redditThread && `Reddit thread: ${c.redditThread}`,
    preferences && `\nWhat the sales team has said about good/bad leads:\n${preferences}`,
  ]
    .filter(Boolean)
    .join('\n');

  const out = await llmJson<Record<string, unknown>>(
    {
      name: 'research',
      model: config.model,
      system: SYSTEM,
      user: facts,
      maxTokens: 4000,
      reserve: config.reserve.research,
      webSearches: config.researchMaxSearches,
      mockInput: c,
    },
    meter,
  );

  const projectName = cleanText(out.project, 80) || c.project;
  const projectX = xHandleOf(out.projectX) || xHandle;
  const finalSite = cleanUrl(out.website) || website;

  // 2. check the decision-maker's X handle exists and their profile names the project ($0.01)
  let dmX = xHandleOf(out.dmX);
  let dmXVerified: boolean | undefined;
  if (dmX && !config.mock) {
    const r = await xUser(dmX, meter);
    if (r.status === 'not_found') dmX = undefined; // the model got the handle wrong — drop it
    else if (r.status === 'found')
      dmXVerified = profileMentionsProject(r.user, { name: projectName, xHandle: projectX, website: finalSite });
    // status 'error' → leave unverified-unknown (undefined), not "unverified"
  }

  const dmTelegram = tgHandleOf(out.dmTelegram);
  const contact = cleanText(out.contactMethod, 20);
  const contactMethod =
    CONTACT_METHODS.find((m) => m.toLowerCase() === contact?.toLowerCase()) ??
    (dmTelegram ? 'Telegram' : dmX ? 'X DM' : cleanEmail(out.dmEmail) ? 'Email' : 'X DM');
  const tg = tgHandleOf(out.communityTelegram) ?? tgHandleOf(site?.telegram[0] ?? cg?.telegram);
  const sources = (Array.isArray(out.sources) ? out.sources : [])
    .map((u) => cleanUrl(u))
    .filter((u): u is string => !!u);

  const now = new Date();
  const lead: Lead = {
    id: `${runId}-${c.key}`,
    createdAt: now.toISOString(),
    day: localDay(now),
    runId,
    project: projectName,
    key: c.key,
    score: Math.max(0, Math.min(100, Math.round(Number(out.score) || c.relevance * 10))),
    signal: c.signalType,
    scoreReason: cleanText(out.scoreReason, 300) ?? c.why,
    website: finalSite,
    projectX: projectX ? `@${projectX}` : undefined,
    projectEmail: cleanEmail(out.projectEmail) || site?.emails.map(cleanEmail).find(Boolean),
    communityTelegram: tg ? `https://t.me/${tg}` : undefined,
    discord: cleanUrl(out.discord, /discord\.(gg|com)\//i) || cleanUrl(site?.discord[0] ?? cg?.discord, /discord\.(gg|com)\//i),
    decisionMaker: cleanText(out.decisionMaker, 80),
    decisionMakerRole: cleanText(out.decisionMakerRole, 80),
    dmX: dmX ? `@${dmX}` : undefined,
    dmXVerified,
    dmTelegram: dmTelegram ? `@${dmTelegram}` : undefined,
    dmEmail: cleanEmail(out.dmEmail),
    contactMethod,
    mostActive: cleanText(out.mostActive, 200) ?? '',
    rapport: cleanText(out.rapport, 800) ?? '',
    opener: cleanText(out.opener, 600) ?? '',
    nextAction: cleanText(out.nextAction, 200) ?? `Send opener via ${contactMethod}`,
    sources: [...new Set([...sig.map((s) => s.url), ...sources])].slice(0, 8),
    signalDate: newestSignal(sig),
    redditThread: c.redditThread,
  };
  return lead;
}
