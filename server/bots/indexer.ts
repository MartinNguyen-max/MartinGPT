import type { CrawlProgress } from '../../shared/types.ts';
import { config } from '../config.ts';
import { crawlSite, type CrawledSite } from '../crawl/crawler.ts';
import type { SafeFetch } from '../crawl/safe-fetch.ts';
import type { Db } from '../db/client.ts';
import { background } from '../lib/background.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import { UserError } from '../lib/errors.ts';
import { chunkPage, factsChunk, type Chunk } from '../rag/chunk.ts';
import { toVector, type Embedder } from '../rag/embed.ts';
import { suggestQuestions } from '../rag/suggest.ts';

const EMBED_BATCH = 32;

/** How long a site may go without news before another instance takes over. Longer than the slowest single step. */
const LEASE_SECONDS = 120;
const MAX_ATTEMPTS = 3;
/** After this no new site is started, so that the last one finishes before Vercel's 300 seconds are up. */
const START_WITHIN_MS = 120_000;

interface Job {
  bot_id: string;
  max_pages: number;
  attempts: number;
  token: string;
}

/**
 * Reads sites from a queue in the database, one at a time in each instance, so a burst of sign-ups
 * can't exhaust the machine. If the instance closes midway, the site is read again from the start:
 * by the next request for its status, or by the daily maintenance.
 */
export class Indexer {
  #db: Db;
  #fetch: SafeFetch;
  #embedder: Embedder;
  #working: Promise<void> | undefined;
  #again = false;

  constructor(db: Db, fetch: SafeFetch, embedder: Embedder) {
    this.#db = db;
    this.#fetch = fetch;
    this.#embedder = embedder;
  }

  async pending(): Promise<number> {
    const [row] = await this.#db.query<{ count: number }>('select count(*)::int as count from index_jobs');
    return row!.count;
  }

  /** Starts in the background; progress is stored on the bot. A bot that is already queued is left alone. */
  async enqueue(botId: string, maxPages: number): Promise<void> {
    const pages = Math.min(maxPages, config.maxPages);
    await this.#db.query(
      `with job as (insert into index_jobs (bot_id, max_pages) values ($1, $2) on conflict (bot_id) do nothing returning bot_id)
       update bots set status = 'pending', status_message = null, progress = null from job where bots.id = job.bot_id`,
      [botId, pages],
    );
    background(this.work(), 'Indexing');
  }

  /** Called when someone looks at a bot that isn't ready: picks up the work if the instance that had it is gone. */
  resume(bot: { status: string }): void {
    if (bot.status === 'pending' || bot.status === 'crawling') background(this.work(), 'Indexing');
  }

  /** Reads until the queue is empty. Resolves when this instance is done. */
  work(): Promise<void> {
    this.#again = true;
    this.#working ??= this.#drain().finally(() => (this.#working = undefined));
    return this.#working;
  }

  async #drain(): Promise<void> {
    const started = Date.now();
    while (this.#again) {
      this.#again = false;
      while (Date.now() - started < START_WITHIN_MS) {
        const job = await this.#claim();
        if (!job) break;
        if (job.attempts > MAX_ATTEMPTS) await this.#fail(job.bot_id, 'Vi blev afbrudt flere gange, da vi læste siden. Prøv igen om lidt.');
        else await this.run(job.bot_id, job.max_pages, job.token);
        // Only if it is still ours: another instance may have taken over.
        await this.#db.query('delete from index_jobs where bot_id = $1 and token = $2', [job.bot_id, job.token]);
      }
    }
  }

  async #claim(): Promise<Job | undefined> {
    const [job] = await this.#db.query<Job>(
      `update index_jobs set token = gen_random_uuid(), attempts = attempts + 1, locked_until = now() + make_interval(secs => $1)
       where bot_id = (
         select bot_id from index_jobs where locked_until is null or locked_until < now()
         order by created_at limit 1 for update skip locked
       ) returning bot_id, max_pages, attempts, token`,
      [LEASE_SECONDS],
    );
    return job;
  }

  /** A failed refresh keeps the old content, so a live bot goes on answering. */
  async #fail(botId: string, message: string): Promise<void> {
    await this.#db.query(
      `update bots set status = case when last_indexed_at is null then 'failed' else 'ready' end,
              status_message = $2, progress = null where id = $1`,
      [botId, message],
    );
  }

  /** Without a token (in the eval) there is no queue, and nobody to hand over to. */
  async run(botId: string, maxPages: number, token?: string): Promise<void> {
    const [bot] = await this.#db.query<{ url: string; company: string; last_indexed_at: string | null; user_id: string | null }>(
      `update bots set status = 'crawling' where id = $1 returning url, company, last_indexed_at, user_id`,
      [botId],
    );
    if (!bot) return;

    let saving: Promise<unknown> = Promise.resolve();
    const report = (progress: CrawlProgress) => {
      saving = this.#db
        .query(
          `with held as (update index_jobs set locked_until = now() + make_interval(secs => $3) where bot_id = $1 and token = $4::uuid returning 1)
           update bots set progress = $2::text::jsonb where id = $1 and ($4::uuid is null or exists (select 1 from held))`,
          [botId, JSON.stringify(progress), LEASE_SECONDS, token ?? null],
        )
        .catch(() => undefined);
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

      const vectors = await this.#embed(unique.map(embedText), (done) => report({ phase: 'indexing', found: unique.length, done }));
      await saving;
      await this.#refreshFaqs(botId);
      await this.#save(botId, site, company, unique, vectors, firstTime, token);
      refreshWidgets(bot.user_id);
    } catch (error) {
      await saving;
      if (!(error instanceof UserError)) console.error(`Crawling ${bot.url} failed`, error);
      const message = error instanceof UserError ? error.message : 'Der gik noget galt, da vi læste siden. Prøv igen.';
      await this.#fail(botId, message);
    }
  }

  /** Without vectors the bot still works: buttons need none, and the search falls back to words. The maintenance tries again. */
  async #embed(texts: string[], onProgress: (done: number) => void): Promise<(number[] | null)[]> {
    const vectors: (number[] | null)[] = [];
    try {
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        onProgress(i);
        vectors.push(...(await this.#embedder.passages(texts.slice(i, i + EMBED_BATCH))));
      }
    } catch (error) {
      console.error('Saving the site without some of its vectors', error);
    }
    return texts.map((_, i) => vectors[i] ?? null);
  }

  /** The owner's own answers are not read again with the site, so after a change of model they are done here. */
  async #refreshFaqs(botId: string): Promise<void> {
    const old = await this.#db.query<{ id: string; content: string }>(
      'select id, content from chunks where bot_id = $1 and faq_id is not null and embedding_model is distinct from $2',
      [botId, this.#embedder.model],
    );
    const vectors = await this.#embed(old.map((chunk) => chunk.content), () => undefined);
    for (const [i, vector] of vectors.entries()) {
      if (vector) await this.#db.query('update chunks set embedding = $2::vector, embedding_model = $3 where id = $1', [old[i]!.id, toVector(vector), this.#embedder.model]);
    }
  }

  async #save(botId: string, site: CrawledSite, company: string, chunks: Chunk[], vectors: (number[] | null)[], firstTime: boolean, token?: string) {
    await this.#db.transaction(async (tx) => {
      if (token && !(await tx.query('select 1 from index_jobs where bot_id = $1 and token = $2 for update', [botId, token])).length) {
        console.warn(`Another instance has taken over ${botId}`);
        return;
      }
      await tx.query('delete from pages where bot_id = $1', [botId]);
      await tx.query('delete from chunks where bot_id = $1 and faq_id is null', [botId]);
      for (const [i, page] of site.pages.entries()) {
        const chars = page.blocks.reduce((sum, block) => sum + block.text.length, 0);
        await tx.query('insert into pages (bot_id, url, title, chars, position) values ($1, $2, $3, $4, $5) on conflict do nothing', [
          botId, page.url, page.title, chars, i,
        ]);
      }
      for (const [i, chunk] of chunks.entries()) {
        await tx.query('insert into chunks (bot_id, url, title, content, embedding, embedding_model, position) values ($1, $2, $3, $4, $5::vector, $6, $7)', [
          botId, chunk.url, chunk.title, chunk.content, vectors[i] ? toVector(vectors[i]) : null, vectors[i] ? this.#embedder.model : null, i,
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

export async function saveFaq(db: Db, embedder: Embedder, botId: string, faq: { id?: string; question: string; answer: string }): Promise<string> {
  const content = `## ${faq.question}\n${faq.answer}`;
  const [vector] = await embedder.passages([content]).catch((error: unknown) => {
    console.error('Saving an answer without its vector', error);
    return [];
  });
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
      `insert into chunks (bot_id, faq_id, url, title, content, embedding, embedding_model) values ($1, $2, '', $3, $4, $5::vector, $6)`,
      [botId, id, faq.question, content, vector ? toVector(vector) : null, vector ? embedder.model : null],
    );
    return id;
  });
}
