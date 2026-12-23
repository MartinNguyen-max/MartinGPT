import { serve } from '@hono/node-server';
import { config } from './config.ts';
import { openDb } from './db/client.ts';
import { runMaintenance } from './maintenance.ts';
import { LocalEmbedder } from './rag/embed.ts';
import { LocalLlm } from './rag/llm/local.ts';
import { createRuntime } from './runtime.ts';

const db = await openDb();
const { app, services } = createRuntime(db);
const { llm, freeLlm, embedder, billing } = services;

const server = serve({ fetch: app.fetch, port: config.port }, () => {
  console.info(`MartinGPT kører på ${config.publicUrl}`);
  console.info(`AI: ${llm?.name ?? 'ingen model, citerer siden'} | Gratis: ${freeLlm?.name ?? 'knapper'} | Betaling: ${billing.mode} | Testlogin: ${config.testLogin ? 'til' : 'fra'}`);
});

// Once at the start. After that, call /api/cron/maintenance once a day.
runMaintenance(services).catch((error: unknown) => console.error('Maintenance failed', error));
if (embedder instanceof LocalEmbedder) embedder.query('start').catch((error: unknown) => console.error('Could not load the embedding model', error));
if (freeLlm instanceof LocalLlm) freeLlm.warmUp().catch((error: unknown) => console.error('Could not load the local model', error));

const stop = () => {
  server.close();
  db.close().finally(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
