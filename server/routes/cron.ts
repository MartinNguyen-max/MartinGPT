import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config.ts';
import { UserError } from '../lib/errors.ts';
import { runMaintenance } from '../maintenance.ts';
import type { Services } from '../services.ts';

const digest = (text: string) => createHash('sha256').update(text).digest();

/** For the scheduler, which sends CRON_SECRET as a bearer token. Vercel does that by itself, with GET. */
export function cronRoutes(services: Services) {
  const app = new Hono();
  app.on(['GET', 'POST'], '/maintenance', async (c) => {
    const { cronSecret } = config;
    if (!cronSecret || !timingSafeEqual(digest(c.req.header('authorization') ?? ''), digest(`Bearer ${cronSecret}`))) {
      throw new UserError('Ingen adgang.', 401);
    }
    await runMaintenance(services);
    return c.json({ ok: true });
  });
  return app;
}
