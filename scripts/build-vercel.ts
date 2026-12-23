/**
 * Packs the app for Vercel in its Build Output format: files for the CDN and one function with the
 * whole server. Run by "npm run build:vercel" after the frontend is built.
 */
import { cpSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Big or native packages that only run on our own computers. Vercel never reaches the code that loads them. */
const LOCAL_ONLY = ['node-llama-cpp', '@huggingface/transformers', '@electric-sql/pglite', '@electric-sql/pglite-pgvector', 'playwright-core'];

export async function buildVercel(output = path.join(ROOT, '.vercel/output'), dist = path.join(ROOT, 'dist')): Promise<void> {
  rmSync(output, { recursive: true, force: true });
  const func = path.join(output, 'functions/server.func');
  mkdirSync(func, { recursive: true });

  // index.html goes in the function, which adds the security headers; everything else is static.
  cpSync(dist, path.join(output, 'static'), { recursive: true, filter: (file) => path.relative(dist, file) !== 'index.html' });
  cpSync(path.join(dist, 'index.html'), path.join(func, 'dist/index.html'));
  // The same places as in the repository, because the server finds them from its own location.
  cpSync(path.join(ROOT, 'server/db/schema.sql'), path.join(func, 'server/db/schema.sql'));
  cpSync(path.join(ROOT, 'example-site'), path.join(func, 'example-site'), { recursive: true });

  await build({
    entryPoints: [path.join(ROOT, 'server/vercel.ts')],
    outfile: path.join(func, 'server/index.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: LOCAL_ONLY,
    legalComments: 'none',
    logLevel: 'warning',
    // Some packages still call require() for Node's own modules.
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });

  const json = (file: string, value: unknown) => writeFileSync(path.join(output, file), `${JSON.stringify(value, null, 2)}\n`);
  json('functions/server.func/package.json', { type: 'module' });
  json('functions/server.func/.vc-config.json', {
    runtime: 'nodejs26.x',
    handler: 'server/index.js',
    launcherType: 'Nodejs',
    shouldAddHelpers: false,
    supportsResponseStreaming: true,
    // The most the free plan allows. Reading a site takes one to two minutes.
    maxDuration: 300,
    // Frankfurt, next to the database.
    regions: ['fra1'],
  });
  json('config.json', {
    version: 3,
    routes: [
      { src: '/assets/.*', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
      { src: '/widget\\.js', headers: { 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' }, continue: true },
      { handle: 'filesystem' },
      { src: '/.*', dest: '/server' },
    ],
    // The free plan allows once a day, some time within the hour.
    crons: [{ path: '/api/cron/maintenance', schedule: '0 3 * * *' }],
  });
}

if (import.meta.main) {
  await buildVercel();
  const size = statSync(path.join(ROOT, '.vercel/output/functions/server.func/server/index.js')).size;
  console.info(`.vercel/output: function ${(size / 1024 / 1024).toFixed(1)} MB`);
}
