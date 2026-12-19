import { DEMO_LIMITS, PLANS, PREPAID } from '../../shared/plans.ts';
import type { AnswerKind, ChatEvent, Source } from '../../shared/types.ts';
import { isUuid, type BotWithPlan } from '../bots/bots.ts';
import type { Db } from '../db/client.ts';
import { UserError } from '../lib/errors.ts';
import { answer } from '../rag/answer.ts';
import type { Llm, Turn } from '../rag/llm/types.ts';

export type ChatSource = 'widget' | 'demo' | 'test';

export const currentMonth = () => new Date().toISOString().slice(0, 7);

export async function aiAnswersUsed(db: Db, userId: string): Promise<number> {
  const [row] = await db.query<{ ai_answers: number }>('select ai_answers from usage where user_id = $1 and month = $2', [userId, currentMonth()]);
  return row?.ai_answers ?? 0;
}

/** Whether the owner's plan, or prepaid balance on Forbrug, pays for one more AI answer. */
export async function canAnswer(db: Db, bot: Pick<BotWithPlan, 'user_id' | 'plan' | 'balance_ore'>): Promise<boolean> {
  if (!bot.user_id || !bot.plan) return true;
  if (bot.plan === 'forbrug') return (bot.balance_ore ?? 0) >= PREPAID.perAnswer;
  return (await aiAnswersUsed(db, bot.user_id)) < PLANS[bot.plan].aiAnswers;
}

export async function openConversation(db: Db, botId: string, id: string | undefined, source: ChatSource): Promise<string> {
  if (isUuid(id)) {
    const [known] = await db.query<{ id: string }>('update conversations set last_at = now() where id = $1 and bot_id = $2 returning id', [id, botId]);
    if (known) return known.id;
  }
  const [created] = await db.query<{ id: string }>('insert into conversations (bot_id, source) values ($1, $2) returning id', [botId, source]);
  return created!.id;
}

export interface ChatRequest {
  db: Db;
  llm: Llm | null;
  bot: BotWithPlan;
  message: string;
  conversationId?: string | undefined;
  source: ChatSource;
  signal?: AbortSignal | undefined;
}

export async function* chat({ db, llm, bot, message, conversationId, source, signal }: ChatRequest): AsyncGenerator<ChatEvent> {
  if (!bot.last_indexed_at) throw new UserError('Botten er ikke færdig med at læse hjemmesiden endnu.', 409);

  if (!bot.user_id) {
    const [used] = await db.query<{ count: number }>(
      `select count(*)::int as count from messages m join conversations c on c.id = m.conversation_id where c.bot_id = $1 and m.role = 'user' and m.kind is null`,
      [bot.id],
    );
    if (used!.count >= DEMO_LIMITS.messages) {
      throw new UserError(`Prøvebotten svarer på ${DEMO_LIMITS.messages} spørgsmål. Opret en gratis konto for at fortsætte.`, 402);
    }
  }

  const id = await openConversation(db, bot.id, conversationId, source);
  yield { type: 'start', conversationId: id };

  const rows = await db.query<Turn>(
    `select role, content from (
       select role, content, created_at from messages
       where conversation_id = $1 and (kind is null or kind not in ('limit', 'lead', 'owner')) order by created_at desc limit 8
     ) recent order by created_at`,
    [id],
  );
  await db.query(`insert into messages (conversation_id, role, content) values ($1, 'user', $2)`, [id, message]);

  // Only AI writes answers. When it can't, the visitor gets the buttons instead of a guess.
  const plan = bot.plan ? PLANS[bot.plan] : null;
  const buttonsOnly = plan?.chat === 'menu' && source === 'widget';
  if (!llm || buttonsOnly || !(await canAnswer(db, bot))) {
    yield* finish(db, id, BUTTONS, { kind: 'limit', sources: [], askForEmail: false, showMenu: true });
    return;
  }

  let text = '';
  let kind: AnswerKind = 'unknown';
  let sources: Source[] = [];
  let askForEmail = true;
  let usedAi = false;
  try {
    const events = answer({
      db, llm, botId: bot.id, question: message, history: alternating(rows), signal,
      voice: { name: bot.name, company: bot.company, tone: bot.tone },
    });
    for await (const event of events) {
      if (event.type === 'done') ({ kind, sources, askForEmail, usedAi } = event);
      else {
        if (event.type === 'text') text += event.text;
        yield event;
      }
    }
  } catch (error) {
    if (signal?.aborted) return;
    console.error(`The ${llm.name} engine failed`, error);
    // Text already shown can't be taken back; with nothing said yet, the buttons take over.
    if (text) yield { type: 'error', message: 'Svaret blev afbrudt. Prøv at stille spørgsmålet igen.' };
    else yield* finish(db, id, DOWN, { kind: 'limit', sources: [], askForEmail: false, showMenu: true });
    return;
  }

  await saveReply(db, id, text.trim(), kind, sources);
  if (usedAi && bot.user_id) {
    await db.query(
      `insert into usage (user_id, month, ai_answers) values ($1, $2, 1)
       on conflict (user_id, month) do update set ai_answers = usage.ai_answers + 1`,
      [bot.user_id, currentMonth()],
    );
    // Two answers at the same moment can take the last øre twice; it never goes below zero.
    if (bot.plan === 'forbrug') {
      await db.query('update users set balance_ore = greatest(balance_ore - $2, 0) where id = $1', [bot.user_id, PREPAID.perAnswer]);
    }
  }
  yield { type: 'done', kind, sources, askForEmail };
}

const BUTTONS = 'Find svaret med knapperne herunder.';
const DOWN = 'AI’en kan ikke svare lige nu. Find svaret med knapperne herunder.';

const saveReply = (db: Db, conversationId: string, text: string, kind: AnswerKind, sources: Source[]) =>
  db.query('insert into messages (conversation_id, role, content, kind, sources) values ($1, $2, $3, $4, $5::text::jsonb)', [
    conversationId, 'assistant', text, kind, JSON.stringify(sources),
  ]);

async function* finish(db: Db, conversationId: string, text: string, done: Omit<Extract<ChatEvent, { type: 'done' }>, 'type'>): AsyncGenerator<ChatEvent> {
  await saveReply(db, conversationId, text, done.kind, done.sources);
  yield { type: 'text', text };
  yield { type: 'done', ...done };
}

/** Claude requires turns to alternate; an aborted answer can leave two questions in a row. */
export function alternating(turns: Turn[]): Turn[] {
  const result: Turn[] = [];
  for (const turn of turns) {
    if (result.at(-1)?.role === turn.role) result.pop();
    result.push(turn);
  }
  while (result[0]?.role === 'assistant') result.shift();
  if (result.at(-1)?.role === 'user') result.pop();
  return result;
}
