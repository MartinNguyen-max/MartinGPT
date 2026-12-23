import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPglite, type Db } from '../server/db/client.ts';
import { CloudflareError } from '../server/lib/cloudflare.ts';
import { AiBudget, BudgetError } from '../server/rag/budget.ts';
import type { Embedder } from '../server/rag/embed.ts';
import type { Llm } from '../server/rag/llm/types.ts';

let db: Db;
let made = 0;
beforeAll(async () => {
  db = await openPglite();
});
beforeEach(async () => {
  made = 0;
  await db.query('delete from ai_days');
});

/** Costs at most 1000 millionths: 100 tokens out at 10 dollars a million. */
const model = (name: Llm['name'], run: Llm['stream'] = async function* () { yield 'Hej'; }): Llm => ({
  name, price: { input: 0, output: 10 }, maxTokens: 100,
  stream: (request) => {
    made++;
    return run(request);
  },
});
const embedder: Embedder = {
  engine: 'cloudflare', price: { input: 10, output: 0 }, model: 'm', near: 0, sure: 0,
  passages: async (texts) => { made++; return texts.map(() => [1]); },
  query: async () => { made++; return [1]; },
};
const ask = async (llm: Llm) => {
  let text = '';
  for await (const piece of llm.stream({ system: '', history: [], prompt: '' })) text += piece;
  return text;
};
const spent = async () => (await db.query<{ calls: number; cost: number }>('select calls, cost_micros::int as cost from ai_days'))[0];

describe('the daily AI limit', () => {
  it('stops before the call, across engines and instances', async () => {
    const limits = { calls: 3, usd: 1 };
    const [here, there] = [new AiBudget(db, limits), new AiBudget(db, limits)];
    await ask(here.llm(model('claude')));
    await ask(there.llm(model('local')));
    await here.embedder(embedder).query('hej');
    expect(await there.isOpen('claude')).toBe(false);
    await expect(ask(there.llm(model('cloudflare')))).rejects.toBeInstanceOf(BudgetError);
    await expect(here.embedder(embedder).passages(['hej'])).rejects.toBeInstanceOf(BudgetError);
    expect(made).toBe(3);
  });
  it('sets the highest price aside first, so calls at the same moment can not pass the limit', async () => {
    const llm = new AiBudget(db, { calls: 100, usd: 0.0035 }).llm(model('claude'));
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => ask(llm)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(made).toBe(3);
    expect(await spent()).toEqual({ calls: 3, cost: 3000 });
  });
  it('corrects to the real price, and keeps the guess for an answer that was cut short', async () => {
    const budget = new AiBudget(db, { calls: 100, usd: 1 });
    const telling = model('claude', async function* ({ onUsage }) {
      yield 'Hej';
      yield ' igen';
      onUsage?.({ input: 50, output: 7 });
    });
    await ask(budget.llm(telling));
    expect(await spent()).toEqual({ calls: 1, cost: 70 });
    for await (const _ of budget.llm(telling).stream({ system: '', history: [], prompt: '' })) break;
    expect(await spent()).toEqual({ calls: 2, cost: 1070 });
  });
  it('remembers for the rest of the day that Cloudflare’s allowance is gone, but lets Claude answer', async () => {
    const budget = new AiBudget(db, { calls: 100, usd: 1 });
    const empty = budget.llm(model('cloudflare', async function* () {
      yield* [] as string[];
      throw new CloudflareError(429, '{"errors":[{"code":3036}]}');
    }));
    await expect(ask(empty)).rejects.toBeInstanceOf(CloudflareError);
    expect(await spent()).toEqual({ calls: 1, cost: 0 });
    await expect(ask(empty)).rejects.toBeInstanceOf(BudgetError);
    expect(made).toBe(1);
    expect(await budget.isOpen('cloudflare')).toBe(false);
    expect(await ask(budget.llm(model('claude')))).toBe('Hej');
  });
  it('is off at zero, starts over the next day, and makes no call without the database', async () => {
    await expect(ask(new AiBudget(db, { calls: 0, usd: 1 }).llm(model('claude')))).rejects.toBeInstanceOf(BudgetError);
    expect(await new AiBudget(db, { calls: 0, usd: 1 }).isOpen('claude')).toBe(false);
    await db.query("insert into ai_days (day, calls) values ((now() at time zone 'utc')::date - 1, 5)");
    expect(await ask(new AiBudget(db, { calls: 5, usd: 1 }).llm(model('claude')))).toBe('Hej');
    made = 0;
    const broken = { ...db, query: vi.fn().mockRejectedValue(new Error('no database')) } as unknown as Db;
    await expect(ask(new AiBudget(broken, { calls: 5, usd: 1 }).llm(model('claude')))).rejects.toThrow('no database');
    expect(made).toBe(0);
  });
});
