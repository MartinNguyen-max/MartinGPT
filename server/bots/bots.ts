import { readLauncher } from '../../shared/launcher.ts';
import { randomBytes } from 'node:crypto';
import { DEMO_LIMITS, LIMITS, type Tier, type WhenEmpty } from '../../shared/plans.ts';
import type { Bot, ChatMode, PublicBot } from '../../shared/types.ts';
import type { User } from '../auth/session.ts';
import { config } from '../config.ts';
import { bareHost, parseSiteUrl } from '../crawl/crawler.ts';
import type { Db } from '../db/client.ts';
import { UserError } from '../lib/errors.ts';

type Time = Date | string;

export interface BotRow {
  id: string;
  user_id: string | null;
  site_key: string;
  url: string;
  host: string;
  name: string;
  company: string;
  color: string;
  tone: Bot['tone'];
  welcome: string;
  notify_email: string;
  launcher: unknown;
  status: Bot['status'];
  status_message: string | null;
  progress: Bot['progress'];
  suggestions: string[];
  last_indexed_at: Time | null;
  faq_version: number;
  created_at: Time;
  expires_at: Time | null;
  page_count?: number;
}

const iso = (value: Time) => new Date(value).toISOString();

export const toBot = (row: BotRow): Bot => ({
  id: row.id,
  siteKey: row.site_key,
  url: row.url,
  host: row.host,
  name: row.name,
  company: row.company,
  color: row.color,
  tone: row.tone,
  welcome: row.welcome,
  notifyEmail: row.notify_email,
  launcher: readLauncher(row.launcher),
  status: row.status,
  statusMessage: row.status_message,
  progress: row.progress,
  suggestions: row.suggestions,
  pageCount: row.page_count ?? 0,
  lastIndexedAt: row.last_indexed_at && iso(row.last_indexed_at),
  createdAt: iso(row.created_at),
});

export const toPublicBot = (row: BotRow, branding: boolean, mode: ChatMode): PublicBot => ({
  siteKey: row.site_key,
  name: row.name,
  company: row.company,
  color: row.color,
  welcome: row.welcome,
  suggestions: row.suggestions,
  branding,
  privacyUrl: `${config.publicUrl}/privatliv`,
  mode,
  launcher: readLauncher(row.launcher),
});

const WITH_PAGES = 'select b.*, (select count(*)::int from pages p where p.bot_id = b.id) as page_count from bots b';

export async function createBot(db: Db, input: string, user: User | null): Promise<BotRow> {
  const url = parseSiteUrl(input);
  if (user) {
    const limit = LIMITS[user.plan].bots;
    const [row] = await db.query<{ count: number }>('select count(*)::int as count from bots where user_id = $1', [user.id]);
    if (row!.count >= limit) {
      throw new UserError(
        user.plan === 'gratis'
          ? 'Den gratis version dækker én hjemmeside. Vælg Mellem eller Stor for at få flere.'
          : user.plan === 'stor'
            ? `Du kan have ${limit} hjemmesider. Skriv til os, hvis du har brug for flere.`
            : `Din plan dækker ${limit === 1 ? 'én hjemmeside' : `${limit} hjemmesider`}. Vælg en større for at få flere.`,
        402,
      );
    }
  }
  const company = bareHost(url.hostname);
  const [bot] = await db.query<BotRow>(
    `insert into bots (user_id, site_key, url, host, name, company, welcome, notify_email, expires_at)
     values ($1, $2, $3, $4, 'Maja', $5, $6, $7, $8) returning *`,
    [
      user?.id ?? null,
      `sk_${randomBytes(12).toString('base64url')}`,
      url.href,
      bareHost(url.host),
      company,
      `Hej! Jeg er en AI-assistent og kan svare på spørgsmål om ${company}.`,
      user?.email ?? '',
      user ? null : new Date(Date.now() + DEMO_LIMITS.hours * 3_600_000),
    ],
  );
  return bot!;
}

export async function listBots(db: Db, userId: string): Promise<BotRow[]> {
  return db.query<BotRow>(`${WITH_PAGES} where b.user_id = $1 order by b.created_at`, [userId]);
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** Every dashboard route goes through this, so one customer can never reach another's bot. */
export async function ownedBot(db: Db, userId: string, botId: string): Promise<BotRow> {
  const [bot] = isUuid(botId) ? await db.query<BotRow>(`${WITH_PAGES} where b.id = $1 and b.user_id = $2`, [botId, userId]) : [];
  if (!bot) throw new UserError('Botten findes ikke.', 404);
  return bot;
}

/** The owner's plan and answers left; null for demo bots, which have no owner. */
export type BotWithPlan = BotRow & { plan: Tier | null; answers_left: number | null; when_empty: WhenEmpty | null };

export async function botBySiteKey(db: Db, siteKey: string): Promise<BotWithPlan | null> {
  const [bot] = await db.query<BotWithPlan>(
    `select b.*, u.plan, u.answers_left, u.when_empty from bots b left join users u on u.id = b.user_id
     where b.site_key = $1 and (b.expires_at is null or b.expires_at > now())`,
    [siteKey],
  );
  return bot ?? null;
}

/** The widget only works on the customer's own domain and on our own pages. */
export function originAllowed(bot: Pick<BotRow, 'host'>, origin: string | undefined): boolean {
  if (!origin || !URL.canParse(origin)) return false;
  if (origin === new URL(config.publicUrl).origin) return true;
  const { hostname, host } = new URL(origin);
  if (!config.isProduction && (hostname === 'localhost' || hostname === '127.0.0.1')) return true;
  const allowed = bareHost(bot.host);
  return bareHost(host) === allowed || host.endsWith(`.${allowed}`);
}
