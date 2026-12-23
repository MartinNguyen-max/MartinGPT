import { load } from 'cheerio';
import { Hono } from 'hono';
import { botBySiteKey } from '../bots/bots.ts';
import { config } from '../config.ts';
import { renderPage } from '../crawl/browser.ts';
import { bareHost, explain, explainStatus } from '../crawl/crawler.ts';
import { decodeBody, type SafeFetch } from '../crawl/safe-fetch.ts';
import { UserError } from '../lib/errors.ts';
import { RateLimiter } from '../lib/rate-limit.ts';
import { clientIp } from '../lib/request.ts';
import type { Services } from '../services.ts';

/**
 * The customer's front page, shown behind the chat so they see how it looks on their own site.
 *
 * Only the first page, and only to look at: every script, frame, form and event handler is taken
 * out, and the page is served with a CSP sandbox and no script source at all, inside an iframe
 * that is sandboxed too. Pictures and styles still load from the customer's site through <base>.
 */
const HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': [
    'sandbox',
    "default-src 'none'",
    'img-src * data:',
    "style-src * 'unsafe-inline'",
    'font-src * data:',
    'media-src *',
    'base-uri *',
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'private, max-age=600',
};

const KEEP_MS = 15 * 60_000;
const KEEP_PAGES = 200;

/**
 * Pages that wait for their own scripts: no players without scripts, things that fade in shown
 * at once, and Alpine's hidden parts kept hidden.
 */
const LOOK = [
  'a,button,input,select,textarea,label,summary{pointer-events:none!important}',
  'video::-webkit-media-controls{display:none!important}',
  '[x-cloak]{display:none!important}',
  '.elementor-invisible,[data-aos],.wow{visibility:visible!important;opacity:1!important;transform:none!important}',
].join('');

/** Cookie banners from the services Danish sites use most, for pages read without a browser. */
const BANNERS = [
  '#CybotCookiebotDialog', '#CookiebotWidget', '#coiOverlay', '#cookie-information-template-wrapper', '#onetrust-consent-sdk',
  '#usercentrics-root', '.cmplz-cookiebanner', '#cookie-law-info-bar', '#moove_gdpr_cookie_info_bar', '#didomi-host',
  '.cky-consent-container', '#BorlabsCookieBox', '.cc-window', '#cookiescript_injected', '#cookie-notice',
].join(',');

/** Removes everything that could run, move or send, and points relative links at the customer's site. */
export function lookOnly(html: string, url: string): string {
  const $ = load(html);
  $(BANNERS).remove();
  $('script, noscript, iframe, frame, frameset, object, embed, applet, template, portal, base, meta[http-equiv]').remove();
  $('link').filter((_, el) => !/^(stylesheet|icon|shortcut icon)$/i.test($(el).attr('rel') ?? '')).remove();
  $('*').each((_, el) => {
    if (!('attribs' in el)) return;
    for (const [name, value] of Object.entries(el.attribs)) {
      if (/^on/i.test(name) || /^\s*(javascript|vbscript|data:text\/html)/i.test(value)) $(el).removeAttr(name);
    }
  });
  // Pictures that a script would have loaded later.
  $('img[data-src], img[data-srcset], source[data-srcset]').each((_, el) => {
    const img = $(el);
    const src = img.attr('src');
    if (img.attr('data-src') && (!src || src.startsWith('data:'))) img.attr('src', img.attr('data-src')!);
    if (img.attr('data-srcset') && !img.attr('srcset')) img.attr('srcset', img.attr('data-srcset')!);
  });
  $('head').prepend($('<base>').attr('href', url));
  // A video whose address a script would have set shows only an empty player.
  $('video').filter((_, el) => !$(el).attr('src') && $(el).find('source[src]').length === 0).remove();
  $('video').removeAttr('controls').attr({ muted: '', autoplay: '', loop: '', playsinline: '' });
  // It is a picture of the page: links and buttons do nothing, but it scrolls.
  $('head').append(`<style>${LOOK}</style>`);
  return $.html();
}

/** Text a person would see. A page with almost none is drawn by JavaScript and needs a browser. */
const visibleText = (html: string) => load(html)('body').text().replace(/\s+/g, ' ').trim().length;

/**
 * The page as a visitor sees it after its scripts have run, menus closed and pictures in place.
 * Without a browser on the server, the HTML as sent is the best we have.
 */
async function fetchFrontPage(url: string, fetchPage: SafeFetch): Promise<string> {
  const host = bareHost(new URL(url).host);
  const page = await fetchPage(url, { maxBytes: 3_000_000, timeoutMs: 10_000 }).catch((error: unknown) => {
    throw explain(error, host);
  });
  const refused = explainStatus(page.status, host);
  if (refused) throw refused;
  if (!/html/i.test(page.contentType)) throw new UserError(`Forsiden på ${host} er ikke en almindelig hjemmeside, så vi kan ikke vise den.`);
  const sent = decodeBody(page);
  const rendered = await renderPage(page.url, fetchPage, config.browserPath, { look: true });
  const html = rendered && visibleText(rendered) >= Math.min(200, visibleText(sent)) ? rendered : sent;
  return lookOnly(html, page.url);
}

export function previewRoutes({ db, fetch: fetchPage }: Services) {
  const app = new Hono();
  const perIp = new RateLimiter(db, 'preview', config.isProduction ? 40 : 1_000, 3_600_000);
  const kept = new Map<string, { html: string; at: number }>();

  app.get('/:siteKey', async (c) => {
    const bot = await botBySiteKey(db, c.req.param('siteKey'));
    if (!bot) throw new UserError('Findes ikke.', 404);
    let entry = kept.get(bot.id);
    if (!entry || Date.now() - entry.at > KEEP_MS) {
      await perIp.check(clientIp(c), 'Du har set mange sider. Vent lidt, og prøv igen.');
      const html = await fetchFrontPage(bot.url, fetchPage).catch((error: Error) => {
        console.warn(`Could not show ${bot.url}: ${error.message}`);
        // The reason goes to the owner, so it must say why, not only that it failed.
        throw error instanceof UserError ? new UserError(error.message, 503) : new UserError('Vi kunne ikke vise forsiden lige nu. Prøv igen om lidt.', 503);
      });
      entry = { html, at: Date.now() };
      kept.delete(bot.id);
      kept.set(bot.id, entry);
      // Oldest first: a Map keeps the order things were added in.
      while (kept.size > KEEP_PAGES) kept.delete(kept.keys().next().value!);
    }
    return c.body(entry.html, 200, HEADERS);
  });

  return app;
}
