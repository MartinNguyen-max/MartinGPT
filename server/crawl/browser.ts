import { existsSync } from 'node:fs';
import type { Browser } from 'playwright-core';
import type { SafeFetch } from './safe-fetch.ts';

/**
 * Fallback for sites that draw their content with JavaScript. Uses a browser that is already
 * installed; without one, as on Vercel, the crawler keeps whatever text the HTML had.
 *
 * The browser gets no network of its own: its resolver is switched off and every request is
 * answered through SafeFetch, so the rules about private addresses also hold here.
 */
const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

let running: Promise<unknown> = Promise.resolve();

/**
 * Runs in the rendered page before it is saved for a preview. Cookie banners cover the page, and
 * the visitor cannot click them away in a picture: anything that stays in place on the screen and
 * talks about cookies or consent is taken out, and the page may scroll again.
 */
const CLEAR_BANNERS = `(() => {
  const words = /cookie|samtykke|consent|gdpr/i;
  for (const el of [...document.body.querySelectorAll('*')]) {
    if (!el.isConnected) continue;
    const position = getComputedStyle(el).position;
    const named = words.test(el.id + ' ' + (typeof el.className === 'string' ? el.className : ''));
    if (((position === 'fixed' || position === 'sticky') && words.test(el.textContent || '')) || (named && el.textContent.length > 80)) el.remove();
  }
  for (const el of [document.documentElement, document.body]) {
    el.style.setProperty('overflow', 'auto', 'important');
    el.classList.forEach((name) => words.test(name) && el.classList.remove(name));
  }
})()`;

/** BROWSER_PATH=none turns the browser off. */
function findBrowser(browserPath?: string): string | undefined {
  if (browserPath === 'none') return undefined;
  return browserPath ?? CANDIDATES.find((path) => existsSync(path));
}

/** Returns null without a browser, or if it fails. With look, styles load too, because some pages only show their content once the layout is known. */
export function renderPage(url: string, fetchPage: SafeFetch, browserPath?: string, { look = false } = {}): Promise<string | null> {
  const executablePath = findBrowser(browserPath);
  if (!executablePath) return Promise.resolve(null);
  // One browser at a time: each one costs several hundred MB.
  const job = running.then(() => render(url, fetchPage, executablePath, look));
  running = job.catch(() => undefined);
  return job.catch((error: Error) => {
    console.warn(`Could not render ${url}: ${error.message}`);
    return null;
  });
}

async function render(url: string, fetchPage: SafeFetch, executablePath: string, look: boolean): Promise<string> {
  const { chromium } = await import('playwright-core');
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--disable-gpu', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
    });
    const context = await browser.newContext({ serviceWorkers: 'block', locale: 'da-DK', acceptDownloads: false });
    await context.routeWebSocket(/.*/, (socket) => socket.close());
    let requests = 0;
    await context.route('**/*', async (route) => {
      const request = route.request();
      const skip = look ? ['image', 'media', 'font'] : ['image', 'media', 'font', 'stylesheet'];
      if (++requests > 150 || skip.includes(request.resourceType())) return route.abort();
      try {
        const { host: _host, 'accept-encoding': _encoding, ...headers } = request.headers();
        const response = await fetchPage(request.url(), {
          method: request.method(),
          headers,
          body: request.postDataBuffer() ?? undefined,
          maxBytes: 8_000_000,
        });
        const { 'content-encoding': _ce, 'content-length': _cl, 'transfer-encoding': _te, ...responseHeaders } = response.headers;
        await route.fulfill({ status: response.status, headers: responseHeaders, body: response.body });
      } catch {
        await route.abort().catch(() => undefined);
      }
    });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined);
    if (look) await page.evaluate(CLEAR_BANNERS).catch(() => undefined);
    return await page.content();
  } finally {
    await browser?.close();
  }
}
