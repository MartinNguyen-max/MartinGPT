import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawlSite, parseSiteUrl } from '../server/crawl/crawler.ts';
import { extractPage } from '../server/crawl/extract.ts';
import { parseRobots } from '../server/crawl/robots.ts';
import { createSafeFetch, decodeBody, isPublicAddress, type SafeFetch } from '../server/crawl/safe-fetch.ts';

describe('isPublicAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'localhost'])(
    'blocks %s', (address) => expect(isPublicAddress(address)).toBe(false));
  it.each(['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111'])('allows %s', (address) => expect(isPublicAddress(address)).toBe(true));
});

describe('safe fetch', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === '/out') return response.writeHead(302, { location: 'http://169.254.169.254/latest' }).end();
      if (request.url === '/loop') return response.writeHead(302, { location: '/loop' }).end();
      if (request.url === '/big') return response.end(Buffer.alloc(5000));
      response.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it.each([
    ['http://127.0.0.1/', 'blocked'], ['http://2130706433/', 'blocked'], ['http://0x7f.1/', 'blocked'], ['http://[::1]/', 'blocked'],
    ['http://localhost/', 'blocked'], ['http://example.com:6379/', 'blocked'], ['file:///etc/passwd', 'invalid'], ['http://user:pass@example.com/', 'invalid'],
  ])('refuses %s', async (url, code) => {
    await expect(createSafeFetch()(url)).rejects.toMatchObject({ code });
  });
  it('limits size and redirects', async () => {
    const fetch = createSafeFetch({ allowPrivate: true });
    expect((await fetch(`${base}/`)).body.toString()).toBe('ok');
    await expect(fetch(`${base}/big`, { maxBytes: 1000 })).rejects.toMatchObject({ code: 'too-large' });
    await expect(fetch(`${base}/loop`)).rejects.toMatchObject({ code: 'redirects' });
  });
  it('reads older Danish pages', () => {
    const page = { url: '', status: 200, headers: {}, contentType: 'text/html; charset=iso-8859-1', body: Buffer.from('Åbningstider på Ærø', 'latin1') };
    expect(decodeBody(page)).toBe('Åbningstider på Ærø');
  });
});

describe('parseSiteUrl', () => {
  it('adds https', () => expect(parseSiteUrl(' minside.dk ').href).toBe('https://minside.dk/'));
  it.each(['', 'min side', 'frisør', 'ftp://minside.dk', 'javascript:alert(1)', 'https://a:b@minside.dk'])('refuses "%s"', (input) => {
    expect(() => parseSiteUrl(input)).toThrow(/webadresse/);
  });
});

describe('robots.txt', () => {
  const robots = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: MartinGPTBot\nDisallow: /intern\nAllow: /intern/aaben\nDisallow: /*.pdf$\nSitemap: https://x.dk/s.xml', 'MartinGPTBot/0.1');
  it.each([['/', true], ['/intern/x', false], ['/intern/aaben/1', true], ['/a.pdf', false], ['/a.pdf?b', true]])('%s -> %s', (path, allowed) => {
    expect(robots.allows(path)).toBe(allowed);
  });
  it('finds sitemaps', () => expect(robots.sitemaps).toEqual(['https://x.dk/s.xml']));
});

describe('extractPage', () => {
  it('keeps content and facts, and drops scripts and hidden text', () => {
    const page = extractPage(
      `<title>Priser | Saks</title><script>var hemmelig=1</script><nav><a href="/kontakt">Kontakt</a></nav><main><h1>Priser</h1>
       <table><tr><th>Herreklip</th><td>320 kr.</td></tr></table><p>Ring på <a href="tel:+4586123456">86 12 34 56</a></p></main>`,
      'https://saks.example/priser',
    );
    const text = page.blocks.map((b) => b.text).join('\n');
    expect(text).toMatch(/Herreklip.*320 kr\./);
    expect(text).not.toContain('hemmelig');
    expect(page.links).toContain('https://saks.example/kontakt');
    expect(page.facts.phones.join().replace(/\D/g, '')).toContain('86123456');
  });
});

describe('menus without <nav>', () => {
  const list = (items: string[]) => items.map((item) => `<li><a href="/x">${item}</a></li>`).join('');
  it('drops link menus but keeps price lists', () => {
    const page = extractPage(
      `<header><ul>${list(['Forside', 'Om os', 'Kontakt'])}</ul></header><div class="menu-kort"><ul>${list(['Kaffe 30 kr.', 'Te 25 kr.', 'Kage 45 kr.'])}</ul></div><p>Virksomheds\u00adinformation</p>`,
      'https://saks.example/',
    );
    expect(page.blocks.map((b) => b.text)).toEqual(['Kaffe 30 kr.', 'Te 25 kr.', 'Kage 45 kr.', 'Virksomhedsinformation']);
  });
});

describe('crawlSite', () => {
  const site = (pages: Record<string, string>): { fetch: SafeFetch; asked: string[] } => {
    const asked: string[] = [];
    return {
      asked,
      fetch: async (url) => {
        const { pathname, host } = new URL(url);
        asked.push(url);
        const body = host === 'saks.example' ? pages[pathname] : undefined;
        return { url, status: body === undefined ? 404 : 200, contentType: pathname.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8', headers: {}, body: Buffer.from(body ?? '') };
      },
    };
  };
  const text = 'Vi er en lille salon med tre stole, og vi klipper både kvinder, mænd og børn. '.repeat(5);

  it('stays on the site, follows robots.txt and respects the page limit', async () => {
    const { fetch, asked } = site({
      '/robots.txt': 'User-agent: *\nDisallow: /intern',
      '/': `<title>Saks</title><p>${text}</p><a href="/priser">P</a><a href="/intern">I</a><a href="https://andet.example/">A</a><a href="/a">a</a><a href="/b">b</a><a href="/c">c</a>`,
      '/priser': `<title>Priser</title><p>Herreklip 320 kr. ${text}</p>`,
      '/intern': '<p>hemmeligt</p>', '/a': `<p>a ${text}</p>`, '/b': `<p>b ${text}</p>`, '/c': `<p>c ${text}</p>`,
    });
    const result = await crawlSite('https://saks.example/', { fetch, maxPages: 3 });
    expect(result.pages).toHaveLength(3);
    expect(result.pages.map((p) => p.url)).toContain('https://saks.example/priser');
    expect(asked.some((url) => /intern|andet/.test(url))).toBe(false);
  });
  it('explains in Danish when the site forbids reading', async () => {
    const { fetch } = site({ '/robots.txt': 'User-agent: *\nDisallow: /', '/': `<p>${text}</p>` });
    await expect(crawlSite('https://saks.example/', { fetch, maxPages: 3 })).rejects.toThrow(/robots\.txt|tillader/i);
  });
  it('explains when the site does not exist', async () => {
    await expect(crawlSite('https://saks.example/', { fetch: site({}).fetch, maxPages: 3 })).rejects.toThrow(/\p{L}+/u);
  });
});
