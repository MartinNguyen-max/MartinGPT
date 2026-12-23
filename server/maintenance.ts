import { LIMITS, RETENTION_DAYS, type Tier } from '../shared/plans.ts';
import { TestBilling } from './billing/billing.ts';
import { ensureExample } from './seed.ts';
import type { Services } from './services.ts';

const REINDEX_DAYS = 7;

/**
 * Messages from the form used to live apart from the conversations. The inbox shows conversations,
 * so older ones get one, and the message itself becomes part of it. Does nothing once done.
 */
export async function moveLeadsIntoConversations(db: Services['db']): Promise<void> {
  const orphans = await db.query<{ id: string; bot_id: string; created_at: Date }>('select id, bot_id, created_at from leads where conversation_id is null');
  for (const lead of orphans) {
    const [conversation] = await db.query<{ id: string }>(
      `insert into conversations (bot_id, source, created_at, last_at) values ($1, 'widget', $2, $2) returning id`,
      [lead.bot_id, lead.created_at],
    );
    await db.query('update leads set conversation_id = $2 where id = $1', [lead.id, conversation!.id]);
  }
  await db.query(
    `insert into messages (conversation_id, role, content, kind, created_at)
     select l.conversation_id, 'user', l.message, 'lead', l.created_at from leads l
     where l.conversation_id is not null and not exists (
       select 1 from messages m where m.conversation_id = l.conversation_id and m.kind = 'lead' and m.content = l.message
     )`,
  );
}

/**
 * Runs every day, called by /api/cron/maintenance: deletes what we promised to delete, refreshes old
 * content and picks up interrupted work. Safe to run at any time and as often as you like.
 */
export async function runMaintenance(services: Services): Promise<void> {
  const { db, indexer, embedder } = services;
  await ensureExample(services);
  if (services.billing instanceof TestBilling) await services.billing.renewDue();
  await db.query('delete from sessions where expires_at < now()');
  await db.query('delete from password_resets where expires_at < now()');
  await db.query('delete from bots where expires_at < now()');
  await db.query(`delete from leads where created_at < now() - make_interval(days => $1)`, [RETENTION_DAYS]);
  await db.query(`delete from conversations where last_at < now() - make_interval(days => $1)`, [RETENTION_DAYS]);
  // Only this month's and the latest purchase's notices matter; a year is plenty.
  await db.query(`delete from usage_notices where sent_at < now() - interval '400 days'`);

  await db.query('delete from rate_limits where resets_at < now()');
  await db.query(`delete from ai_days where day < current_date - 400`);

  await moveLeadsIntoConversations(db);

  // Old content, and content whose vectors are missing or come from another model.
  const stale = await db.query<{ id: string; plan: Tier }>(
    `select b.id, u.plan from bots b join users u on u.id = b.user_id
     where b.status = 'ready' and (
       b.last_indexed_at < now() - make_interval(days => $1)
       or exists (select 1 from chunks c where c.bot_id = b.id and c.embedding_model is distinct from $2)
     ) order by b.last_indexed_at limit 20`,
    [REINDEX_DAYS, embedder.model],
  );
  for (const bot of stale) await indexer.enqueue(bot.id, LIMITS[bot.plan].pages);

  // Bots that say they are being read but have no place in the queue, from before it was in the database.
  const lost = await db.query<{ id: string; plan: Tier | null }>(
    `select b.id, u.plan from bots b left join users u on u.id = b.user_id
     where b.status in ('pending', 'crawling') and not exists (select 1 from index_jobs j where j.bot_id = b.id)`,
  );
  for (const bot of lost) await indexer.enqueue(bot.id, LIMITS[bot.plan ?? 'gratis'].pages);
  await indexer.work();
}
