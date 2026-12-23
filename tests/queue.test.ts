import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.ts';
import { createBot } from '../server/bots/bots.ts';
import { Indexer } from '../server/bots/indexer.ts';
import { config } from '../server/config.ts';
import type { SafeFetch } from '../server/crawl/safe-fetch.ts';
import { openPglite, type Db } from '../server/db/client.ts';
import { RateLimiter } from '../server/lib/rate-limit.ts';
import type { Embedder } from '../server/rag/embed.ts';
import { createServices } from '../server/services.ts';

const embedder: Embedder = {
  engine: 'local',
  price: { input: 0, output: 0 },
  model: 'fake',
  near: 0.5,
  sure: 0.9,
  passages: async (texts) => texts.map(() => [0.6, 0.8]),
  query: async () => [0.6, 0.8],
};

const HTML = `<title>Salon</title><h1>Priser</h1><p>${'Herreklip koster 320 kr. og dameklip koster 450 kr. '.repeat(5)}</p>`;
const site: SafeFetch = async (url) => ({ url, status: url.endsWith('.example/') ? 200 : 404, contentType: 'text/html', headers: {}, body: Buffer.from(HTML) });
const never: SafeFetch = () => new Promise(() => undefined);

let db: Db;
beforeAll(async () => {
  db = await openPglite();
});
beforeEach(async () => {
  for (const table of ['bots', 'users', 'rate_limits']) await db.query(`delete from ${table}`);
});
const state = async (id: string) => (await db.query<{ status: string; status_message: string | null; pages: number }>(
  'select status, status_message, (select count(*)::int from pages where bot_id = $1) as pages from bots where id = $1', [id],
))[0]!;
/** What happens when an instance closes: nobody pushes the time ahead any more. */
const timePasses = () => db.query("update index_jobs set locked_until = now() - interval '1 second'");

describe('the reading queue', () => {
  it('lets another instance take over when one closes midway', async () => {
    const bot = await createBot(db, 'salon.example', null);
    await new Indexer(db, never, embedder).enqueue(bot.id, 10);
    await vi.waitFor(async () => expect((await state(bot.id)).status).toBe('crawling'));

    // While the first is alive, a second instance leaves the site alone.
    const second = new Indexer(db, site, embedder);
    await second.work();
    expect((await state(bot.id)).status).toBe('crawling');

    await timePasses();
    second.resume(await state(bot.id));
    await second.work();
    expect(await state(bot.id)).toMatchObject({ status: 'ready', pages: 1 });
    expect(await second.pending()).toBe(0);
  });
  it('ignores an instance that comes back after it lost the site', async () => {
    const bot = await createBot(db, 'salon.example', null);
    let release = () => undefined as void;
    const slow: SafeFetch = async (url, options) => {
      await new Promise<void>((resolve) => (release = resolve));
      return site(url, options);
    };
    const first = new Indexer(db, slow, embedder);
    await first.enqueue(bot.id, 10);
    await vi.waitFor(async () => expect((await state(bot.id)).status).toBe('crawling'));
    await timePasses();
    await new Indexer(db, site, embedder).work();
    await db.query("update pages set title = 'ny' where bot_id = $1", [bot.id]);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const timer = setInterval(() => release(), 5);
    await first.work();
    clearInterval(timer);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('taken over'));
    warn.mockRestore();
    expect(await db.query('select title from pages where bot_id = $1', [bot.id])).toEqual([{ title: 'ny' }]);
    expect((await state(bot.id)).status).toBe('ready');
  });
  it('gives up after three interruptions, with a reason', async () => {
    const bot = await createBot(db, 'salon.example', null);
    await db.query('insert into index_jobs (bot_id, max_pages, attempts) values ($1, 10, 3)', [bot.id]);
    await new Indexer(db, site, embedder).work();
    expect(await state(bot.id)).toMatchObject({ status: 'failed', status_message: expect.stringMatching(/afbrudt/) });
  });
  it('queues a bot once', async () => {
    const bot = await createBot(db, 'salon.example', null);
    const indexer = new Indexer(db, never, embedder);
    await indexer.enqueue(bot.id, 10);
    await indexer.enqueue(bot.id, 10);
    expect(await indexer.pending()).toBe(1);
  });
});

describe('limits', () => {
  it('are shared by all instances and open again', async () => {
    const [a, b] = [new RateLimiter(db, 'x', 2, 60_000), new RateLimiter(db, 'x', 2, 60_000)];
    await a.check('1.2.3.4');
    await b.check('1.2.3.4');
    await expect(a.check('1.2.3.4')).rejects.toMatchObject({ status: 429 });
    await b.check('5.6.7.8');
    await new RateLimiter(db, 'y', 2, 60_000).check('1.2.3.4');
    await db.query("update rate_limits set resets_at = now() - interval '1 second'");
    await b.check('1.2.3.4');
  });
  it('count requests at the same moment, and never store the address', async () => {
    const limiter = new RateLimiter(db, 'x', 5, 60_000);
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => limiter.check('1.2.3.4')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    expect(JSON.stringify(await db.query('select * from rate_limits'))).not.toContain('1.2.3.4');
  });
});

describe('maintenance', () => {
  const settings = config as { cronSecret: string | undefined };
  const call = (app: ReturnType<typeof createApp>, authorization?: string) =>
    app.request('/api/cron/maintenance', { headers: authorization ? { authorization } : {} });

  it('is closed without the right secret', async () => {
    const app = createApp(createServices(db, null, site, null, embedder));
    settings.cronSecret = undefined;
    expect((await call(app, 'Bearer undefined')).status).toBe(401);
    settings.cronSecret = 'hemmelig';
    expect((await call(app)).status).toBe(401);
    expect((await call(app, 'Bearer forkert')).status).toBe(401);
  });
  it('cleans up, makes the example and reads what is waiting', async () => {
    settings.cronSecret = 'hemmelig';
    const old = await createBot(db, 'gammel.example', null);
    await db.query("update bots set expires_at = now() - interval '1 day' where id = $1", [old.id]);
    const waiting = await createBot(db, 'salon.example', null);
    await db.query("insert into rate_limits values ('k', 1, now() - interval '1 day')");
    const app = createApp(createServices(db, null, site, null, embedder));
    expect((await call(app, 'Bearer hemmelig')).status).toBe(200);
    expect(await db.query('select 1 from bots where id = $1', [old.id])).toHaveLength(0);
    expect((await state(waiting.id)).status).toBe('ready');
    expect(await db.query('select 1 from rate_limits')).toHaveLength(0);
    expect(await db.query("select 1 from bots where site_key = 'sk_eksempel'")).toHaveLength(1);
  });
});
