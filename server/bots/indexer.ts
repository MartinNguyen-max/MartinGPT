import type { CrawlProgress } from '../../shared/types.ts';
import { crawlSite, type CrawledSite } from '../crawl/crawler.ts';
import type { SafeFetch } from '../crawl/safe-fetch.ts';
import type { Db } from '../db/client.ts';
import { UserError } from '../lib/errors.ts';
import { chunkPage, factsChunk, type Chunk } from '../rag/chunk.ts';
import { embedPassages, toVector } from '../rag/embed.ts';
import { suggestQuestions } from '../rag/suggest.ts';

const EMBED_BATCH = 16;

/** Reads sites one at a time, so a burst of sign-ups can't exhaust the machine. */
export class Indexer {
  #db: Db;
  #fetch: SafeFetch;
  #queue: Promise<unknown> = Promise.resolve();
  #active = new Set<string>();

  constructor(db: Db, fetch: SafeFetch) {
    this.#db = db;
    this.#fetch = fetch;
  }

  get pending(): number {
    return this.#active.size;
  }

  /** Starts in the background; progress is stored on the bot. A bot that is already queued is left alone. */
  async enqueue(botId: string, maxPages: number): Promise<void> {
    if (this.#active.has(botId)) return;
    this.#active.add(botId);
    await this.#db.query(`update bots set status = 'pending', status_message = null, progress = null where id = $1`, [botId]);
    this.#queue = this.#queue
      .then(() => this.run(botId, maxPages))
      .catch((error: unknown) => console.error(`Indexing ${botId} failed`, error))
      .finally(() => this.#active.delete(botId));
  }

  async run(botId: string, maxPages: number): Promise<void> {
    const [bot] = await this.#db.query<{ url: string; company: string; last_indexed_at: string | null }>(
      `update bots set status = 'crawling' where id = $1 returning url, company, last_indexed_at`,
      [botId],
    );
    if (!bot) return;

    let saving: Promise<unknown> = Promise.resolve();
    const report = (progress: CrawlProgress) => {
      saving = this.#db.query('update bots set progress = $2::text::jsonb where id = $1', [botId, JSON.stringify(progress)]).catch(() => undefined);
    };
    try {
      const site = await crawlSite(bot.url, {
        fetch: this.#fetch,
        maxPages,
        onProgress: (p) => report({ ...p, phase: 'fetching' }),
      });
      const firstTime = !bot.last_indexed_at;
      const company = firstTime ? site.company : bot.company;
      const chunks = site.pages.flatMap(chunkPage);
      const facts = factsChunk(company, site.url, site.facts);
      if (facts) chunks.unshift(facts);
      const unique = [...new Map(chunks.map((chunk) => [chunk.content, chunk])).values()];

      const vectors: number[][] = [];
      for (let i = 0; i < unique.length; i += EMBED_BATCH) {
        report({ phase: 'indexing', found: unique.length, done: i });
        vectors.push(...(await embedPassages(unique.slice(i, i + EMBED_BATCH).map(embedText))));
      }
      await saving;
      await this.#save(botId, site, company, unique, vectors, firstTime);
    } catch (error) {
      await saving;
      if (!(error instanceof UserError)) console.error(`Crawling ${bot.url} failed`, error);
      const message = error instanceof UserError ? error.message : 'Der gik noget galt, da vi læste siden. Prøv igen.';
      // A failed refresh keeps the old content, so a live bot goes on answering.
      await this.#db.query(
        `update bots set status = case when last_indexed_at is null then 'failed' else 'ready' end,
                status_message = $2, progress = null where id = $1`,
        [botId, message],
      );
    }
  }

  async #save(botId: string, site: CrawledSite, company: string, chunks: Chunk[], vectors: number[][], firstTime: boolean) {
    await this.#db.transaction(async (tx) => {
      await tx.query('delete from pages where bot_id = $1', [botId]);
      await tx.query('delete from chunks where bot_id = $1 and faq_id is null', [botId]);
      for (const [i, page] of site.pages.entries()) {
        const chars = page.blocks.reduce((sum, block) => sum + block.text.length, 0);
        await tx.query('insert into pages (bot_id, url, title, chars, position) values ($1, $2, $3, $4, $5) on conflict do nothing', [
          botId, page.url, page.title, chars, i,
        ]);
      }
      for (const [i, chunk] of chunks.entries()) {
        await tx.query('insert into chunks (bot_id, url, title, content, embedding, position) values ($1, $2, $3, $4, $5::vector, $6)', [
          botId, chunk.url, chunk.title, chunk.content, toVector(vectors[i]!), i,
        ]);
      }
      await tx.query(
        `update bots set status = 'ready', status_message = null, progress = null, last_indexed_at = now(),
                suggestions = $2::text::jsonb, host = $3 where id = $1`,
        [botId, JSON.stringify(suggestQuestions(site)), site.host],
      );
      if (firstTime) {
        await tx.query(
          `update bots set company = $2, welcome = replace(welcome, company, $2) where id = $1`,
          [botId, company],
        );
      }
    });
  }
}

export const embedText = (chunk: Pick<Chunk, 'title' | 'content'>) => `${chunk.title}\n${chunk.content}`;

export async function saveFaq(db: Db, botId: string, faq: { id?: string; question: string; answer: string }): Promise<string> {
  const content = `## ${faq.question}\n${faq.answer}`;
  const [vector] = await embedPassages([content]);
  return db.transaction(async (tx) => {
    let id = faq.id;
    if (id) {
      const updated = await tx.query('update faqs set question = $3, answer = $4 where id = $1 and bot_id = $2 returning id', [
        id, botId, faq.question, faq.answer,
      ]);
      if (!updated.length) throw new UserError('Svaret findes ikke længere.', 404);
      await tx.query('delete from chunks where faq_id = $1', [id]);
    } else {
      const [row] = await tx.query<{ id: string }>('insert into faqs (bot_id, question, answer) values ($1, $2, $3) returning id', [
        botId, faq.question, faq.answer,
      ]);
      id = row!.id;
    }
    await tx.query(
      `insert into chunks (bot_id, faq_id, url, title, content, embedding) values ($1, $2, '', $3, $4, $5::vector)`,
      [botId, id, faq.question, content, toVector(vector!)],
    );
    return id;
  });
}
