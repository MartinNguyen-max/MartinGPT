import type { Hono } from 'hono';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { createSafeFetch, type SafeFetch } from './crawl/safe-fetch.ts';
import type { Db } from './db/client.ts';
import { createFreeLlm, createLlm } from './rag/llm/index.ts';
import { createServices, type Services } from './services.ts';

/** The app and its services, the same on our own server and on Vercel. */
export function createRuntime(db: Db): { app: Hono; services: Services } {
  const publicFetch = createSafeFetch();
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
  const llm = createLlm();
  const services = createServices(db, llm, fetchPage, createFreeLlm(llm));
  const app = createApp(services);
  return { app, services };
}
