import { Hono } from 'hono';
import { z } from 'zod';
import { LIMITS } from '../../shared/plans.ts';
import type { BotPage, ChatMessage, ConversationDetail, ConversationSummary, Faq, Lead, Stats } from '../../shared/types.ts';
import { requireUser, type AuthEnv } from '../auth/session.ts';
import { createBot, isUuid, listBots, ownedBot, toBot } from '../bots/bots.ts';
import { saveFaq } from '../bots/indexer.ts';
import { menuChanged } from '../chat/menu.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import { UserError } from '../lib/errors.ts';
import { emailField, readBody } from '../lib/request.ts';
import type { Services } from '../services.ts';

const createBody = z.object({ url: z.string({ error: 'Skriv en webadresse.' }).trim().min(1, 'Skriv en webadresse.').max(500) });
const settings = z.object({
  name: z.string().trim().min(1, 'Botten skal have et navn.').max(30, 'Navnet må højst være på 30 tegn.'),
  company: z.string().trim().min(1, 'Skriv virksomhedens navn.').max(60, 'Navnet må højst være på 60 tegn.'),
  color: z.string().regex(/^#[\da-f]{6}$/i, 'Vælg en farve.'),
  tone: z.enum(['venlig', 'formel', 'frisk']),
  welcome: z.string().trim().min(1, 'Skriv en velkomst.').max(200, 'Velkomsten må højst være på 200 tegn.'),
  notifyEmail: z.union([z.literal(''), emailField]),
  launcher: z.object({
    style: z.enum(['both', 'icon', 'text']),
    icon: z.enum(['chat', 'dots', 'question', 'mail', 'smile']),
    text: z.string().trim().min(1, 'Skriv teksten på knappen.').max(24, 'Teksten på knappen må højst være på 24 tegn.'),
    side: z.enum(['right', 'left']),
  }).optional(),
});
const faqBody = z.object({
  question: z.string().trim().min(3, 'Skriv et spørgsmål.').max(200, 'Spørgsmålet må højst være på 200 tegn.'),
  answer: z.string().trim().min(1, 'Skriv et svar.').max(1000, 'Svaret må højst være på 1000 tegn.'),
});
const replyBody = z.object({ text: z.string({ error: 'Skriv et svar.' }).trim().min(1, 'Skriv et svar.').max(4000, 'Svaret er for langt.') });
const MAX_FAQS = 200;
const LEAD_COLUMNS = `id, email, message, handled, created_at as "createdAt", conversation_id as "conversationId", reply, replied_at as "repliedAt"`;

export function botRoutes({ db, indexer, embedder, mailer }: Services) {
  const app = new Hono<AuthEnv>();
  app.use('*', requireUser(db));

  app.get('/', async (c) => c.json({ bots: (await listBots(db, c.var.user.id)).map(toBot) }));

  app.post('/', async (c) => {
    const { url } = await readBody(c, createBody);
    const bot = await createBot(db, url, c.var.user);
    await indexer.enqueue(bot.id, LIMITS[c.var.user.plan].pages);
    return c.json({ bot: toBot(bot) }, 201);
  });

  app.get('/:id', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    indexer.resume(bot);
    return c.json({ bot: toBot(bot) });
  });

  app.patch('/:id', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const s = await readBody(c, settings);
    await db.query(
      `update bots set name = $2, company = $3, color = $4, tone = $5, welcome = $6, notify_email = $7,
              launcher = coalesce($8::text::jsonb, launcher) where id = $1`,
      [bot.id, s.name, s.company, s.color, s.tone, s.welcome, s.notifyEmail, s.launcher ? JSON.stringify(s.launcher) : null],
    );
    refreshWidgets(c.var.user.id);
    return c.json({ bot: toBot(await ownedBot(db, c.var.user.id, bot.id)) });
  });

  app.delete('/:id', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    await db.query('delete from bots where id = $1', [bot.id]);
    refreshWidgets(c.var.user.id);
    return c.json({ ok: true });
  });

  app.post('/:id/reindex', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    await indexer.enqueue(bot.id, LIMITS[c.var.user.plan].pages);
    return c.json({ bot: toBot(await ownedBot(db, c.var.user.id, bot.id)) });
  });

  app.get('/:id/content', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const [pages, faqs] = await Promise.all([
      db.query<BotPage>('select id, url, title, chars from pages where bot_id = $1 order by url', [bot.id]),
      db.query<Faq>('select id, question, answer from faqs where bot_id = $1 order by created_at desc', [bot.id]),
    ]);
    return c.json({ pages, faqs });
  });

  app.post('/:id/faqs', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const body = await readBody(c, faqBody);
    const [row] = await db.query<{ count: number }>('select count(*)::int as count from faqs where bot_id = $1', [bot.id]);
    if (row!.count >= MAX_FAQS) throw new UserError(`Du kan have ${MAX_FAQS} egne svar pr. bot.`);
    const id = await saveFaq(db, embedder, bot.id, body);
    await menuChanged(db, bot.id);
    return c.json({ id }, 201);
  });

  app.put('/:id/faqs/:faqId', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const id = c.req.param('faqId');
    if (!isUuid(id)) throw new UserError('Svaret findes ikke længere.', 404);
    await saveFaq(db, embedder, bot.id, { id, ...(await readBody(c, faqBody)) });
    await menuChanged(db, bot.id);
    return c.json({ ok: true });
  });

  app.delete('/:id/faqs/:faqId', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    if (isUuid(c.req.param('faqId'))) await db.query('delete from faqs where id = $1 and bot_id = $2', [c.req.param('faqId'), bot.id]);
    await menuChanged(db, bot.id);
    return c.json({ ok: true });
  });

  app.get('/:id/conversations', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const conversations = await db.query<ConversationSummary>(
      `select c.id, c.source, c.created_at as "createdAt", c.last_at as "lastAt",
              count(m.id)::int as "messageCount",
              (array_agg(m.content order by m.created_at) filter (where m.role = 'user'))[1] as "firstQuestion",
              coalesce(bool_or(m.kind = 'unknown'), false) as "hasUnknown",
              coalesce(bool_or(m.role = 'assistant' and m.kind in ('answer', 'menu')), false) as answered,
              (select l.email from leads l where l.conversation_id = c.id order by l.created_at desc limit 1) as "leadEmail",
              c.helpful,
              exists (select 1 from leads l where l.conversation_id = c.id and not l.handled) as waiting,
              (array_agg(m.content order by m.created_at desc))[1] as preview
       from conversations c join messages m on m.conversation_id = c.id
       where c.bot_id = $1 group by c.id order by c.last_at desc limit 100`,
      [bot.id],
    );
    return c.json({ conversations });
  });

  app.get('/:id/conversations/:conversationId', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const id = c.req.param('conversationId');
    const [conversation] = isUuid(id)
      ? await db.query<Omit<ConversationDetail, 'messages' | 'leads'>>(
          'select id, source, created_at as "createdAt", helpful from conversations where id = $1 and bot_id = $2',
          [id, bot.id],
        )
      : [];
    if (!conversation) throw new UserError('Samtalen er slettet.', 404);
    const [messages, leads] = await Promise.all([
      db.query<ChatMessage>(
        `select id, role, content, kind, sources, created_at as "createdAt" from messages where conversation_id = $1 order by created_at`,
        [id],
      ),
      db.query<Lead>(`select ${LEAD_COLUMNS} from leads where conversation_id = $1 order by created_at`, [id]),
    ]);
    return c.json({ conversation: { ...conversation, messages, leads } satisfies ConversationDetail });
  });

  app.delete('/:id/conversations/:conversationId', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const id = c.req.param('conversationId');
    if (isUuid(id)) {
      await db.query('delete from leads where conversation_id = $1 and bot_id = $2', [id, bot.id]);
      await db.query('delete from conversations where id = $1 and bot_id = $2', [id, bot.id]);
    }
    return c.json({ ok: true });
  });

  app.get('/:id/leads', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const leads = await db.query<Lead>(
      `select ${LEAD_COLUMNS}
       from leads where bot_id = $1 order by handled, created_at desc limit 200`,
      [bot.id],
    );
    return c.json({ leads });
  });

  app.patch('/:id/leads/:leadId', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const { handled } = await readBody(c, z.object({ handled: z.boolean() }));
    if (isUuid(c.req.param('leadId'))) {
      await db.query('update leads set handled = $3 where id = $1 and bot_id = $2', [c.req.param('leadId'), bot.id, handled]);
    }
    return c.json({ ok: true });
  });

  /** The owner answers a message from the form; it goes to the visitor by mail and stays in the conversation. */
  app.post('/:id/leads/:leadId/reply', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const { text } = await readBody(c, replyBody);
    const leadId = c.req.param('leadId');
    const [lead] = isUuid(leadId)
      ? await db.query<{ email: string; message: string; conversation_id: string | null }>(
          'select email, message, conversation_id from leads where id = $1 and bot_id = $2',
          [leadId, bot.id],
        )
      : [];
    if (!lead) throw new UserError('Beskeden findes ikke.', 404);
    await mailer.send({
      to: lead.email,
      ...(bot.notify_email ? { replyTo: bot.notify_email } : {}),
      subject: `Svar fra ${bot.company}`,
      text: `${text}\n\nVenlig hilsen\n${bot.company}\n\n---\nDu skrev på ${bot.host}:\n${lead.message}`,
    });
    await db.query('update leads set handled = true, reply = $2, replied_at = now() where id = $1', [leadId, text]);
    if (lead.conversation_id) {
      await db.query(`insert into messages (conversation_id, role, content, kind) values ($1, 'assistant', $2, 'owner')`, [lead.conversation_id, text]);
      await db.query('update conversations set last_at = now() where id = $1', [lead.conversation_id]);
    }
    return c.json({ sent: mailer.enabled });
  });

  app.get('/:id/stats', async (c) => {
    const bot = await ownedBot(db, c.var.user.id, c.req.param('id'));
    const turns = `with turns as (
      select m.conversation_id, m.role, m.content, m.created_at, m.kind,
             lead(m.kind) over (partition by m.conversation_id order by m.created_at) as reply
      from messages m join conversations c on c.id = m.conversation_id where c.bot_id = $1
    ), questions as (select * from turns where role = 'user' and kind is distinct from 'lead' and reply is distinct from 'smalltalk')`;
    const [totals, perDay, topQuestions, unanswered] = await Promise.all([
      db.query<Omit<Stats, 'perDay' | 'topQuestions' | 'unanswered'>>(
        `${turns} select (select count(*)::int from conversations where bot_id = $1) as conversations,
           (select count(*)::int from conversations where bot_id = $1 and helpful) as helpful,
           (select count(*)::int from conversations where bot_id = $1 and not helpful) as "notHelpful",
           (select count(*)::int from leads where bot_id = $1 and not handled) as waiting,
           count(*)::int as questions,
           (count(*) filter (where reply in ('answer', 'menu')))::int as answered,
           (count(*) filter (where reply = 'unknown'))::int as unknown from questions`,
        [bot.id],
      ),
      db.query<Stats['perDay'][number]>(
        `${turns}, days as (
           select generate_series((now() at time zone 'Europe/Copenhagen')::date - 13, (now() at time zone 'Europe/Copenhagen')::date, interval '1 day')::date as day
         )
         select to_char(d.day, 'YYYY-MM-DD') as day, count(q.content)::int as questions
         from days d left join questions q on (q.created_at at time zone 'Europe/Copenhagen')::date = d.day
         group by d.day order by d.day`,
        [bot.id],
      ),
      db.query<Stats['topQuestions'][number]>(
        `${turns} select min(content) as question, count(*)::int as count from questions
         group by lower(rtrim(content, ' ?!.')) order by count(*) desc, max(created_at) desc limit 8`,
        [bot.id],
      ),
      db.query<Stats['unanswered'][number]>(
        `${turns} select min(content) as question, count(*)::int as count, max(created_at) as "lastAt" from questions
         where reply = 'unknown' group by lower(rtrim(content, ' ?!.')) order by count(*) desc, max(created_at) desc limit 20`,
        [bot.id],
      ),
    ]);
    return c.json({ stats: { ...totals[0]!, perDay, topQuestions, unanswered } satisfies Stats });
  });

  return app;
}
