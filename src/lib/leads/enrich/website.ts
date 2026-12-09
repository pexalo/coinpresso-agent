import { safeGetText } from '../http';

export interface SiteContacts {
  website?: string;
  title?: string;
  description?: string;
  emails: string[];
  telegram: string[];
  discord: string[];
  x: string[];
  linkedin: string[];
  textSample: string; // visible text from home/about/team, for the research step
  error?: string;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BAD_EMAIL = /\.(png|jpe?g|gif|svg|webp)$|@(sentry|example|domain|email)\.|wixpress|u003e/i;

function abs(base: string, href: string) {
  try {
    return new URL(href, base).toString();
  } catch {
    return undefined;
  }
}

function visibleText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&amp;|&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pull public contact points from a project's site: home + up to 3 likely pages (about/team/contact). */
export async function scrapeSite(url?: string): Promise<SiteContacts> {
  const empty: SiteContacts = { emails: [], telegram: [], discord: [], x: [], linkedin: [], textSample: '' };
  if (!url) return empty;
  let home: string;
  try {
    home = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).toString();
  } catch {
    return empty;
  }
  const out = { ...empty, website: home };
  const hrefs = new Set<string>();
  const pages: string[] = [];

  try {
    const html = await safeGetText(home, { timeoutMs: 15_000 });
    pages.push(html);
    out.title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
    out.description = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i)?.[1];
    for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) hrefs.add(m[1]);
    const internal = [...hrefs]
      .map((h) => abs(home, h))
      .filter((h): h is string => !!h && new URL(h).hostname === new URL(home).hostname)
      .filter((h) => /about|team|contact|company|press|media|careers/i.test(h))
      .slice(0, 3);
    for (const p of internal) {
      try {
        const sub = await safeGetText(p, { timeoutMs: 10_000 });
        pages.push(sub);
        for (const m of sub.matchAll(/href=["']([^"'#]+)["']/gi)) hrefs.add(m[1]);
      } catch {
        /* skip */
      }
    }
  } catch (e: any) {
    out.error = e.message;
    return out;
  }

  const all = pages.join('\n');
  const mailtos = [...all.matchAll(/mailto:([^"'?]+)/gi)].map((m) => m[1]);
  out.emails = [...new Set([...mailtos, ...(all.match(EMAIL) ?? [])].map((e) => e.toLowerCase()))]
    .filter((e) => !BAD_EMAIL.test(e))
    .slice(0, 6);
  const links = [...hrefs];
  out.telegram = [...new Set(links.filter((h) => /(^|\/\/)(t\.me|telegram\.me)\//i.test(h)))].slice(0, 4);
  out.discord = [...new Set(links.filter((h) => /discord\.(gg|com\/invite)/i.test(h)))].slice(0, 2);
  out.x = [...new Set(links.filter((h) => /\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]+\/?$/i.test(h)))].slice(0, 4);
  out.linkedin = [...new Set(links.filter((h) => /linkedin\.com\/(company|in)\//i.test(h)))].slice(0, 6);
  out.textSample = pages.map(visibleText).join(' | ').slice(0, 4000);
  return out;
}

export function handleFromUrl(u?: string) {
  return u?.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})/i)?.[1];
}
