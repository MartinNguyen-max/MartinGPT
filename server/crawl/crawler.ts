import { load } from 'cheerio';
import { config } from '../config.ts';
import { UserError } from '../lib/errors.ts';
import { renderPage } from './browser.ts';
import { extractPage, uniquePhones, type Block, type ExtractedPage, type Facts } from './extract.ts';
import { parseRobots, type Robots } from './robots.ts';
import { decodeBody, FetchError, USER_AGENT, type SafeFetch } from './safe-fetch.ts';

export interface CrawledPage {
  url: string;
  title: string;
  blocks: Block[];
}

export interface CrawledSite {
  url: string;
  host: string;
  company: string;
  pages: CrawledPage[];
  facts: Facts;
}

export interface CrawlOptions {
  fetch: SafeFetch;
  maxPages: number;
  budgetMs?: number;
  onProgress?: (progress: { found: number; done: number; current: string }) => void;
}

const CONCURRENCY = 4;
const SKIP_EXTENSION = /\.(jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|xml|rss|pdf|docx?|xlsx?|zip|mp[34]|mov|webm|woff2?)$/i;
const SKIP_PATH =
  /\/(wp-admin|wp-login|wp-json|feed|cart|kurv|checkout|kasse|login|log-ind|logout|min-konto|my-account|account|search|soeg|tag|author)(\/|$)/i;
// The lookbehind skips words that merely end in one of these, such as "udstillingsaabning".
const IMPORTANT =
  /(?<!\p{L})(kontakt|contact|om-?os|about|pris|price|behandling|ydelse|service|aabning|åbning|opening|faq|spoergsmaal|spørgsmål|hjaelp|hjælp|help|levering|fragt|retur|handelsbetingelser|menu|booking|bestil|find-?vej)/iu;

/** Turns what a person types ("minside.dk") into a URL. */
export function parseSiteUrl(input: string): URL {
  const trimmed = input.trim();
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!trimmed || /\s/.test(trimmed) || !URL.canParse(candidate)) {
    throw new UserError('Det ligner ikke en webadresse. Skriv den som minside.dk');
  }
  const url = new URL(candidate);
  if (!/^https?:$/.test(url.protocol) || url.username || (!url.hostname.includes('.') && url.hostname !== 'localhost')) {
    throw new UserError('Det ligner ikke en webadresse. Skriv den som minside.dk');
  }
  url.hash = '';
  return url;
}

export const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, '');

function normalize(href: string): string {
  const url = new URL(href);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|replytocom|add-to-cart|orderby|sort|filter|variant|share)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}

/** Two addresses with the same key are the same page. */
const pageKey = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+(?=\?|$)/, '');

/** Translations repeat the Danish pages, so they come last. */
const TRANSLATION = /^\/(en|de|sv|no|fr|es|it|nl|pl|english|deutsch)(\/|$)/i;

/** Lower is fetched first: key pages, then shallow pages, then the rest. */
function priority(url: string): number {
  const { pathname, search } = new URL(url);
  const depth = pathname.split('/').filter(Boolean).length;
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Keep the raw path.
  }
  return depth + (search ? 3 : 0) - (IMPORTANT.test(path) ? 5 : 0) + (/\d{4}\/\d{2}/.test(path) ? 4 : 0) + (TRANSLATION.test(path) ? 8 : 0);
}

async function loadRobots(origin: string, fetchPage: SafeFetch): Promise<Robots> {
  try {
    const page = await fetchPage(`${origin}/robots.txt`, { maxBytes: 500_000, timeoutMs: 6000 });
    if (page.status === 200 && !/html/i.test(page.contentType)) return parseRobots(decodeBody(page), USER_AGENT);
  } catch {
    // No reachable robots.txt means no rules. If the site is down, the front page reports it.
  }
  return parseRobots('', USER_AGENT);
}

async function loadSitemap(urls: string[], fetchPage: SafeFetch): Promise<string[]> {
  const found: string[] = [];
  const queue = urls.slice(0, 3);
  for (let i = 0; i < queue.length && i < 6; i++) {
    try {
      const page = await fetchPage(queue[i]!, { timeoutMs: 6000 });
      if (page.status !== 200) continue;
      const $ = load(decodeBody(page), { xml: true });
      $('sitemap > loc').each((_, loc) => void queue.push($(loc).text().trim()));
      $('url > loc').each((_, loc) => void found.push($(loc).text().trim()));
    } catch {
      // A sitemap is only a hint.
    }
  }
  return found.slice(0, 2000);
}

/** The site's own fault, said so plainly: an error code alone looks like our program broke. */
const NOT_US = 'Det er ikke en fejl hos MartinGPT.';

/** Why we could not reach a site at all, in words the owner can act on. */
export function explain(error: unknown, host: string): UserError {
  const code = error instanceof FetchError ? error.code : 'network';
  if (code === 'blocked' || code === 'invalid') return new UserError('Den adresse kan vi ikke læse. Brug en offentlig hjemmeside.');
  if (code === 'timeout') return new UserError(`${host} er for længe om at svare, så vi gav op. ${NOT_US} Prøv igen om lidt.`);
  if (code === 'too-large') return new UserError(`Forsiden på ${host} er for stor til, at vi kan læse den.`);
  return new UserError(`Vi kan ikke finde ${host}. Tjek, at adressen er stavet rigtigt.`);
}

/** Why a site said no, or null if it answered. */
export function explainStatus(status: number, host: string): UserError | null {
  if (status === 404 || status === 410) return new UserError(`${host} findes ikke på den adresse. Tjek, at den er stavet rigtigt.`);
  // Big shops answer robots with "too many requests" whatever we do: it is bot protection too.
  if (status === 429) {
    return new UserError(`${host} lukker ikke automatiske besøg ind lige nu. Store sider beskytter sig ofte mod robotter. ${NOT_US} Prøv igen senere, eller prøv en anden side.`);
  }
  if (status >= 500) return new UserError(`${host} har selv problemer lige nu og svarer ikke. ${NOT_US} Prøv igen om lidt.`);
  // Other refusals (403 and home-made codes like Simply.com's 455) are bot protection. We don't sneak past it.
  if (status >= 400) {
    return new UserError(
      `${host} er beskyttet mod automatiske besøg, så vi må ikke læse den. ${NOT_US} ` +
        `Er det din side, kan dit webhotel give læseren “${USER_AGENT.split('/')[0]}” adgang.`,
    );
  }
  return null;
}

const textLength = (page: ExtractedPage) => page.blocks.reduce((sum, b) => sum + b.text.length, 0);

export async function crawlSite(input: string, options: CrawlOptions): Promise<CrawledSite> {
  const { fetch: fetchPage, maxPages, budgetMs = 60_000, onProgress } = options;
  const deadline = AbortSignal.timeout(budgetMs);
  let start = parseSiteUrl(input);

  // Follow the front page first: it decides the real origin (www, https) and reports clear errors.
  let first;
  try {
    first = await fetchPage(start.href);
  } catch (error) {
    if (start.protocol !== 'https:' || /^https:/i.test(input.trim()) || (error as FetchError).code === 'blocked') {
      throw explain(error, start.hostname);
    }
    start.protocol = 'http:';
    first = await fetchPage(start.href).catch((e: unknown) => {
      throw explain(e, start.hostname);
    });
  }
  const refused = explainStatus(first.status, start.hostname);
  if (refused) throw refused;
  if (first.contentType && !/html|text\/plain/i.test(first.contentType)) {
    throw new UserError('Adressen peger på en fil og ikke en hjemmeside.');
  }

  start = new URL(first.url);
  const host = bareHost(start.host);
  const robots = await loadRobots(start.origin, fetchPage);
  if (!robots.allows(start.pathname + start.search)) {
    throw new UserError(`${start.hostname} har bedt robotter om at blive væk (robots.txt), så vi læser den ikke.`);
  }

  const accepts = (href: string) => {
    if (!URL.canParse(href)) return false;
    const url = new URL(href);
    return (
      /^https?:$/.test(url.protocol) &&
      bareHost(url.host) === host &&
      !SKIP_EXTENSION.test(url.pathname) &&
      !SKIP_PATH.test(url.pathname) &&
      robots.allows(url.pathname + url.search)
    );
  };

  const seen = new Set<string>();
  const queue: string[] = [];
  const enqueue = (hrefs: string[]) => {
    for (const href of hrefs) {
      if (!accepts(href)) continue;
      const url = normalize(href);
      const key = pageKey(url);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(url);
    }
    queue.sort((a, b) => priority(a) - priority(b));
  };

  const pages: { url: string; page: ExtractedPage }[] = [];
  let attempts = 0;
  let useBrowser = false;
  let needsScripts = false;

  const read = async (url: string, html?: string) => {
    let finalUrl = url;
    if (html === undefined) {
      const response = await fetchPage(url, { signal: deadline });
      if (response.status !== 200 || !/html/i.test(response.contentType) || !accepts(response.url)) return;
      finalUrl = response.url;
      html = decodeBody(response);
    }
    let page = extractPage(html, finalUrl);
    // Almost no text usually means the content is drawn by JavaScript.
    if (textLength(page) < 250 && /<script/i.test(html) && (useBrowser || pages.length === 0)) {
      const rendered = await renderPage(finalUrl, fetchPage, config.browserPath);
      if (rendered) {
        const better = extractPage(rendered, finalUrl);
        if (textLength(better) > textLength(page)) {
          page = better;
          useBrowser = true;
        }
      } else {
        needsScripts = true;
      }
    }
    const canonical = normalize(finalUrl);
    if (!pages.some((p) => pageKey(p.url) === pageKey(canonical))) pages.push({ url: canonical, page });
    enqueue(page.links);
    onProgress?.({ found: Math.min(pages.length + queue.length, maxPages), done: pages.length, current: canonical });
  };

  seen.add(pageKey(normalize(start.href)));
  await read(start.href, decodeBody(first));
  enqueue(await loadSitemap(robots.sitemaps.length ? robots.sitemaps : [`${start.origin}/sitemap.xml`], fetchPage));

  const worker = async () => {
    while (pages.length < maxPages && attempts < maxPages * 2 && !deadline.aborted) {
      const url = queue.shift();
      if (!url) return;
      attempts++;
      await read(url).catch(() => undefined);
    }
  };
  // Workers stop when the queue is empty, so repeat while the last round found new links.
  while (queue.length && pages.length < maxPages && attempts < maxPages * 2 && !deadline.aborted) {
    await Promise.all(Array.from({ length: useBrowser ? 1 : CONCURRENCY }, worker));
  }

  const kept = pages.slice(0, maxPages);
  const usable = kept.filter(({ page }) => !page.noindex || kept.length === 1);
  const result = dropRepeatedText(usable.map(({ url, page }) => ({ url, title: page.title, blocks: page.blocks })));
  const total = result.reduce((sum, page) => sum + page.blocks.reduce((n, b) => n + b.text.length, 0), 0);
  if (total < 120) {
    if (needsScripts) {
      throw new UserError(`Vi fandt næsten ingen tekst på ${start.hostname}. Siden viser måske først sin tekst, når JavaScript kører, og den slags sider kan vi ikke læse endnu.`);
    }
    throw new UserError(`Vi fandt næsten ingen tekst på ${start.hostname}. Siden består måske af billeder, eller også kræver den login.`);
  }

  const collect = (key: keyof Facts) => kept.flatMap(({ page }) => page.facts[key]);
  return {
    url: start.href,
    host,
    company: guessCompany(kept.map((p) => p.page), host),
    pages: result,
    facts: {
      phones: uniquePhones(collect('phones')).slice(0, 4),
      emails: [...new Set(collect('emails'))].slice(0, 4),
      addresses: [...new Set(collect('addresses'))].slice(0, 4),
      openingHours: [...new Set(collect('openingHours'))].slice(0, 14),
    },
  };
}

/** Headers and footers repeat on every page. Keep them once so they don't drown the real content. */
function dropRepeatedText(pages: CrawledPage[]): CrawledPage[] {
  if (pages.length < 3) return pages;
  const count = new Map<string, number>();
  for (const page of pages) {
    for (const text of new Set(page.blocks.map((b) => b.text))) count.set(text, (count.get(text) ?? 0) + 1);
  }
  const limit = Math.max(3, Math.ceil(pages.length * 0.5));
  const kept = new Set<string>();
  return pages
    .map((page) => ({
      ...page,
      blocks: page.blocks.filter(({ text }) => {
        if (count.get(text)! < limit) return true;
        if (kept.has(text)) return false;
        kept.add(text);
        return true;
      }),
    }))
    .filter((page) => page.blocks.length > 0);
}

/** Uses og:site_name, else the part of the title that all pages share, else the domain. */
function guessCompany(pages: ExtractedPage[], host: string): string {
  const named = pages.find((p) => p.siteName && p.siteName.length <= 60)?.siteName;
  if (named) return named;

  const count = new Map<string, number>();
  for (const page of pages) {
    const parts = page.title.split(/\s+[|–—·»-]\s+/).map((p) => p.trim()).filter((p) => p.length > 1 && p.length <= 50);
    for (const part of new Set(parts)) count.set(part, (count.get(part) ?? 0) + 1);
  }
  const [shared] = [...count].sort((a, b) => b[1] - a[1]);
  if (shared && shared[1] >= 2) return shared[0];

  const domain = host.split('.').slice(0, -1).pop() ?? host;
  const squash = (s: string) => s.toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').replace(/[^a-z\d]/g, '');
  const match = [...count.keys()].find((part) => squash(part) === squash(domain) || (squash(part).includes(squash(domain)) && part.length < 35));
  return match ?? domain.charAt(0).toUpperCase() + domain.slice(1);
}
