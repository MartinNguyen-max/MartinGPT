import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildVercel } from '../scripts/build-vercel.ts';

/** Runs the finished function the way Vercel does: on its own, far from node_modules, against Postgres. */
describe('the Vercel build', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'martingpt-vercel-'));
  const output = path.join(dir, 'output');
  let database: PGLiteSocketServer;
  let child: ChildProcess;
  let base = '';

  beforeAll(async () => {
    const dist = path.join(dir, 'dist');
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>MartinGPT</title>');
    writeFileSync(path.join(dist, 'widget.js'), '');
    writeFileSync(path.join(dist, 'assets/app.js'), '');
    await buildVercel(output, dist);

    const pg = await PGlite.create({ extensions: { vector } });
    database = new PGLiteSocketServer({ db: pg, port: 54392, host: '127.0.0.1', maxConnections: 10 });
    await database.start();

    const runner = path.join(dir, 'run.mjs');
    writeFileSync(runner, `import { createServer } from 'node:http';
import handler from './output/functions/server.func/server/index.js';
const server = createServer(handler).listen(0, '127.0.0.1', () => console.log('port ' + server.address().port));`);
    child = spawn(process.execPath, [runner], {
      cwd: path.join(output, 'functions/server.func'),
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, VERCEL: '1', PUBLIC_URL: 'https://martingpt.test', DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:54392/postgres?sslmode=disable' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const port = await new Promise<string>((resolve, reject) => {
      child.stdout!.on('data', (data: Buffer) => {
        const found = /port (\d+)/.exec(data.toString());
        if (found) resolve(found[1]!);
      });
      child.once('exit', (code) => reject(new Error(`The function stopped with code ${code}`)));
    });
    base = `http://127.0.0.1:${port}`;
  });
  afterAll(async () => {
    // Windows can't delete the folder until the process inside it is gone.
    if (child?.exitCode === null) await new Promise((resolve) => child.once('exit', resolve).kill());
    await database?.stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('puts files on the CDN and pages in the function', async () => {
    expect(existsSync(path.join(output, 'static/widget.js'))).toBe(true);
    expect(existsSync(path.join(output, 'static/index.html'))).toBe(false);
    const page = await fetch(`${base}/app/pakker`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(page.headers.get('strict-transport-security')).toBeTruthy();
    expect(await (await fetch(`${base}/eksempel/priser.html`)).text()).toContain('Salon Saks');
  });
  it('never offers the test login', async () => {
    expect(await (await fetch(`${base}/api/config`)).json()).toMatchObject({ testLogin: false, signupsOpen: false });
    expect((await fetch(`${base}/api/auth/test-login`, { method: 'POST' })).status).toBe(404);
  });
  it('is closed for new accounts until SIGNUPS_OPEN says otherwise', async () => {
    const reply = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@x.example', password: 'langtkodeord1' }) });
    expect(reply.status).toBe(403);
  });
  it('sets up the database at the first request that needs it', async () => {
    const answer = await fetch(`${base}/api/demo/sk_findes_ikke`);
    expect(answer.status).toBe(404);
    expect(await answer.json()).toEqual({ error: 'Prøvebotten er udløbet. Lav en ny.' });
  });
});
