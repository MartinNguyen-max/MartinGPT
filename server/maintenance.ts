import { PLANS, RETENTION_DAYS, type PlanId } from '../shared/plans.ts';
import type { Services } from './services.ts';

const HOUR = 3_600_000;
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

/** Runs every hour: deletes what we promised to delete and refreshes old content. */
export async function runMaintenance({ db, indexer }: Services): Promise<void> {
  await db.query('delete from sessions where expires_at < now()');
  await db.query('delete from password_resets where expires_at < now()');
  await db.query('delete from bots where expires_at < now()');
  await db.query(`delete from leads where created_at < now() - make_interval(days => $1)`, [RETENTION_DAYS]);
  await db.query(`delete from conversations where last_at < now() - make_interval(days => $1)`, [RETENTION_DAYS]);
  // Test subscriptions end here; Stripe ends real ones through the webhook.
  await db.query(
    `update users set plan = case when balance_ore > 0 then 'forbrug' else 'gratis' end, billing_interval = null, period_end = null, cancel_at_period_end = false
     where cancel_at_period_end and period_end < now() and stripe_subscription_id is null`,
  );

  await moveLeadsIntoConversations(db);

  const stale = await db.query<{ id: string; plan: PlanId }>(
    `select b.id, u.plan from bots b join users u on u.id = b.user_id
     where b.last_indexed_at < now() - make_interval(days => $1) and b.status = 'ready' order by b.last_indexed_at limit 20`,
    [REINDEX_DAYS],
  );
  for (const bot of stale) await indexer.enqueue(bot.id, PLANS[bot.plan].pages);
}

export async function startMaintenance(services: Services): Promise<void> {
  // The queue lives in memory, so work interrupted by a restart is picked up again here.
  const interrupted = await services.db.query<{ id: string; plan: PlanId | null }>(
    `select b.id, u.plan from bots b left join users u on u.id = b.user_id where b.status in ('pending', 'crawling')`,
  );
  for (const bot of interrupted) await services.indexer.enqueue(bot.id, PLANS[bot.plan ?? 'gratis'].pages);

  const run = () => runMaintenance(services).catch((error: unknown) => console.error('Maintenance failed', error));
  await run();
  setInterval(run, HOUR).unref();
}
