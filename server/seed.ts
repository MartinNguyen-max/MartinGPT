import { randomBytes } from 'node:crypto';
import { LIMITS, PLANS } from '../shared/plans.ts';
import type { AnswerKind } from '../shared/types.ts';
import { hashPassword } from './auth/password.ts';
import { config } from './config.ts';
import type { Services } from './services.ts';

export const EXAMPLE_SITE_KEY = 'sk_eksempel';
const TEST_EMAIL = 'test@martingpt.example';

/** The example shop and its bot. The account gets a random password: only the test login opens it. */
export async function ensureExample({ db, indexer }: Services): Promise<string> {
  const [user] = await db.query<{ id: string }>(
    `insert into users (email, password_hash, is_test, plan, setup_done)
     values ($1, $2, true, 'mellem', true)
     on conflict (email) do update set is_test = true returning id`,
    [TEST_EMAIL, await hashPassword(randomBytes(24).toString('hex'))],
  );
  const [bot] = await db.query<{ id: string }>(
    `insert into bots (user_id, site_key, url, host, name, company, color, welcome)
     values ($1, $2, $3, $4, 'Maja', 'Salon Saks', '#7a3f78', 'Hej! Jeg er Maja, en AI-assistent for Salon Saks. Spørg mig om priser, åbningstider eller tidsbestilling.')
     on conflict (site_key) do nothing returning id`,
    [user!.id, EXAMPLE_SITE_KEY, `${config.publicUrl}/eksempel/`, new URL(config.publicUrl).host],
  );
  if (bot) await indexer.enqueue(bot.id, LIMITS.mellem.pages);
  // The example on the landing page shows the AI, so the test account never runs dry.
  await db.query(
    `update users set plan = 'mellem', answers_left = $2, answers_filled = $2, answers_empty_at = null,
            period_start = now(), period_end = now() + interval '1 month', cancel_at_period_end = false, next_plan = null
     where id = $1 and (answers_left < 1000 or period_end is null)`,
    [user!.id, PLANS.mellem.answers],
  );
  // The test account's address changed with the product name; the example bot follows it.
  await db.query('update bots set user_id = $1 where site_key = $2 and user_id is distinct from $1', [user!.id, EXAMPLE_SITE_KEY]);
  return user!.id;
}

type Sample = [question: string, answer: string, kind: AnswerKind];

const UNKNOWN = 'Det kan jeg ikke finde på hjemmesiden, og jeg vil ikke gætte. Skriv din e-mail herunder, så kan Salon Saks vende tilbage til dig.';
interface SampleConversation {
  daysAgo: number;
  turns: Sample[];
  helpful?: boolean;
  lead?: { email: string; message: string; reply?: string };
}
const SAMPLES: SampleConversation[] = [
  { daysAgo: 0, turns: [['Hvad koster et herreklip?', 'Et herreklip koster 320 kr.', 'answer'], ['Kan jeg komme uden tid?', 'Ja, om torsdagen mellem 15.00 og 19.00 kan du komme uden tid til herreklip.', 'answer']], helpful: true },
  { daysAgo: 0, turns: [['Laver I permanent?', UNKNOWN, 'unknown']], lead: { email: 'lise@kunde.example', message: 'Laver I permanent, og hvad koster det til langt hår?' } },
  { daysAgo: 1, turns: [['Har I åbent om mandagen?', 'Nej, vi har lukket om mandagen.', 'answer']] },
  { daysAgo: 2, turns: [['Hvad koster striber?', 'Striber koster fra 900 kr.', 'answer'], ['Laver I permanent?', UNKNOWN, 'unknown']] },
  { daysAgo: 4, turns: [['Hvor kan jeg parkere?', 'Der er betalt parkering i gaden og et parkeringshus to minutters gang fra salonen.', 'answer']], helpful: false },
  { daysAgo: 5, turns: [['Må jeg tage min hund med?', UNKNOWN, 'unknown']], lead: { email: 'omar@kunde.example', message: 'Må min hund komme med ind, mens jeg bliver klippet?', reply: 'Hej Omar. Ja, rolige hunde er velkomne. Vi har en vandskål klar.' } },
  { daysAgo: 7, turns: [['Hvad koster et herreklip?', 'Et herreklip koster 320 kr.', 'answer']], helpful: true },
  { daysAgo: 9, turns: [['Har I åbent om mandagen?', 'Nej, vi har lukket om mandagen.', 'answer'], ['Sælger I gavekort?', 'Ja, du kan købe gavekort i salonen. De gælder i tre år.', 'answer']] },
];

/**
 * Fills the inbox and the statistics, so there is something to look at right after the test login.
 * Only old conversations count as "already filled": the visitor may have tried the bot first.
 */
export async function seedSampleConversations({ db }: Services, userId: string): Promise<void> {
  const [bot] = await db.query<{ id: string }>(
    `select id from bots b where user_id = $1 and site_key = $2 and not exists (
       select 1 from conversations c where c.bot_id = b.id and c.created_at < now() - interval '1 day'
     )`,
    [userId, EXAMPLE_SITE_KEY],
  );
  if (!bot) return;
  await db.transaction(async (tx) => {
    for (const { daysAgo, turns, lead, helpful } of SAMPLES) {
      let time = Date.now() - daysAgo * 86_400_000 - 40 * 60_000;
      const next = () => new Date((time += 20_000));
      const [conversation] = await tx.query<{ id: string }>(
        `insert into conversations (bot_id, source, created_at, last_at, helpful) values ($1, 'widget', $2, $2, $3) returning id`,
        [bot.id, next(), helpful ?? null],
      );
      for (const [question, answer, kind] of turns) {
        const insert = 'insert into messages (conversation_id, role, content, kind, created_at) values ($1, $2, $3, $4, $5)';
        await tx.query(insert, [conversation!.id, 'user', question, null, next()]);
        await tx.query(insert, [conversation!.id, 'assistant', answer, kind, next()]);
      }
      if (lead) {
        const insert = 'insert into messages (conversation_id, role, content, kind, created_at) values ($1, $2, $3, $4, $5)';
        const at = next();
        await tx.query(insert, [conversation!.id, 'user', lead.message, 'lead', at]);
        const repliedAt = lead.reply ? next() : null;
        await tx.query(
          'insert into leads (bot_id, conversation_id, email, message, created_at, handled, reply, replied_at) values ($1, $2, $3, $4, $5, $6, $7, $8)',
          [bot.id, conversation!.id, lead.email, lead.message, at, Boolean(lead.reply), lead.reply ?? null, repliedAt],
        );
        if (lead.reply) await tx.query(insert, [conversation!.id, 'assistant', lead.reply, 'owner', repliedAt]);
        await tx.query('update conversations set last_at = $2 where id = $1', [conversation!.id, repliedAt ?? at]);
      }
    }
  });
}
