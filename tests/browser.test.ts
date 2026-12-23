import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../server/config.ts';
import { renderPage } from '../server/crawl/browser.ts';
import { crawlSite } from '../server/crawl/crawler.ts';
import type { SafeFetch } from '../server/crawl/safe-fetch.ts';

const serve = (html: string): SafeFetch => async (url) => ({
  url, status: url.endsWith('.example/') ? 200 : 404, contentType: 'text/html', headers: {}, body: Buffer.from(html),
});
const settings = config as { browserPath: string | undefined };
const before = config.browserPath;
afterEach(() => {
  settings.browserPath = before;
});

describe('without Chrome', () => {
  it('does not look for a browser when it is turned off, and survives one that will not start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await renderPage('https://a.example/', serve(''), 'none')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(await renderPage('https://a.example/', serve(''), 'C:/findes/ikke.exe')).toBeNull();
    warn.mockRestore();
  });
  it('reads ordinary pages, and those with a little text next to their scripts', async () => {
    settings.browserPath = 'none';
    const html = '<title>Salon</title><h1>Priser</h1><p>Herreklip koster 320 kr. Dameklip koster 450 kr. Vi bor på Eksempelvej 12 i Aarhus og har åbent tirsdag til lørdag.</p><script src="/app.js"></script>';
    const site = await crawlSite('a.example', { fetch: serve(html), maxPages: 5 });
    expect(site.pages[0]!.blocks.map((b) => b.text).join(' ')).toContain('Herreklip koster 320 kr.');
  });
  it('says why a page drawn by JavaScript can not be read', async () => {
    settings.browserPath = 'none';
    await expect(crawlSite('a.example', { fetch: serve('<title>App</title><div id="root"></div><script src="/app.js"></script>'), maxPages: 5 })).rejects.toThrow(/JavaScript/);
  });
});
