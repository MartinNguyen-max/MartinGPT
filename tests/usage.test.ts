import { describe, expect, it } from 'vitest';
import { answersPerMonth, dueNotice, lasts, type Owner } from '../server/billing/usage.ts';
import { openPglite } from '../server/db/client.ts';

const owner: Owner = {
  id: 'u1', email: 'a@x.example', plan: 'pakke', usage_mails: true, answers_left: 1_000, answers_filled: 1_000, auto_refill: null,
  when_empty: 'knapper', stripe_customer_id: null, stripe_payment_method: null, last_pack: 'p1', per_month: 300,
};
const december = new Date('2026-12-20T12:00:00Z');

describe('usage mails', () => {
  it('warns when 80 % of the last top-up is used, with how long the rest lasts', () => {
    expect(dueNotice({ ...owner, answers_left: 201 }, december)).toBeNull();
    const warn = dueNotice({ ...owner, answers_left: 200 }, december)!;
    expect(warn.key).toBe('80:p1');
    expect(warn.text).toMatch(/200 AI-svar tilbage/);
    expect(warn.text).toMatch(/ca\. 300 svar om måneden/);
    expect(warn.text).toMatch(/ca\. 20 dage \(til 9\. januar\)/);
    expect(warn.text).toMatch(/Stor: 20\.000 svar for 599 kr\. Rækker ca\. 67 måneder/);
  });
  it('says what happens to the chat when the answers are gone', () => {
    expect(dueNotice({ ...owner, answers_left: 0 }, december)).toMatchObject({ key: 'tom:p1', subject: 'Dine AI-svar er brugt' });
    expect(dueNotice({ ...owner, answers_left: 0 }, december)!.text).toMatch(/svarer nu med den gratis AI/);
    expect(dueNotice({ ...owner, answers_left: 0, when_empty: 'skjul' }, december)!.text).toMatch(/Chatten er skjult/);
  });
  it('skips the 80 % warning with automatic top-up, and says nothing on the free version', () => {
    expect(dueNotice({ ...owner, answers_left: 150, auto_refill: 'lille' }, december)).toBeNull();
    expect(dueNotice({ ...owner, plan: 'gratis', answers_left: 0, answers_filled: 0 }, december)).toBeNull();
  });
  it('tells how long answers last', () => {
    expect(lasts(100, 0)).toBeNull();
    expect(lasts(5, 300)).toBe('under en dag');
    expect(lasts(5_000, 300, december)).toBe('ca. 17 måneder');
  });
});

describe('answers a month', () => {
  it('averages this month and last, counted from when the account was made', async () => {
    const db = await openPglite();
    const [user] = await db.query<{ id: string }>("insert into users (email, password_hash, created_at) values ('a@x.example', 'x', '2026-10-01') returning id");
    const id = user!.id;
    expect(await answersPerMonth(db, id, december)).toBe(0);
    await db.query("insert into usage (user_id, month, ai_answers) values ($1, '2026-11', 300), ($1, '2026-12', 190)", [id]);
    // 490 answers over 49.5 days.
    expect(await answersPerMonth(db, id, december)).toBe(297);
    await db.query("update users set created_at = '2026-12-10T12:00:00Z' where id = $1", [id]);
    // A new account: only its own ten days count.
    expect(await answersPerMonth(db, id, december)).toBe(1_470);
  });
});
