import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import { secureHeaders } from 'hono/secure-headers';
import { config, ROOT } from './config.ts';
import { UserError } from './lib/errors.ts';
import { authRoutes } from './routes/auth.ts';
import { billingRoutes } from './routes/billing.ts';
import { botRoutes } from './routes/bots.ts';
import { cronRoutes } from './routes/cron.ts';
import { previewRoutes } from './routes/preview.ts';
import { publicRoutes } from './routes/public.ts';
import type { Services } from './services.ts';

const DIST = path.join(ROOT, 'dist');

const ROBOTS = `User-agent: *
Disallow: /api/
Disallow: /app

# Our own crawler only needs the example shop.
User-agent: MartinGPTBot
Disallow: /
Allow: /eksempel

Sitemap: ${config.publicUrl}/sitemap.xml
`;

/** Cookies are SameSite=Lax already; this also stops other sites on the same registrable domain. */
const sameOrigin = createMiddleware(async (c, next) => {
  const origin = c.req.header('origin');
  const allowed = [new URL(config.publicUrl).origin, ...(config.isProduction ? [] : ['http://localhost:5173'])];
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && origin && !allowed.includes(origin)) {
    throw new UserError('Forespørgslen kom fra et andet websted.', 403);
  }
  await next();
});

export function createApp(services: Services): Hono {
  const app = new Hono();

  app.onError((error, c) => {
    if (error instanceof UserError) return c.json({ error: error.message }, error.status);
    console.error(`${c.req.method} ${c.req.path} failed`, error);
    return c.json({ error: 'Noget gik galt hos os. Prøv igen om lidt.' }, 500);
  });

  // Before the app's own headers: the customer's front page gets its own, stricter sandbox.
  app.route('/api/side', previewRoutes(services));

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
        formAction: ["'self'"],
      },
      crossOriginResourcePolicy: false,
      strictTransportSecurity: config.isProduction ? 'max-age=31536000' : false,
    }),
  );
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024 }));

  app.route('/api', publicRoutes(services));
  for (const prefix of ['/api/me', '/api/auth/*', '/api/bots/*']) app.use(prefix, sameOrigin);
  for (const action of ['plan', 'topup', 'confirm-test', 'cancel', 'resume']) app.use(`/api/billing/${action}`, sameOrigin);
  app.route('/api/cron', cronRoutes(services));
  app.route('/api', authRoutes(services));
  app.route('/api/bots', botRoutes(services));
  app.route('/api/billing', billingRoutes(services));
  app.all('/api/*', (c) => c.json({ error: 'Findes ikke.' }, 404));

  app.get('/robots.txt', (c) => c.text(ROBOTS));
  app.get('/sitemap.xml', (c) => {
    const urls = ['/', '/privatliv', '/vilkaar'].map((p) => `<url><loc>${config.publicUrl}${p}</loc></url>`).join('');
    return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, 200, {
      'content-type': 'application/xml',
    });
  });

  app.use('/eksempel/*', serveStatic({ root: path.relative(process.cwd(), path.join(ROOT, 'example-site')) || '.', rewriteRequestPath: (p) => p.replace(/^\/eksempel/, '') }));
  app.get('/eksempel', (c) => c.redirect('/eksempel/', 301));

  // Files with a hash in the name never change; the widget must update quickly on customers' sites.
  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('cache-control', 'public, max-age=31536000, immutable');
  });
  app.use('/widget.js', async (c, next) => {
    await next();
    c.header('cache-control', 'public, max-age=300');
    c.header('access-control-allow-origin', '*');
  });
  app.use('*', serveStatic({ root: path.relative(process.cwd(), DIST) || '.' }));

  const index = path.join(DIST, 'index.html');
  app.get('*', (c) => {
    if (path.extname(c.req.path)) return c.text('Findes ikke', 404);
    if (!existsSync(index)) return c.text('Frontenden er ikke bygget. Kør "npm run build".', 503);
    return c.html(readFileSync(index, 'utf8'));
  });
  return app;
}
