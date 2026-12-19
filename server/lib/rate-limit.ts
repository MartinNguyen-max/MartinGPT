import { UserError } from './errors.ts';

/** Sliding window in memory. Enough for one server process; move to the database when there are more. */
export class RateLimiter {
  #hits = new Map<string, number[]>();
  #max: number;
  #windowMs: number;

  constructor(max: number, windowMs: number) {
    this.#max = max;
    this.#windowMs = windowMs;
    setInterval(() => this.#sweep(), windowMs).unref();
  }

  check(key: string, message = 'Det går lidt for stærkt. Vent et øjeblik, og prøv igen.'): void {
    const now = Date.now();
    const recent = (this.#hits.get(key) ?? []).filter((t) => now - t < this.#windowMs);
    if (recent.length >= this.#max) throw new UserError(message, 429);
    recent.push(now);
    this.#hits.set(key, recent);
  }

  #sweep(): void {
    const now = Date.now();
    const active = [...this.#hits].filter(([, hits]) => hits.some((t) => now - t < this.#windowMs));
    this.#hits = new Map(active);
  }
}
