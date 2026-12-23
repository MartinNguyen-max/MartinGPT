import { describe, expect, it } from 'vitest';
import { advice, LIMITS, pace, PLAN_LIST, planFor, topUp, type Month } from '../shared/plans.ts';
import { addMonth, TestBilling, toMonth } from '../server/billing/billing.ts';
import { dueNotice } from '../server/billing/usage.ts';
import type { User } from '../server/auth/session.ts';
import { openPglite } from '../server/db/client.ts';

const start = '2026-12-01T00:00:00.000Z';
const at = (day: number) => new Date(Date.parse(start) + day * 86_400_000);
/** A 30-day month on Mini. */
const month: Month = { tier: 'mini', answersLeft: 1_000, answersFilled: 1_000, periodStart: start, periodEnd: at(30).toISOString(), emptyAt: null };
const empty = (day: number, more: Partial<Month> = {}): Month => ({ ...month, answersLeft: 0, emptyAt: at(day).toISOString(), ...more });

describe('plans', () => {
  it('cost less per answer the bigger they are, and always more than they cost us', () => {
    for (const [i, plan] of PLAN_LIST.entries()) {
      // Haiku at about 0.55 øre an answer, and Stripe's 1.5 % + 1.80 kr.
      expect(plan.price - plan.answers * 0.0055 - plan.price * 0.015 - 1.8, plan.id).toBeGreaterThan(25);
      const next = PLAN_LIST[i + 1];
      if (next) {
        expect(next.price / next.answers).toBeLessThan(plan.price / plan.answers);
        expect(LIMITS[next.id].bots).toBeGreaterThanOrEqual(LIMITS[plan.id].bots);
      }
    }
    expect([planFor(180)?.id, planFor(1_001)?.id, planFor(20_001)]).toEqual(['mini', 'lille', null]);
  });
});

describe('running out', () => {
  it('sells what is missing at the pace so far, at the plan’s own price', () => {
    // 1,000 answers in 20 days is 50 a day, and there are 10 days left.
    expect(pace(empty(20), at(20))).toEqual({ perDay: 50, daysLeft: 10, missing: 500 });
    expect(topUp(empty(20), at(20))).toEqual({ answers: 500, price: 20 });
    // Five days later fewer are missing. The pace is still that of the days with answers.
    expect(topUp(empty(20), at(25))).toMatchObject({ answers: 300 });
    // 200 left after 16 days: 50 a day for 14 days is 700.
    expect(topUp({ ...month, answersLeft: 200 }, at(16))).toMatchObject({ answers: 500 });
  });
  it('is only for those running low, never under 10 kr. and never more than a plan', () => {
    expect(topUp({ ...month, answersLeft: 201 }, at(16))).toBeNull();
    expect(topUp({ ...month, tier: 'gratis', answersLeft: 0 }, at(16))).toBeNull();
    expect(topUp(empty(30), at(30))!.price).toBeGreaterThanOrEqual(10);
    expect(topUp(empty(0.2), at(0.2))).toEqual({ answers: 1_000, price: 39 });
  });
  it('recommends what is cheapest for the customer', () => {
    expect(advice(empty(20), at(20))).toMatchObject({ best: 'topUp', plan: { id: 'lille' } });
    // Gone in five days: 5,000 are missing, more than Lille adds, and one top-up is not enough either.
    expect(advice(empty(5), at(5))).toMatchObject({ best: 'upgrade', plan: { id: 'mellem' } });
    const biggest = empty(15, { tier: 'stor', answersFilled: 20_000 });
    expect(advice(biggest, at(15))).toMatchObject({ best: 'topUp', plan: null, topUp: { answers: 20_000, price: 349 } });
  });
});

describe('usage mails', () => {
  it('warns at 80 % with both choices, and only when the answers will not last', () => {
    expect(dueNotice({ ...month, answersLeft: 201 }, 'knapper', at(16))).toBeNull();
    const warn = dueNotice({ ...month, answersLeft: 200 }, 'knapper', at(16))!;
    expect(warn.key).toBe(`80:${start}:1000`);
    expect(warn.text).toMatch(/200 AI-svar tilbage\. Den 31\. december får du 1\.000 nye svar/);
    expect(warn.text).toMatch(/Køb 500 svar til resten af måneden for 20 kr\..*\(Bedst for dig lige nu\)/);
    expect(warn.text).toMatch(/Skift til Lille, og få 2\.000 ekstra svar med det samme for 40 kr\. Derefter koster den 79 kr\./);
    // Two days before the new month 200 is plenty.
    expect(dueNotice({ ...month, answersLeft: 200 }, 'knapper', at(28))).toBeNull();
  });
  it('says what happens to the chat when the answers are gone', () => {
    expect(dueNotice(empty(20), 'knapper', at(20))).toMatchObject({ key: `tom:${start}:1000`, subject: 'Dine AI-svar er brugt' });
    expect(dueNotice(empty(20), 'knapper', at(20))!.text).toMatch(/svarer nu med den gratis AI/);
    expect(dueNotice(empty(20), 'skjul', at(20))!.text).toMatch(/Chatten er skjult/);
    expect(dueNotice({ ...month, tier: 'gratis', answersLeft: 0, answersFilled: 0 }, 'knapper')).toBeNull();
  });
});

describe('a new month', () => {
  it('has the same date, or the last day of a shorter month', () => {
    expect(addMonth(new Date('2026-12-23T10:00:00Z')).toISOString()).toBe('2027-01-23T10:00:00.000Z');
    expect(addMonth(new Date('2027-01-31T10:00:00Z')).toISOString()).toBe('2027-02-28T10:00:00.000Z');
  });
  it('starts over: nothing is carried on, smaller plans take over and cancelled ones stop', async () => {
    const db = await openPglite();
    const billing = new TestBilling(db);
    const [{ id }] = await db.query<{ id: string }>("insert into users (email, password_hash) values ('a@x.example', 'x') returning id") as [{ id: string }];
    const user = async () => (await db.query<User>('select * from users'))[0]!;
    const state = async () => { const m = toMonth(await user()); return [m.tier, m.answersLeft, m.answersFilled]; };
    const pass = () => db.query("update users set period_start = period_start - interval '40 days', period_end = period_end - interval '40 days'");

    await billing.confirm(await user(), 'mellem');
    await db.query('update users set answers_left = 7000 where id = $1', [id]);
    await billing.renewDue();
    expect(await state()).toEqual(['mellem', 7_000, 8_000]);
    await pass();
    await billing.renewDue();
    expect(await state()).toEqual(['mellem', 8_000, 8_000]);

    expect(await billing.choosePlan(await user(), 'mini', '/app/abonnement')).toBe('/app/abonnement?aendret=1');
    expect(await state()).toEqual(['mellem', 8_000, 8_000]);
    await pass();
    await billing.renewDue();
    expect(await state()).toEqual(['mini', 1_000, 1_000]);
    expect((await user()).next_plan).toBeNull();

    await billing.setCancelled(await user(), true);
    await pass();
    await billing.renewDue();
    expect(await state()).toEqual(['gratis', 0, 0]);
  });
});
