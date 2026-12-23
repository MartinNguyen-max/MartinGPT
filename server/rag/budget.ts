import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { CloudflareError } from '../lib/cloudflare.ts';
import type { Embedder } from './embed.ts';
import type { Llm, LlmRequest, Price } from './llm/types.ts';

/** Today's limit is reached, so the call was never made. */
export class BudgetError extends Error {}

type Engine = Llm['name'];

/** A cautious guess before the call: Danish is about three characters a token. */
const guessTokens = (chars: number) => Math.ceil(chars / 2);
/** Dollars per million tokens is the same number as millionths of a dollar per token. */
const micros = (price: Price, input: number, output: number) => Math.ceil(input * price.input + output * price.output);
/** Days follow UTC, like Cloudflare's free allowance. */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * The limit on AI calls and spending per day, for all users, engines and instances together.
 * The highest possible price is set aside in the database before a call, in one statement, so calls
 * at the same moment can't slip past. Afterwards it is corrected to the real price. If the database
 * can't answer, no call is made. Cloudflare is counted at its list price, also while it is free.
 */
export class AiBudget {
  #db: Db;
  #calls: number;
  #micros: number;

  constructor(db: Db, { calls, usd } = { calls: config.aiDailyCalls, usd: config.aiDailyUsd }) {
    this.#db = db;
    this.#calls = calls;
    this.#micros = Math.floor(usd * 1_000_000);
  }

  /** Whether there is anything left for this engine today. */
  async isOpen(engine: Engine): Promise<boolean> {
    const [row] = await this.#db.query<{ open: boolean }>(
      `select calls < $2::int and cost_micros < $3::bigint and not ($4::boolean and cloudflare_used_up) as open from ai_days where day = $1::date`,
      [today(), this.#calls, this.#micros, engine === 'cloudflare'],
    );
    return row?.open ?? (this.#calls > 0 && this.#micros > 0);
  }

  /** Runs the call if there is room for it. `call` returns what it really cost, or undefined to keep the guess. */
  async *#spend<T>(engine: Engine, worst: number, call: (settle: (cost: number) => void) => AsyncGenerator<T>): AsyncGenerator<T> {
    const day = today();
    const [held] = await this.#db.query(
      `insert into ai_days as d (day, calls, cost_micros) select $1::date, 1, $2::bigint where 1 <= $3::int and $2::bigint <= $4::bigint
       on conflict (day) do update set calls = d.calls + 1, cost_micros = d.cost_micros + excluded.cost_micros
         where d.calls < $3::int and d.cost_micros + excluded.cost_micros <= $4::bigint and not ($5::boolean and d.cloudflare_used_up)
       returning 1 as held`,
      [day, worst, this.#calls, this.#micros, engine === 'cloudflare'],
    );
    if (!held) throw new BudgetError(`The daily AI limit is reached (${engine})`);

    let cost: number | undefined;
    let usedUp = false;
    try {
      yield* call((actual) => (cost = actual));
    } catch (error) {
      if (error instanceof CloudflareError) {
        // Refused before any work was done.
        cost = 0;
        usedUp = error.quotaUsed;
      }
      throw error;
    } finally {
      if (cost !== undefined) {
        await this.#db
          .query('update ai_days set cost_micros = greatest(cost_micros + $2::bigint, 0), cloudflare_used_up = cloudflare_used_up or $3::boolean where day = $1::date', [day, cost - worst, usedUp])
          .catch((error: unknown) => console.error('Could not correct the AI budget', error));
      }
    }
  }

  llm(llm: Llm): Llm {
    const spend = this.#spend.bind(this);
    return {
      name: llm.name,
      price: llm.price,
      maxTokens: llm.maxTokens,
      warmUp: () => llm.warmUp?.() ?? Promise.resolve(),
      stream(request: LlmRequest) {
        const chars = request.system.length + request.prompt.length + request.history.reduce((sum, turn) => sum + turn.content.length, 0);
        const worst = micros(llm.price, guessTokens(chars), llm.maxTokens);
        return spend(llm.name, worst, (settle) =>
          llm.stream({ ...request, onUsage: (usage) => settle(micros(llm.price, usage.input, usage.output)) }),
        );
      },
    };
  }

  embedder(embedder: Embedder): Embedder {
    const guarded = async <T>(texts: string[], call: () => Promise<T>): Promise<T> => {
      const cost = micros(embedder.price, guessTokens(texts.reduce((sum, text) => sum + text.length, 0)), 0);
      const once = this.#spend(embedder.engine, cost, async function* () {
        yield await call();
      });
      // Reads to the end, so that everything after the call is done too.
      let result: T | undefined;
      for await (const value of once) result = value;
      return result as T;
    };
    const { engine, price, model, near, sure } = embedder;
    return {
      engine, price, model, near, sure,
      warmUp: () => embedder.warmUp?.() ?? Promise.resolve(),
      passages: async (texts) => (texts.length ? guarded(texts, () => embedder.passages(texts)) : []),
      query: (text) => guarded([text], () => embedder.query(text)),
    };
  }
}
