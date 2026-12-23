import Stripe from 'stripe';
import { isPlanId, isUpgrade, PLANS, topUp, upgrade, type Month, type PlanId, type TopUp } from '../../shared/plans.ts';
import type { User } from '../auth/session.ts';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import { UserError } from '../lib/errors.ts';

/** Where the customer lands after paying: the plan page or the setup guide. */
export type ReturnTo = '/app/abonnement' | '/app/kom-i-gang';

export interface Billing {
  readonly mode: 'stripe' | 'test';
  /**
   * Starts a plan or changes it, and returns the page to go to. Up takes effect at once and costs the
   * difference. Down takes effect next month and costs nothing now.
   */
  choosePlan(user: User, plan: PlanId, returnTo: ReturnTo): Promise<string>;
  /** Returns the page where the customer pays for answers for the rest of the month. */
  topUp(user: User): Promise<string>;
  /** Stops the plan at the end of the month, or goes on after all. */
  setCancelled(user: User, cancelled: boolean): Promise<void>;
  /** Stops the plan now, before the account is deleted. */
  end(user: User): Promise<void>;
}

type MonthRow = Pick<User, 'plan' | 'answers_left' | 'answers_filled' | 'answers_empty_at' | 'period_start' | 'period_end'>;
const iso = (time: Date | string | null) => time && new Date(time).toISOString();

export const toMonth = (row: MonthRow): Month => ({
  tier: row.plan,
  answersLeft: row.answers_left,
  answersFilled: row.answers_filled,
  periodStart: iso(row.period_start),
  periodEnd: iso(row.period_end),
  emptyAt: iso(row.answers_empty_at),
});

/** The same day next month, or the last day when next month is shorter. */
export function addMonth(from: Date): Date {
  const to = new Date(from);
  to.setUTCMonth(to.getUTCMonth() + 1);
  if (to.getUTCDate() !== from.getUTCDate()) to.setUTCDate(0);
  return to;
}

interface Period {
  plan: PlanId;
  start: Date;
  end: Date;
  cancelled?: boolean;
  customer?: string;
  subscription?: string;
}

/**
 * Stores where the subscription stands. Only a month that is newer than the known one gives answers,
 * so it can run any number of times. Unused answers are not carried on.
 */
async function applyPeriod(db: Db, userId: string, p: Period): Promise<void> {
  await db.query(
    `with old as (
       select id, period_start is null or period_start < $3::timestamptz as fresh from users
       where id = $1 and (stripe_subscription_id is null or stripe_subscription_id is not distinct from $7::text) for update
     )
     update users set
       plan = case when old.fresh then $2 else users.plan end,
       answers_left = case when old.fresh then $8::int else users.answers_left end,
       answers_filled = case when old.fresh then $8::int else users.answers_filled end,
       answers_empty_at = case when old.fresh then null else users.answers_empty_at end,
       next_plan = case when old.fresh then null else users.next_plan end,
       period_start = greatest(users.period_start, $3::timestamptz), period_end = greatest(users.period_end, $4::timestamptz),
       cancel_at_period_end = $5, stripe_customer_id = coalesce($6, users.stripe_customer_id), stripe_subscription_id = $7
     from old where users.id = old.id`,
    [userId, p.plan, p.start, p.end, p.cancelled ?? false, p.customer ?? null, p.subscription ?? null, PLANS[p.plan].answers],
  );
  refreshWidgets(userId);
}

/** Back to the free version. With a subscription, only if it is the one the customer has now. */
async function endPlan(db: Db, userId: string, subscription: string | null = null): Promise<void> {
  await db.query(
    `update users set plan = 'gratis', answers_left = 0, answers_filled = 0, answers_empty_at = null, period_start = null, period_end = null,
            cancel_at_period_end = false, next_plan = null, stripe_subscription_id = null
     where id = $1 and stripe_subscription_id is not distinct from $2::text`,
    [userId, subscription],
  );
  refreshWidgets(userId);
}

/** Adds what was bought in the middle of a month. One statement, so a payment reported twice only counts once. */
async function addPurchase(db: Db, userId: string, bought: TopUp & { plan?: PlanId }, paymentIntent: string | null): Promise<void> {
  await db.query(
    `with p as (
       insert into purchases (user_id, kind, plan, answers, amount_ore, stripe_payment_intent) values ($1, $2, $3, $4, $5, $6)
       on conflict (stripe_payment_intent) do nothing returning user_id, plan, answers
     )
     update users set answers_left = users.answers_left + p.answers, answers_filled = users.answers_filled + p.answers,
                      answers_empty_at = null, plan = coalesce(p.plan, users.plan),
                      next_plan = case when p.plan is null then users.next_plan end
     from p where users.id = p.user_id`,
    [userId, bought.plan ? 'upgrade' : 'topup', bought.plan ?? null, bought.answers, bought.price * 100, paymentIntent],
  );
  refreshWidgets(userId);
}

function topUpFor(user: User): TopUp {
  if (user.plan === 'gratis') throw new UserError('Vælg en plan først.');
  const extra = topUp(toMonth(user));
  if (!extra) throw new UserError('Du har stadig rigeligt med svar. Du kan købe flere, når 80 % er brugt.');
  return extra;
}

const formatted = (answers: number) => new Intl.NumberFormat('da-DK').format(answers);

/** Used until Stripe is connected. Runs the whole flow, but no money moves. */
export class TestBilling implements Billing {
  readonly mode = 'test';
  #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  async choosePlan(user: User, plan: PlanId, returnTo: ReturnTo): Promise<string> {
    this.#assertAllowed();
    if (user.plan === 'gratis' || isUpgrade(user.plan, plan)) return `/betaling?plan=${plan}&tilbage=${encodeURIComponent(returnTo)}`;
    await this.#db.query('update users set next_plan = $2 where id = $1', [user.id, plan === user.plan ? null : plan]);
    return `${returnTo}?aendret=1`;
  }

  async topUp(user: User): Promise<string> {
    this.#assertAllowed();
    topUpFor(user);
    return '/betaling?ekstra=1';
  }

  /** The customer pressed "pay" on the test page. */
  async confirm(user: User, plan: PlanId | null): Promise<void> {
    this.#assertAllowed();
    if (!plan) return addPurchase(this.#db, user.id, topUpFor(user), null);
    if (user.plan === 'gratis') {
      const start = new Date();
      return applyPeriod(this.#db, user.id, { plan, start, end: addMonth(start) });
    }
    if (!isUpgrade(user.plan, plan)) throw new UserError('Du har allerede den plan.');
    await addPurchase(this.#db, user.id, { ...upgrade(user.plan, plan), plan }, null);
  }

  async setCancelled(user: User, cancelled: boolean): Promise<void> {
    await this.#db.query('update users set cancel_at_period_end = $2 where id = $1', [user.id, cancelled]);
  }

  async end(): Promise<void> {}

  /** Stripe tells when a new month starts. Without it, the daily maintenance does. */
  async renewDue(now = new Date()): Promise<void> {
    const due = await this.#db.query<{ id: string; plan: PlanId; cancelled: boolean }>(
      `select id, coalesce(next_plan, plan) as plan, cancel_at_period_end as cancelled from users
       where plan <> 'gratis' and period_end <= $1 and stripe_subscription_id is null`,
      [now],
    );
    for (const user of due) {
      if (user.cancelled) await endPlan(this.#db, user.id);
      else await applyPeriod(this.#db, user.id, { plan: user.plan, start: now, end: addMonth(now) });
    }
  }

  /** In production this would hand out answers for free. */
  #assertAllowed(): void {
    if (config.isProduction) throw new UserError('Betaling er ikke åbnet endnu. Brug den gratis udgave så længe.', 503);
  }
}

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : value?.id);

export class StripeBilling implements Billing {
  readonly mode = 'stripe';
  #db: Db;
  #stripe: Stripe;

  constructor(db: Db, secretKey: string) {
    this.#db = db;
    this.#stripe = new Stripe(secretKey);
  }

  async choosePlan(user: User, plan: PlanId, returnTo: ReturnTo): Promise<string> {
    if (user.plan === 'gratis' || !user.stripe_subscription_id) {
      const session = await this.#stripe.checkout.sessions.create({
        ...this.#checkout(user, returnTo),
        mode: 'subscription',
        line_items: [{ quantity: 1, price_data: { ...this.#price(plan), product_data: { name: this.#name(plan) } } }],
        subscription_data: { metadata: { userId: user.id, plan } },
        metadata: { userId: user.id, kind: 'plan' },
      });
      return session.url!;
    }
    if (isUpgrade(user.plan, plan)) {
      const { answers, price } = upgrade(user.plan, plan);
      const name = `Opgradering fra ${PLANS[user.plan].name} til ${PLANS[plan].name}, ${formatted(answers)} ekstra AI-svar i denne måned`;
      return this.#payOnce(user, returnTo, name, price, { kind: 'upgrade', plan, answers: String(answers), subscription: user.stripe_subscription_id });
    }
    await this.#setPlan(user.stripe_subscription_id, plan);
    await this.#db.query('update users set next_plan = $2 where id = $1', [user.id, plan === user.plan ? null : plan]);
    return `${returnTo}?aendret=1`;
  }

  async topUp(user: User): Promise<string> {
    const { answers, price } = topUpFor(user);
    return this.#payOnce(user, '/app/abonnement', `${formatted(answers)} ekstra AI-svar til resten af måneden`, price, { kind: 'topup', answers: String(answers) });
  }

  async setCancelled(user: User, cancelled: boolean): Promise<void> {
    if (!user.stripe_subscription_id) throw new UserError('Du har ikke en betalt plan.');
    await this.#stripe.subscriptions.update(user.stripe_subscription_id, { cancel_at_period_end: cancelled });
    await this.#db.query('update users set cancel_at_period_end = $2 where id = $1', [user.id, cancelled]);
  }

  async end(user: User): Promise<void> {
    if (!user.stripe_subscription_id) return;
    const { status } = await this.#stripe.subscriptions.retrieve(user.stripe_subscription_id);
    if (status !== 'canceled' && status !== 'incomplete_expired') await this.#stripe.subscriptions.cancel(user.stripe_subscription_id);
  }

  #name = (plan: PlanId) => `MartinGPT ${PLANS[plan].name}, ${formatted(PLANS[plan].answers)} AI-svar om måneden`;
  #price = (plan: PlanId) => ({ currency: 'dkk', unit_amount: PLANS[plan].price * 100, recurring: { interval: 'month' as const } });

  #checkout(user: User, returnTo: ReturnTo) {
    return {
      ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email }),
      client_reference_id: user.id,
      locale: 'da' as const,
      // The price depends on the use so far, so an old page must not be paid days later.
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${config.publicUrl}${returnTo}?betalt=1`,
      cancel_url: `${config.publicUrl}${returnTo}`,
    };
  }

  async #payOnce(user: User, returnTo: ReturnTo, name: string, price: number, details: Record<string, string>): Promise<string> {
    const session = await this.#stripe.checkout.sessions.create({
      ...this.#checkout(user, returnTo),
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'dkk', unit_amount: price * 100, product_data: { name } } }],
      metadata: { userId: user.id, ...details },
    });
    return session.url!;
  }

  /** Changes what the next months cost. This month is already paid for, so nothing is charged now. */
  async #setPlan(subscription: string, plan: PlanId): Promise<void> {
    const current = await this.#stripe.subscriptions.retrieve(subscription);
    if (current.metadata.plan === plan) return;
    const product = await this.#stripe.products.create({ name: this.#name(plan) });
    await this.#stripe.subscriptions.update(subscription, {
      items: [{ id: current.items.data[0]!.id, price_data: { ...this.#price(plan), product: product.id } }],
      metadata: { ...current.metadata, plan },
      proration_behavior: 'none',
    });
  }

  /** Stripe is the source of truth: answers are only given when a signed event says so. */
  async handleWebhook(body: string, signature: string): Promise<void> {
    if (!config.stripeWebhookSecret) throw new UserError('STRIPE_WEBHOOK_SECRET is not set', 503);
    let event: Stripe.Event;
    try {
      event = await this.#stripe.webhooks.constructEventAsync(body, signature, config.stripeWebhookSecret);
    } catch {
      throw new UserError('Invalid signature', 400);
    }
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      await this.#paid(event.data.object);
    } else if (event.type.startsWith('customer.subscription.')) {
      await this.#sync((event.data.object as Stripe.Subscription).id);
    }
  }

  async #paid(session: Stripe.Checkout.Session): Promise<void> {
    const { userId, kind, plan, answers, subscription } = session.metadata ?? {};
    if (!userId || session.payment_status !== 'paid') return;
    if (kind === 'plan') {
      const id = idOf(session.subscription);
      if (!id) return;
      // Paid in two tabs: the newest plan stays, and the other one must not charge them every month.
      const [user] = await this.#db.query<{ old: string | null }>('select stripe_subscription_id as old from users where id = $1', [userId]);
      if (user?.old && user.old !== id) {
        await this.#stripe.subscriptions.cancel(user.old);
        await endPlan(this.#db, userId, user.old);
      }
      await this.#sync(id);
      return;
    }
    const intent = idOf(session.payment_intent);
    if (!intent || !session.amount_total || !Number(answers)) return;
    // A repeated event must not undo a change the customer has made since.
    if ((await this.#db.query('select 1 from purchases where stripe_payment_intent = $1', [intent])).length) return;
    const bought = { answers: Number(answers), price: session.amount_total / 100 };
    if (kind === 'topup') return addPurchase(this.#db, userId, bought, intent);
    if (kind === 'upgrade' && isPlanId(plan) && subscription) {
      // A month that has just begun is stored first, so the extra answers are added to it and not lost.
      const live = await this.#sync(subscription);
      if (live) await this.#setPlan(subscription, plan);
      await addPurchase(this.#db, userId, { ...bought, ...(live && { plan }) }, intent);
    }
  }

  /** Events can arrive out of order, so the current state is read instead of trusting them. Returns whether it still runs. */
  async #sync(id: string): Promise<boolean> {
    const subscription = await this.#stripe.subscriptions.retrieve(id);
    const { userId, plan } = subscription.metadata;
    const item = subscription.items.data[0];
    if (!userId || !isPlanId(plan) || !item) return false;
    if (subscription.status === 'active') {
      await applyPeriod(this.#db, userId, {
        plan,
        start: new Date(item.current_period_start * 1000),
        end: new Date(item.current_period_end * 1000),
        cancelled: subscription.cancel_at_period_end,
        customer: idOf(subscription.customer)!,
        subscription: id,
      });
      return true;
    }
    // While Stripe tries a refused card again (past_due), the plan stays but no new month is given.
    const ended = ['canceled', 'unpaid', 'incomplete_expired'].includes(subscription.status);
    if (ended) await endPlan(this.#db, userId, id);
    return !ended;
  }
}

export const createBilling = (db: Db) =>
  config.stripeSecretKey ? new StripeBilling(db, config.stripeSecretKey) : new TestBilling(db);
