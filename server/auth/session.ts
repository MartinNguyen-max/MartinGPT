import { createHash, randomBytes } from 'node:crypto';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Interval, PlanId } from '../../shared/plans.ts';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { UserError } from '../lib/errors.ts';

const COOKIE = 'martingpt_session';
const DAYS = 30;

export interface User {
  id: string;
  email: string;
  is_test: boolean;
  plan: PlanId;
  billing_interval: Interval | null;
  period_end: Date | string | null;
  cancel_at_period_end: boolean;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  /** Prepaid money for Forbrug, in øre. */
  balance_ore: number;
}

export type AuthEnv = { Variables: { user: User } };

/** Only the hash is stored: a leaked database can't be used to log in. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(c: Context, db: Db, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + DAYS * 86_400_000);
  await db.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [hashToken(token), userId, expires]);
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: config.isProduction, path: '/', expires });
}

export async function endSession(c: Context, db: Db): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await db.query('delete from sessions where token_hash = $1', [hashToken(token)]);
  deleteCookie(c, COOKIE, { path: '/' });
}

export async function currentUser(c: Context, db: Db): Promise<User | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const [user] = await db.query<User>(
    `select u.id, u.email, u.is_test, u.plan, u.billing_interval, u.period_end, u.cancel_at_period_end,
            u.stripe_customer_id, u.stripe_subscription_id, u.balance_ore
     from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  return user ?? null;
}

export const requireUser = (db: Db) =>
  createMiddleware<AuthEnv>(async (c, next) => {
    const user = await currentUser(c, db);
    if (!user) throw new UserError('Du skal logge ind først.', 401);
    c.set('user', user);
    await next();
  });
