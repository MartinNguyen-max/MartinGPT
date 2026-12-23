import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { createSafeFetch, type SafeFetch } from './crawl/safe-fetch.ts';
import { openDb } from './db/client.ts';
import { startMaintenance } from './maintenance.ts';
import { embedQuery } from './rag/embed.ts';
import { createFreeLlm, createLlm } from './rag/llm/index.ts';
import { LocalLlm } from './rag/llm/local.ts';
import { ensureExample } from './seed.ts';
import { createServices } from './services.ts';

const publicFetch = createSafeFetch();
let app: Hono;

/** The example shop lives on this server, which may be on localhost, so it is read without the network. */
const fetchPage: SafeFetch = async (url, options) => {
  const target = new URL(url);
  const isOwn = target.origin === new URL(config.publicUrl).origin && /^\/(eksempel\/|robots\.txt$|sitemap\.xml$)/.test(target.pathname);
  if (!isOwn) return publicFetch(url, options);
  const response = await app.request(target.pathname);
  return {
    url,
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  };
};

const db = await openDb();
const llm = createLlm();
const freeLlm = createFreeLlm(llm);
const services = createServices(db, llm, fetchPage, freeLlm);
app = createApp(services);

const server = serve({ fetch: app.fetch, port: config.port }, () => {
  console.info(`MartinGPT kører på ${config.publicUrl}`);
  console.info(`AI: ${llm?.name ?? 'ingen model, citerer siden'} | Gratis: ${freeLlm?.name ?? 'knapper'} | Betaling: ${services.billing.mode} | Testlogin: ${config.testLogin ? 'til' : 'fra'}`);
});

await startMaintenance(services);
await ensureExample(services);
embedQuery('start').catch((error: unknown) => console.error('Could not load the embedding model', error));
if (freeLlm instanceof LocalLlm) freeLlm.warmUp().catch((error: unknown) => console.error('Could not load the local model', error));

const stop = () => {
  server.close();
  db.close().finally(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
