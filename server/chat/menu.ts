import type { MenuNode } from '../../shared/types.ts';
import type { BotRow } from '../bots/bots.ts';
import type { Db } from '../db/client.ts';
import { UserError } from '../lib/errors.ts';
import { buildMenu, menuNode, type MenuItem } from '../rag/menu.ts';
import { openConversation, type ChatSource } from './chat.ts';

const KEEP_MS = 5 * 60_000;
/** Only to save time: the version tells when an entry is out of date. */
const cache = new Map<string, { version: string; root: MenuItem; at: number }>();

/** Call when the owner's own answers change, so the buttons show them at once, whichever instance answers. */
export const menuChanged = (db: Db, botId: string) => db.query('update bots set faq_version = faq_version + 1 where id = $1', [botId]);

async function menuRoot(db: Db, bot: Pick<BotRow, 'id' | 'company' | 'last_indexed_at' | 'faq_version'>): Promise<MenuItem> {
  const version = `${bot.company}|${bot.last_indexed_at && new Date(bot.last_indexed_at).toISOString()}|${bot.faq_version}`;
  const cached = cache.get(bot.id);
  if (cached && cached.version === version && Date.now() - cached.at < KEEP_MS) return cached.root;

  const [pages, chunks, faqs] = await Promise.all([
    db.query<{ url: string; title: string }>('select url, title from pages where bot_id = $1 order by position, title', [bot.id]),
    db.query<{ url: string; content: string }>(
      'select url, content from chunks where bot_id = $1 and faq_id is null order by position, id',
      [bot.id],
    ),
    db.query<{ question: string; answer: string }>('select question, answer from faqs where bot_id = $1 order by created_at', [bot.id]),
  ]);
  const root = buildMenu({ company: bot.company, pages, chunks, faqs });
  cache.set(bot.id, { version, root, at: Date.now() });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return root;
}

export interface MenuRequest {
  db: Db;
  bot: Pick<BotRow, 'id' | 'company' | 'last_indexed_at' | 'faq_version'>;
  node: string;
  conversationId?: string | undefined;
  source: ChatSource;
}

/**
 * Returns one step of the button bot. Every click after the first screen is saved like a chat
 * message, so the owner sees in the inbox and the statistics what visitors look for.
 */
export async function menuStep({ db, bot, node, conversationId, source }: MenuRequest): Promise<{ node: MenuNode; conversationId?: string }> {
  if (!bot.last_indexed_at) throw new UserError('Botten er ikke færdig med at læse hjemmesiden endnu.', 409);
  const step = menuNode(await menuRoot(db, bot), node);
  if (!step) throw new UserError('Emnet findes ikke længere. Start forfra.', 404);
  if (!node) return { node: step };

  const id = await openConversation(db, bot.id, conversationId, source);
  const insert = 'insert into messages (conversation_id, role, content, kind, sources) values ($1, $2, $3, $4, $5::text::jsonb)';
  await db.query(insert, [id, 'user', step.label, 'menu', '[]']);
  const sources = step.url ? [{ url: step.url, title: step.label }] : [];
  await db.query(insert, [id, 'assistant', step.text ?? `Viste emnerne under “${step.label}”.`, 'menu', JSON.stringify(sources)]);
  return { node: step, conversationId: id };
}
