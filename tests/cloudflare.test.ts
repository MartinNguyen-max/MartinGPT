import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.ts';
import type { SafeFetch } from '../server/crawl/safe-fetch.ts';
import { openPglite } from '../server/db/client.ts';
import type { Embedder } from '../server/rag/embed.ts';
import { CloudflareLlm } from '../server/rag/llm/cloudflare.ts';
import { createServices } from '../server/services.ts';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
/** The search is tested elsewhere, and the real model takes long to load. */
const embedder: Embedder = {
  engine: 'local', price: { input: 0, output: 0 }, model: 'fake', near: 0.5, sure: 0.9,
  passages: async (texts) => texts.map(() => [0.6, 0.8]), query: async () => [0.6, 0.8],
};

let server: Server;
let account: { accountId: string; token: string; baseURL: string };
let request: Record<string, any>;
let headers: IncomingMessage['headers'];
let respond: (res: ServerResponse) => void;

const say = (...texts: string[]) => (res: ServerResponse) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const lines = texts.map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
  // Cut in the middle of a line and of a letter, as networks do.
  const bytes = Buffer.from(lines);
  const cut = bytes.indexOf(Buffer.from('ø')) + 1 || 20;
  res.write(bytes.subarray(0, cut));
  setTimeout(() => res.end(bytes.subarray(cut)), 20);
};
const refuse = (status: number, body: unknown) => (res: ServerResponse) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
const QUOTA = { errors: [{ code: 3036, message: 'You have used up your daily free allocation of 10,000 neurons.' }] };

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (part) => (body += part)).on('end', () => {
      request = JSON.parse(body);
      headers = req.headers;
      respond(res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  account = { accountId: 'a', token: 'hemmelig', baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const collect = async (llm: CloudflareLlm) => {
  let text = '';
  for await (const piece of llm.stream({ system: 'S', history: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], prompt: 'P' })) text += piece;
  return text;
};

describe('Cloudflare', () => {
  it('streams text, also when the network splits it', async () => {
    respond = say('Et klip ', 'på lørdag ', 'er dør om dør.');
    expect(await collect(new CloudflareLlm(account, MODEL))).toBe('Et klip på lørdag er dør om dør.');
    expect(headers.authorization).toBe('Bearer hemmelig');
    expect(request).toMatchObject({ model: MODEL, stream: true, chat_template_kwargs: { enable_thinking: false } });
    expect(request.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
  });
  it('tells a used-up day from a busy moment', async () => {
    const llm = new CloudflareLlm(account, MODEL);
    respond = refuse(429, QUOTA);
    await expect(collect(llm)).rejects.toMatchObject({ quotaUsed: true });
    respond = refuse(429, { errors: [{ code: 3040, message: 'Capacity temporarily exceeded, please try again.' }] });
    await expect(collect(llm)).rejects.toMatchObject({ quotaUsed: false });
  });
  it('treats an empty answer as a fault', async () => {
    respond = say();
    await expect(collect(new CloudflareLlm(account, MODEL))).rejects.toThrow('answered nothing');
  });
});

describe('the chat on the free model', () => {
  const HTML = '<title>Salon</title><h1>Priser</h1><p>Herreklip koster 320 kr. Dameklip koster 450 kr. Vi klipper også børn, og prisen er 250 kr. Kom forbi og få en snak om dit hår.</p>';
  const site: SafeFetch = async (url) => ({ url, status: url.endsWith('.example/') ? 200 : 404, contentType: 'text/html', headers: {}, body: Buffer.from(HTML) });
  let ask: (message: string) => Promise<{ text: string; done: Record<string, unknown> }>;
  beforeAll(async () => {
    const db = await openPglite();
    const services = createServices(db, null, site, new CloudflareLlm(account, MODEL), embedder);
    const app = createApp(services);
    const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://salon.example' }, body: JSON.stringify(body) });
    const { bot } = (await (await post('/api/demo', { url: 'salon.example' })).json()) as { bot: { siteKey: string } };
    await services.indexer.work();
    ask = async (message) => {
      const events = (await (await post('/api/chat', { siteKey: bot.siteKey, message })).text()).split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
      return { text: events.map((e) => (e.type === 'text' ? e.text : '')).join(''), done: events.find((e) => e.type === 'done') };
    };
  });

  it('answers, but never with a price that is not on the page', async () => {
    respond = say('Et herreklip koster 320 kr.');
    expect((await ask('Hvad koster et herreklip?')).text).toBe('Et herreklip koster 320 kr.');
    respond = say('Et herreklip koster 299 kr.');
    expect((await ask('Hvad koster et herreklip?')).text).not.toContain('299');
  });
  it('switches to the buttons when the free allowance is used or Cloudflare is down', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const failure of [refuse(500, {}), (res: ServerResponse) => void res.destroy(), refuse(429, QUOTA)]) {
      respond = failure;
      const { text, done } = await ask('Hvad koster et herreklip?');
      expect(text).toMatch(/knapperne/);
      expect(done).toMatchObject({ showMenu: true });
    }
    // Once the allowance is gone, the chat opens with the buttons, and Cloudflare isn't asked again.
    respond = say('Må ikke spørges');
    expect((await ask('Hvad koster et herreklip?')).text).toMatch(/knapperne/);
    log.mockRestore();
    quiet.mockRestore();
  });
});
