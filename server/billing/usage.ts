import { advice, isRunningLow, pace, PLANS, upgrade, WARN_AT, type Month, type WhenEmpty } from '../../shared/plans.ts';
import type { User } from '../auth/session.ts';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import type { Mailer } from '../lib/mail.ts';
import { toMonth } from './billing.ts';

const number = new Intl.NumberFormat('da-DK');
const day = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'long', timeZone: 'Europe/Copenhagen' });

interface Notice {
  key: string;
  subject: string;
  text: string;
}

const footer = `\n\nVælg her:\n${config.publicUrl}/app/abonnement\n\nVi køber aldrig noget for dig. Vil du ikke have disse mails, kan du slå dem fra samme sted.\n\nHilsen MartinGPT`;

/** Both ways to get more answers with this customer's own numbers, the best one first. */
function offer(month: Month, now: Date): string {
  const options = advice(month, now);
  if (!options || month.tier === 'gratis') return '';
  const { topUp, plan, best } = options;
  const lines = [`Køb ${number.format(topUp.answers)} svar til resten af måneden for ${topUp.price} kr. Beregnet ud fra dit forbrug indtil nu.`];
  if (plan) {
    const extra = upgrade(month.tier, plan.id);
    lines.push(`Skift til ${plan.name}, og få ${number.format(extra.answers)} ekstra svar med det samme for ${extra.price} kr. Derefter koster den ${plan.price} kr. om måneden. Du kan gå ned igen når som helst.`);
    if (best === 'upgrade') lines.reverse();
    lines[0] += ' (Bedst for dig lige nu)';
  }
  return lines.map((line) => `- ${line}`).join('\n');
}

/** The one warning that is due now, if any. The key makes sure each is sent once. */
export function dueNotice(month: Month, whenEmpty: WhenEmpty, now = new Date()): Notice | null {
  if (!isRunningLow(month) || month.tier === 'gratis' || !month.periodEnd) return null;
  const id = `${month.periodStart}:${month.answersFilled}`;
  const renews = `Den ${day.format(new Date(month.periodEnd))} får du ${number.format(PLANS[month.tier].answers)} nye svar.`;
  if (month.answersLeft === 0) {
    const chat = whenEmpty === 'skjul'
      ? 'Chatten er skjult på din side.'
      : 'Chatten på din side svarer nu med den gratis AI, som svarer enklere end Claude.';
    return {
      key: `tom:${id}`,
      subject: 'Dine AI-svar er brugt',
      text: `Hej\n\nAlle månedens AI-svar er brugt. ${chat} ${renews}\n\nVil du ikke vente, kan du:\n${offer(month, now)}${footer}`,
    };
  }
  const { missing } = pace(month, now);
  // On track to last the month out: a warning would only be noise.
  if (!missing) return null;
  return {
    key: `${Math.round(WARN_AT * 100)}:${id}`,
    subject: `Du har brugt ${Math.round(WARN_AT * 100)} % af månedens AI-svar`,
    text: `Hej\n\nDu har ${number.format(month.answersLeft)} AI-svar tilbage. ${renews} Med dit forbrug mangler du ca. ${number.format(missing)} svar inden da.\n\nDu kan:\n${offer(month, now)}\n\nGør du ingenting, ${whenEmpty === 'skjul' ? 'skjuler vi chatten' : 'svarer den gratis AI'}, når svarene er brugt.${footer}`,
  };
}

/** Called after each AI answer that used one of the plan's answers. */
export async function afterAnswer({ db, mailer }: { db: Db; mailer: Mailer }, userId: string): Promise<void> {
  const [owner] = await db.query<User>(
    `select id, email, plan, usage_mails, answers_left, answers_filled, answers_empty_at, when_empty, period_start, period_end
     from users where id = $1`,
    [userId],
  );
  if (!owner) return;
  // The chat may now be hidden, or answer with another model.
  if (owner.answers_left === 0) refreshWidgets(userId);
  const notice = dueNotice(toMonth(owner), owner.when_empty);
  if (!notice) return;
  // The key is stored first, so two answers at the same moment can't both send the mail.
  const [fresh] = await db.query('insert into usage_notices (user_id, key) values ($1, $2) on conflict do nothing returning key', [owner.id, notice.key]);
  if (fresh && owner.usage_mails) await mailer.send({ to: owner.email, subject: notice.subject, text: notice.text });
}
