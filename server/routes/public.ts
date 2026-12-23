import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { DEMO_LIMITS, LIMITS } from '../../shared/plans.ts';
import type { AppConfig, ChatEvent } from '../../shared/types.ts';
import { botBySiteKey, createBot, isUuid, originAllowed, toBot, toPublicBot, type BotWithPlan } from '../bots/bots.ts';
import { chat, hasAnswers, openConversation, pickLlm, type ChatSource } from '../chat/chat.ts';
import { afterAnswer } from '../billing/usage.ts';
import { menuStep } from '../chat/menu.ts';
import { config } from '../config.ts';
import { background } from '../lib/background.ts';
import { cacheWidget } from '../lib/edge-cache.ts';
import { UserError } from '../lib/errors.ts';
import { RateLimiter } from '../lib/rate-limit.ts';
import { clientIp, emailField, readBody } from '../lib/request.ts';
import type { Services } from '../services.ts';

const siteKey = z.string().max(64);
const chatBody = z.object({
  siteKey,
  conversationId: z.string().max(64).optional(),
  message: z.string({ error: 'Skriv et spørgsmål.' }).trim().min(1, 'Skriv et spørgsmål.').max(500, 'Spørgsmålet må højst være på 500 tegn.'),
});
const leadBody = z.object({
  siteKey,
  conversationId: z.string().max(64).optional(),
  email: emailField,
  message: z.string({ error: 'Skriv en besked.' }).trim().min(1, 'Skriv en besked.').max(2000, 'Beskeden er for lang.'),
});
const menuBody = z.object({
  siteKey,
  conversationId: z.string().max(64).optional(),
  node: z.string().max(40).regex(/^(\d{1,3}(\.\d{1,3})*)?$/),
});
const feedbackBody = z.object({ siteKey, conversationId: z.string().max(64), helpful: z.boolean() });
const demoBody = z.object({ url: z.string({ error: 'Skriv en webadresse.' }).trim().min(1, 'Skriv en webadresse.').max(500) });

/** Endpoints for visitors: the widget on customers' sites and the demo on the landing page. */
export function publicRoutes(services: Services) {
  const { db, indexer, llm, freeLlm, embedder, budget, billing, mailer } = services;
  const app = new Hono();
  const visitorMinute = new RateLimiter(db, 'visitorMinute', 12, 60_000);
  const visitorDay = new RateLimiter(db, 'visitorDay', 150, 24 * 3_600_000);
  const leadLimit = new RateLimiter(db, 'leadLimit', 5, 10 * 60_000);
  const clickLimit = new RateLimiter(db, 'clickLimit', 60, 60_000);
  const demoLimit = new RateLimiter(db, 'demoLimit', config.isProduction ? 5 : 100, 3_600_000);

  // The real gate is originAllowed below; CORS only lets browsers on other sites read the reply.
  for (const path of ['/widget/*', '/chat', '/menu', '/leads', '/feedback']) app.use(path, cors({ origin: (origin) => origin, maxAge: 86_400 }));

  const load = async (key: string, origin: string | undefined, requireOrigin = true): Promise<BotWithPlan> => {
    const bot = await botBySiteKey(db, key);
    if (!bot) throw new UserError('Botten findes ikke længere.', 404);
    if (requireOrigin && !originAllowed(bot, origin)) throw new UserError('Botten er ikke sat op til dette domæne.', 403);
    return bot;
  };

  const sourceOf = (bot: BotWithPlan, origin: string | undefined): ChatSource =>
    !bot.user_id ? 'demo' : origin === new URL(config.publicUrl).origin ? 'test' : 'widget';

  app.get('/config', (c) =>
    c.json({ testLogin: config.testLogin, signupsOpen: config.signupsOpen, payments: billing.mode, mail: mailer.enabled, engine: llm?.name ?? 'extract', freeEngine: freeLlm && freeLlm.name !== 'claude' ? freeLlm.name : 'extract' } satisfies AppConfig),
  );

  app.get('/widget/:siteKey', async (c) => {
    // Browsers leave out Origin on same-origin GET requests.
    const origin = c.req.header('origin');
    const bot = await load(c.req.param('siteKey'), origin, origin !== undefined);
    if (!bot.last_indexed_at) throw new UserError('Botten er ikke klar endnu.', 409);
    // Visitors write their questions whenever a model can answer them; buttons only when none can.
    const model = pickLlm(bot, llm, freeLlm);
    const mode = model && (await budget.isOpen(model.name)) ? 'ai' : 'menu';
    const branding = !bot.plan || LIMITS[bot.plan].branding;
    // An owner who has paid may hide the chat when the answers run out. Their own previews still show it.
    const onSite = sourceOf(bot, origin) === 'widget';
    const hidden = !hasAnswers(bot) && bot.plan !== null && bot.plan !== 'gratis' && bot.when_empty === 'skjul' && onSite;
    if (origin && onSite && bot.user_id) cacheWidget(c, bot.user_id);
    return c.json({ ...toPublicBot(bot, branding, mode), ...(hidden && { hidden }) });
  });

  app.post('/chat', async (c) => {
    const body = await readBody(c, chatBody);
    const origin = c.req.header('origin');
    const bot = await load(body.siteKey, origin);
    const visitor = `${clientIp(c)}:${bot.id}`;
    await visitorMinute.check(visitor);
    await visitorDay.check(visitor, 'Du har stillet mange spørgsmål i dag. Prøv igen i morgen, eller skriv direkte til virksomheden.');
    const source = sourceOf(bot, origin);

    return streamSSE(c, async (stream) => {
      const abort = new AbortController();
      stream.onAbort(() => abort.abort());
      const send = (event: ChatEvent) => stream.writeSSE({ data: JSON.stringify(event) });
      try {
        const onPaidAnswer = (userId: string) => background(afterAnswer(services, userId), 'Usage check');
        for await (const event of chat({ ...body, db, llm, freeLlm, embedder, bot, source, signal: abort.signal, onPaidAnswer })) await send(event);
      } catch (error) {
        if (abort.signal.aborted) return;
        if (!(error instanceof UserError)) console.error('Chat failed', error);
        await send({ type: 'error', message: error instanceof UserError ? error.message : 'Noget gik galt. Prøv igen om lidt.' });
      }
    });
  });

  app.post('/menu', async (c) => {
    const body = await readBody(c, menuBody);
    const origin = c.req.header('origin');
    const bot = await load(body.siteKey, origin);
    await clickLimit.check(`${clientIp(c)}:${bot.id}`);
    return c.json(await menuStep({ db, bot, node: body.node, conversationId: body.conversationId, source: sourceOf(bot, origin) }));
  });

  app.post('/leads', async (c) => {
    const body = await readBody(c, leadBody);
    const origin = c.req.header('origin');
    const bot = await load(body.siteKey, origin);
    await leadLimit.check(clientIp(c));
    // Every message belongs to a conversation, so the owner can read and answer it in one place.
    const conversationId = await openConversation(db, bot.id, body.conversationId, sourceOf(bot, origin));
    await db.query('insert into leads (bot_id, conversation_id, email, message) values ($1, $2, $3, $4)', [
      bot.id, conversationId, body.email, body.message,
    ]);
    await db.query(`insert into messages (conversation_id, role, content, kind) values ($1, 'user', $2, 'lead')`, [conversationId, body.message]);
    const link = `${config.publicUrl}/app/bot/${bot.id}?samtale=${conversationId}`;
    if (bot.notify_email) {
      background(mailer.send({
        to: bot.notify_email,
        replyTo: body.email,
        subject: `Ny henvendelse fra ${bot.host}`,
        text: `${body.email} skriver:\n\n${body.message}\n\nSvar kunden på denne mail, eller læs samtalen og svar her:\n${link}`,
      }), 'Lead mail');
    }
    return c.json({ ok: true }, 201);
  });

  app.post('/feedback', async (c) => {
    const body = await readBody(c, feedbackBody);
    const bot = await load(body.siteKey, c.req.header('origin'));
    await clickLimit.check(clientIp(c));
    if (isUuid(body.conversationId)) {
      await db.query('update conversations set helpful = $3 where id = $1 and bot_id = $2', [body.conversationId, bot.id, body.helpful]);
    }
    return c.json({ ok: true });
  });

  app.post('/demo', async (c) => {
    const { url } = await readBody(c, demoBody);
    if ((await indexer.pending()) > 20) throw new UserError('Mange prøver lige nu. Prøv igen om et par minutter.', 503);
    await demoLimit.check(clientIp(c), 'Du har prøvet mange sider. Vent en time, eller opret en gratis konto.');
    const bot = await createBot(db, url, null);
    await indexer.enqueue(bot.id, DEMO_LIMITS.pages);
    return c.json({ bot: toBot(bot) }, 201);
  });

  app.get('/demo/:siteKey', async (c) => {
    const bot = await botBySiteKey(db, c.req.param('siteKey'));
    if (!bot || bot.user_id) throw new UserError('Prøvebotten er udløbet. Lav en ny.', 404);
    indexer.resume(bot);
    return c.json({ bot: toBot(bot) });
  });

  return app;
}
