import { randomBytes } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { PACKS } from '../../shared/plans.ts';
import type { Me } from '../../shared/types.ts';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../auth/password.ts';
import { currentUser, endSession, hashToken, startSession, type User } from '../auth/session.ts';
import { answersPerMonth } from '../billing/usage.ts';
import { aiAnswersUsed } from '../chat/chat.ts';
import { config } from '../config.ts';
import type { Services } from '../services.ts';
import { background } from '../lib/background.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import { UserError } from '../lib/errors.ts';
import { RateLimiter } from '../lib/rate-limit.ts';
import { clientIp, emailField, readBody } from '../lib/request.ts';
import { ensureExample, seedSampleConversations } from '../seed.ts';

const credentials = z.object({
  email: emailField,
  password: z.string({ error: 'Skriv en adgangskode.' }).min(10, 'Adgangskoden skal have mindst 10 tegn.').max(200, 'Adgangskoden er for lang.'),
});
const login = z.object({ email: emailField, password: z.string({ error: 'Skriv din adgangskode.' }).min(1, 'Skriv din adgangskode.').max(200) });

/** Settings the owner changes in the setup guide and on the pack page. Leave a field out to keep it. */
const settingsBody = z.object({
  usageMails: z.boolean().optional(),
  whenEmpty: z.enum(['knapper', 'skjul']).optional(),
  /** null turns automatic top-up off. */
  autoRefill: z.enum(Object.keys(PACKS) as [keyof typeof PACKS]).nullable().optional(),
  setupDone: z.boolean().optional(),
});

async function toMe(services: Services, user: User): Promise<Me> {
  return {
    id: user.id,
    email: user.email,
    isTest: user.is_test,
    tier: user.plan,
    answersLeft: user.answers_left,
    answersFilled: user.answers_filled,
    autoRefill: user.auto_refill,
    whenEmpty: user.when_empty,
    usageMails: user.usage_mails,
    setupDone: user.setup_done,
    cardSaved: Boolean(user.stripe_payment_method),
    usage: { thisMonth: await aiAnswersUsed(services.db, user.id), perMonth: await answersPerMonth(services.db, user.id) },
  };
}

export function authRoutes(services: Services) {
  const { db, mailer } = services;
  const perIp = new RateLimiter(db, 'auth-ip', 20, 15 * 60_000);
  const perAccount = new RateLimiter(db, 'auth-account', 8, 15 * 60_000);
  const app = new Hono();

  app.get('/me', async (c) => {
    const user = await currentUser(c, db);
    return c.json({ me: user && (await toMe(services, user)) });
  });

  app.post('/auth/signup', async (c) => {
    if (!config.signupsOpen) throw new UserError('Vi har ikke åbnet for nye konti endnu.', 403);
    await perIp.check(clientIp(c));
    const { email, password } = await readBody(c, credentials);
    const [user] = await db.query<{ id: string }>(
      'insert into users (email, password_hash) values ($1, $2) on conflict (email) do nothing returning id',
      [email, await hashPassword(password)],
    );
    if (!user) throw new UserError('Der findes allerede en konto med den e-mail. Log ind i stedet.', 409);
    await startSession(c, db, user.id);
    return c.json({ ok: true }, 201);
  });

  app.post('/auth/login', async (c) => {
    await perIp.check(clientIp(c));
    const { email, password } = await readBody(c, login);
    await perAccount.check(email, 'For mange forsøg på den konto. Vent et kvarter, og prøv igen.');
    const [user] = await db.query<{ id: string; password_hash: string }>('select id, password_hash from users where email = $1', [email]);
    const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !valid) throw new UserError('E-mail eller adgangskode er forkert.', 401);
    await startSession(c, db, user.id);
    return c.json({ ok: true });
  });

  app.post('/auth/logout', async (c) => {
    await endSession(c, db);
    return c.json({ ok: true });
  });

  app.post('/auth/test-login', async (c) => {
    if (!config.testLogin) throw new UserError('Testlogin er slået fra.', 404);
    const userId = await ensureExample(services);
    await seedSampleConversations(services, userId);
    await startSession(c, db, userId);
    return c.json({ ok: true });
  });

  app.post('/auth/forgot', async (c) => {
    await perIp.check(clientIp(c));
    const { email } = await readBody(c, z.object({ email: emailField }));
    await perAccount.check(`reset:${email}`);
    const [user] = await db.query<{ id: string }>('select id from users where email = $1 and not is_test', [email]);
    if (user) {
      const token = randomBytes(32).toString('base64url');
      await db.query("insert into password_resets (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 hour')", [hashToken(token), user.id]);
      background(mailer.send({
        to: email,
        subject: 'Ny adgangskode til MartinGPT',
        text: `Vælg en ny adgangskode her. Linket virker i en time.\n\n${config.publicUrl}/ny-adgangskode?token=${token}\n\nHar du ikke bedt om det, kan du se bort fra denne mail.`,
      }), 'Reset mail');
    }
    // The same reply either way, so the form can't be used to find out who has an account.
    return c.json({ ok: true });
  });

  app.post('/auth/reset', async (c) => {
    await perIp.check(clientIp(c));
    const { token, password } = await readBody(c, credentials.pick({ password: true }).extend({ token: z.string().max(100) }));
    const passwordHash = await hashPassword(password);
    const userId = await db.transaction(async (tx) => {
      const [reset] = await tx.query<{ user_id: string }>(
        'delete from password_resets where token_hash = $1 and expires_at > now() returning user_id',
        [hashToken(token)],
      );
      if (!reset) throw new UserError('Linket er udløbet eller brugt. Bed om et nyt.', 400);
      await tx.query('update users set password_hash = $2 where id = $1', [reset.user_id, passwordHash]);
      await tx.query('delete from sessions where user_id = $1', [reset.user_id]);
      return reset.user_id;
    });
    await startSession(c, db, userId);
    return c.json({ ok: true });
  });

  app.patch('/me', async (c) => {
    const user = await currentUser(c, db);
    if (!user) throw new UserError('Du skal logge ind først.', 401);
    const s = await readBody(c, settingsBody);
    await db.query(
      `update users set usage_mails = coalesce($2, usage_mails), when_empty = coalesce($3, when_empty),
              auto_refill = case when $4::boolean then $5 else auto_refill end, setup_done = coalesce($6, setup_done)
       where id = $1`,
      [user.id, s.usageMails ?? null, s.whenEmpty ?? null, s.autoRefill !== undefined, s.autoRefill ?? null, s.setupDone ?? null],
    );
    refreshWidgets(user.id);
    return c.json({ me: await toMe(services, (await currentUser(c, db))!) });
  });

  app.delete('/me', async (c) => {
    const user = await currentUser(c, db);
    if (!user) throw new UserError('Du skal logge ind først.', 401);
    await db.query('delete from users where id = $1', [user.id]);
    refreshWidgets(user.id);
    await endSession(c, db);
    return c.json({ ok: true });
  });

  return app;
}
