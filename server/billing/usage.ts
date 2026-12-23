import { PACK_LIST, PACKS, REFILL_AT, WARN_AT, type PackId, type Tier, type WhenEmpty } from '../../shared/plans.ts';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import type { Mailer } from '../lib/mail.ts';
import type { Billing } from './billing.ts';

const number = new Intl.NumberFormat('da-DK');
const day = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'long', timeZone: 'Europe/Copenhagen' });
const month = (date: Date) => date.toISOString().slice(0, 7);

/**
 * The average AI answers a month, from this month and the one before. Counted from the day the
 * account was made, so a new account isn't shown as using less than it does.
 */
export async function answersPerMonth(db: Db, userId: string, now = new Date()): Promise<number> {
  const startOfPrevious = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const [row] = await db.query<{ total: number; created_at: Date | string; previous: number }>(
    `select coalesce(sum(g.ai_answers), 0)::int as total, u.created_at,
            coalesce(sum(g.ai_answers) filter (where g.month = $3), 0)::int as previous
     from users u left join usage g on g.user_id = u.id and g.month between $3 and $2
     where u.id = $1 group by u.created_at`,
    [userId, month(now), month(startOfPrevious)],
  );
  if (!row?.total) return 0;
  // Without use last month, only this month's days count.
  const from = Math.max(
    row.previous > 0 ? startOfPrevious.getTime() : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    new Date(row.created_at).getTime(),
  );
  const days = Math.max((now.getTime() - from) / 86_400_000, 1);
  return Math.round((row.total / days) * 30);
}

export interface Owner {
  id: string;
  email: string;
  plan: Tier;
  usage_mails: boolean;
  answers_left: number;
  answers_filled: number;
  auto_refill: PackId | null;
  when_empty: WhenEmpty;
  stripe_customer_id: string | null;
  stripe_payment_method: string | null;
  /** The newest pack; each mail is sent once per top-up. */
  last_pack: string | null;
  per_month: number;
}

interface Notice {
  key: string;
  subject: string;
  text: string;
}

const footer = `\n\nSe dine svar og indstillinger her:\n${config.publicUrl}/app/pakker\n\nVil du ikke have disse mails, kan du slå dem fra samme sted.\n\nHilsen MartinGPT`;

/** How long the answers last at this pace, in words: "ca. 12 dage (til 3. marts)". */
export function lasts(answers: number, perMonth: number, now = new Date()): string | null {
  if (perMonth <= 0) return null;
  const days = Math.floor((answers / perMonth) * 30);
  if (days < 1) return 'under en dag';
  const until = new Date(now.getTime() + days * 86_400_000);
  return days > 120 ? `ca. ${Math.round(days / 30)} måneder` : `ca. ${days} dage (til ${day.format(until)})`;
}

/** The packs, with how long each would last for this customer. */
function offer(perMonth: number): string {
  return PACK_LIST.map((pack) => {
    const time = lasts(pack.answers, perMonth);
    return `- ${pack.name}: ${number.format(pack.answers)} svar for ${pack.price} kr.${time ? ` Rækker ${time} med dit forbrug.` : ''}`;
  }).join('\n');
}

/** The one warning that is due now, if any. The key makes sure each is sent once. */
export function dueNotice(owner: Owner, now = new Date()): Notice | null {
  if (owner.plan !== 'pakke' || owner.answers_filled <= 0) return null;
  const pack = owner.last_pack ?? 'none';
  const pace = owner.per_month > 0 ? ` Du bruger ca. ${number.format(owner.per_month)} svar om måneden.` : '';
  if (owner.answers_left === 0) {
    const chat = owner.when_empty === 'skjul'
      ? 'Chatten er skjult på din side, til du køber flere svar.'
      : 'Chatten på din side svarer nu med den gratis AI, som svarer enklere end Claude.';
    return {
      key: `tom:${pack}`,
      subject: 'Dine AI-svar er brugt',
      text: `Hej\n\nAlle dine AI-svar er brugt. ${chat}${pace}\n\nKøb en ny pakke, så svarer AI'en igen med det samme:\n${offer(owner.per_month)}${footer}`,
    };
  }
  if (!owner.auto_refill && owner.answers_left <= Math.round(owner.answers_filled * (1 - WARN_AT))) {
    const time = lasts(owner.answers_left, owner.per_month, now);
    return {
      key: `${Math.round(WARN_AT * 100)}:${pack}`,
      subject: `Du har brugt ${Math.round(WARN_AT * 100)} % af dine AI-svar`,
      text: `Hej\n\nDu har ${number.format(owner.answers_left)} AI-svar tilbage.${pace}${time ? ` Så rækker de ${time}.` : ''}\n\nKøb en ny pakke, når det passer dig. Svarene lægges oven i dem, du har, og udløber ikke:\n${offer(owner.per_month)}\n\nDu kan også slå automatisk optankning til. Så køber vi en ny pakke for dig, når ${Math.round(REFILL_AT * 100)} % er brugt.${footer}`,
    };
  }
  return null;
}

async function loadOwner(db: Db, userId: string): Promise<Owner | null> {
  const [owner] = await db.query<Omit<Owner, 'per_month'>>(
    `select u.id, u.email, u.plan, u.usage_mails, u.answers_left, u.answers_filled, u.auto_refill, u.when_empty,
            u.stripe_customer_id, u.stripe_payment_method,
            (select id::text from packs where user_id = u.id order by created_at desc limit 1) as last_pack
     from users u where u.id = $1`,
    [userId],
  );
  return owner ? { ...owner, per_month: await answersPerMonth(db, userId) } : null;
}

/** Sends a mail once: the key is stored first, so two answers at the same moment can't both send it. */
async function sendOnce(db: Db, mailer: Mailer, owner: Owner, notice: Notice, always = false): Promise<void> {
  const [fresh] = await db.query('insert into usage_notices (user_id, key) values ($1, $2) on conflict do nothing returning key', [owner.id, notice.key]);
  if (fresh && (owner.usage_mails || always)) await mailer.send({ to: owner.email, subject: notice.subject, text: notice.text });
}

/** Automatic top-up, when it is on and REFILL_AT of the answers is used. */
async function refillIfDue(db: Db, mailer: Mailer, billing: Billing, owner: Owner): Promise<boolean> {
  const pack = owner.auto_refill;
  if (!pack || owner.answers_left > Math.round(owner.answers_filled * (1 - REFILL_AT))) return false;
  // One top-up at a time; a failed one is tried again after a while.
  const [claimed] = await db.query(
    `update users set refill_started_at = now() where id = $1
       and (refill_started_at is null or refill_started_at < now() - interval '6 hours') returning id`,
    [owner.id],
  );
  // Already under way, or failed a moment ago: the usual warnings still apply.
  if (!claimed) return false;
  const { name, answers, price } = PACKS[pack];
  if (await billing.refill(owner, pack)) {
    // Receipts are always sent, also with warnings turned off.
    const [newest] = await db.query<{ id: string }>('select id::text from packs where user_id = $1 order by created_at desc limit 1', [owner.id]);
    await sendOnce(db, mailer, owner, {
      key: `fyldt:${newest?.id}`,
      subject: `Vi har fyldt op med ${number.format(answers)} AI-svar`,
      text: `Hej\n\n${number.format(answers)} nye AI-svar (${name}) er lagt oven i dem, du havde, og ${price} kr. er trukket på dit kort.\n\nDu kan slå automatisk optankning fra eller vælge en anden pakke.${footer}`,
    }, true);
    return true;
  }
  await sendOnce(db, mailer, owner, {
    key: `fejl:${owner.last_pack ?? 'none'}`,
    subject: 'Vi kunne ikke fylde dine AI-svar op',
    text: `Hej\n\nVi prøvede at købe ${name} (${number.format(answers)} svar for ${price} kr.) automatisk, men betalingen gik ikke igennem. Banken vil måske have dig til at godkende den, eller kortet er udløbet.\n\nDu har ${number.format(owner.answers_left)} svar tilbage. Køb en pakke selv, så gemmer vi kortet igen.${footer}`,
  }, true);
  return false;
}

/** Called after each AI answer that used a paid answer. */
export async function afterAnswer({ db, mailer, billing }: { db: Db; mailer: Mailer; billing: Billing }, userId: string): Promise<void> {
  const owner = await loadOwner(db, userId);
  if (!owner) return;
  if (await refillIfDue(db, mailer, billing, owner)) return;
  // The chat may now be hidden, or answer with another model.
  if (owner.answers_left === 0) refreshWidgets(userId);
  const notice = dueNotice(owner);
  if (notice) await sendOnce(db, mailer, owner, notice);
}
