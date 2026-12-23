import { createHmac, randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { UserError } from './errors.ts';

/** Keys hold IP addresses and e-mails, so only a keyed hash is stored: the table alone can't be turned back into them. */
const secret = config.databaseUrl ?? randomBytes(32).toString('hex');
const hash = (key: string) => createHmac('sha256', secret).update(key).digest('base64url');

/**
 * At most `max` per window, counted in the database so that every instance shares the count.
 * The window starts at the first request. One statement, so requests at the same moment all count.
 */
export class RateLimiter {
  #db: Db;
  #name: string;
  #max: number;
  #windowMs: number;

  constructor(db: Db, name: string, max: number, windowMs: number) {
    this.#db = db;
    this.#name = name;
    this.#max = max;
    this.#windowMs = windowMs;
  }

  async check(key: string, message = 'Det går lidt for stærkt. Vent et øjeblik, og prøv igen.'): Promise<void> {
    const [row] = await this.#db.query<{ hits: number }>(
      `insert into rate_limits as r (key, hits, resets_at) values ($1, 1, now() + make_interval(secs => $2))
       on conflict (key) do update set
         hits = case when r.resets_at <= now() then 1 else r.hits + 1 end,
         resets_at = case when r.resets_at <= now() then excluded.resets_at else r.resets_at end
       returning hits`,
      [hash(`${this.#name}:${key}`), this.#windowMs / 1000],
    );
    if (row!.hits > this.#max) throw new UserError(message, 429);
  }
}
