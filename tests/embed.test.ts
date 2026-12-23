import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBot } from '../server/bots/bots.ts';
import { Indexer, saveFaq } from '../server/bots/indexer.ts';
import type { SafeFetch } from '../server/crawl/safe-fetch.ts';
import { openPglite, type Db } from '../server/db/client.ts';
import { CloudflareEmbedder, type Embedder } from '../server/rag/embed.ts';
import { retrieve } from '../server/rag/retrieve.ts';
import { runMaintenance } from '../server/maintenance.ts';
import { createServices } from '../server/services.ts';

const HTML = `<title>Salon</title><h1>Priser</h1><p>${'Herreklip koster 320 kr. og dameklip koster 450 kr. '.repeat(5)}</p>`;
const site: SafeFetch = async (url) => ({ url, status: url.endsWith('.example/') ? 200 : 404, contentType: 'text/html', headers: {}, body: Buffer.from(HTML) });
const fake = (model: string, size: number): Embedder => {
  const vector = Array.from({ length: size }, (_, i) => (i ? 0 : 1));
  return { engine: 'local', price: { input: 0, output: 0 }, model, near: 0.5, sure: 0.9, passages: async (texts) => texts.map(() => vector), query: async () => vector };
};
const small = fake('lille', 384);
const large = fake('stor', 1024);
const down: Embedder = { ...large, passages: () => Promise.reject(new Error('down')), query: () => Promise.reject(new Error('down')) };

let db: Db;
beforeAll(async () => {
  db = await openPglite();
});
beforeEach(() => db.query('delete from bots'));
const read = async (embedder: Embedder) => {
  const bot = await createBot(db, 'salon.example', null);
  await new Indexer(db, site, embedder).run(bot.id, 5);
  return bot;
};
const models = async (id: string) => (await db.query<{ m: string | null }>('select distinct embedding_model as m from chunks where bot_id = $1', [id])).map((row) => row.m);

describe('vectors from different models', () => {
  it('live side by side, and only those from the same model are compared', async () => {
    const bot = await read(small);
    expect((await retrieve(db, small, bot.id, 'Hvad koster et herreklip?', 3))[0]).toMatchObject({ near: true, sure: true });
    // Another model finds the words, but doesn't trust the old vectors.
    const [hit] = await retrieve(db, large, bot.id, 'Hvad koster et herreklip?', 3);
    expect(hit).toMatchObject({ similarity: 0, near: false });
    expect(hit!.overlap).toBeGreaterThan(0);
  });
  it('are replaced by the maintenance after a change of model, the owner’s own answers too', async () => {
    const bot = await read(small);
    await saveFaq(db, small, bot.id, { question: 'Har I gavekort?', answer: 'Ja.' });
    await db.query("insert into users (email, password_hash) values ('a@x.example', 'x') on conflict do nothing");
    await db.query("update bots set expires_at = null, user_id = (select id from users where email = 'a@x.example') where id = $1", [bot.id]);
    await runMaintenance(createServices(db, null, site, null, large));
    expect(await models(bot.id)).toEqual(['stor']);
  });
});

describe('when the embedding model is down', () => {
  it('still reads the site and searches by words', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bot = await read(down);
    expect(await db.query('select status from bots where id = $1', [bot.id])).toEqual([{ status: 'ready' }]);
    expect(await models(bot.id)).toEqual([null]);
    expect((await retrieve(db, down, bot.id, 'Hvad koster et herreklip?', 3))[0]!.content).toContain('320 kr.');
    log.mockRestore();
  });
});

describe('Cloudflare embeddings', () => {
  it('keeps the order, and refuses a reply with vectors missing', async () => {
    const reply = vi.spyOn(globalThis, 'fetch');
    const embedder = new CloudflareEmbedder({ accountId: 'a', token: 't' });
    reply.mockResolvedValueOnce(Response.json({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] }));
    expect(await embedder.passages(['a', 'b'])).toEqual([[1], [2]]);
    expect(reply.mock.calls[0]![0]).toBe('https://api.cloudflare.com/client/v4/accounts/a/ai/v1/embeddings');
    reply.mockResolvedValueOnce(Response.json({ data: [{ index: 0, embedding: [1] }] }));
    await expect(embedder.passages(['a', 'b'])).rejects.toThrow('1 vectors for 2 texts');
    reply.mockRestore();
  });
});
