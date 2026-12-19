import Stripe from 'stripe';
import { isPlanId, PAID_PLANS, PLANS, PREPAID, type Interval, type PlanId } from '../../shared/plans.ts';
import type { User } from '../auth/session.ts';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { UserError } from '../lib/errors.ts';

export interface Billing {
  readonly mode: 'stripe' | 'test';
  /** Returns the page to send the customer to. */
  checkout(user: User, plan: PlanId, interval: Interval): Promise<string>;
  cancel(user: User): Promise<void>;
  resume(user: User): Promise<void>;
  /** Forbrug: returns the page where the customer pays PREPAID.deposit in. */
  deposit(user: User): Promise<string>;
  /** Forbrug: pays back what is left of the balance and returns how many øre that was. */
  refund(user: User): Promise<number>;
}

const hasSubscription = (user: User) => (PAID_PLANS as readonly string[]).includes(user.plan) && !user.cancel_at_period_end;

function assertCanDeposit(user: User): void {
  if (hasSubscription(user)) throw new UserError('Du har et abonnement. Opsig det, før du skifter til Forbrug.');
}

/**
 * Adds a payment to the balance and moves a free user to Forbrug. One statement, so it is all or
 * nothing, and a payment Stripe reports twice is only counted once.
 */
async function addDeposit(db: Db, userId: string, amountOre: number, paymentIntent: string | null): Promise<void> {
  await db.query(
    `with d as (
       insert into deposits (user_id, amount_ore, stripe_payment_intent) values ($1, $2, $3)
       on conflict (stripe_payment_intent) do nothing returning user_id, amount_ore
     )
     update users set balance_ore = users.balance_ore + d.amount_ore,
                      plan = case when users.plan = 'gratis' then 'forbrug' else users.plan end
     from d where users.id = d.user_id`,
    [userId, amountOre, paymentIntent],
  );
}

/** Empties the balance before any money moves, so the chat can't spend it while it is paid back. */
async function takeBalance(db: Db, userId: string): Promise<number> {
  const [row] = await db.query<{ balance: number }>(
    `with old as (select id, balance_ore from users where id = $1 for update)
     update users set balance_ore = 0, plan = case when users.plan = 'forbrug' then 'gratis' else users.plan end
     from old where users.id = old.id returning old.balance_ore as balance`,
    [userId],
  );
  if (!row?.balance) throw new UserError('Der er ingen penge at betale tilbage.');
  return row.balance;
}

/** Puts back what could not be paid back, so nothing is lost if Stripe fails halfway. */
async function returnBalance(db: Db, userId: string, ore: number): Promise<void> {
  await db.query(
    `update users set balance_ore = balance_ore + $2, plan = case when plan = 'gratis' then 'forbrug' else plan end where id = $1`,
    [userId, ore],
  );
}

/** Newest payments first: card companies are least likely to refuse those. */
const refundable = (db: Db, userId: string) =>
  db.query<{ id: string; left: number; stripe_payment_intent: string | null }>(
    `select id, amount_ore - refunded_ore as left, stripe_payment_intent from deposits
     where user_id = $1 and refunded_ore < amount_ore order by created_at desc`,
    [userId],
  );

const periodEnd = (interval: Interval) => {
  const end = new Date();
  if (interval === 'year') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end;
};

/** Used until Stripe is connected. Runs the whole flow, but no money moves. */
export class TestBilling implements Billing {
  readonly mode = 'test';
  #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  async checkout(_user: User, plan: PlanId, interval: Interval): Promise<string> {
    this.#assertAllowed();
    return `/betaling?plan=${plan}&interval=${interval}`;
  }

  async confirm(user: User, plan: PlanId, interval: Interval): Promise<void> {
    this.#assertAllowed();
    await this.#db.query(
      'update users set plan = $2, billing_interval = $3, period_end = $4, cancel_at_period_end = false where id = $1',
      [user.id, plan, interval, periodEnd(interval)],
    );
  }

  /** In production this would hand out paid plans for free. */
  #assertAllowed(): void {
    if (config.isProduction) throw new UserError('Betaling er ikke åbnet endnu. Brug den gratis udgave så længe.', 503);
  }

  async cancel(user: User): Promise<void> {
    await this.#db.query('update users set cancel_at_period_end = true where id = $1', [user.id]);
  }

  async deposit(user: User): Promise<string> {
    this.#assertAllowed();
    assertCanDeposit(user);
    return '/betaling?indbetaling=1';
  }

  async confirmDeposit(user: User): Promise<void> {
    this.#assertAllowed();
    assertCanDeposit(user);
    await addDeposit(this.#db, user.id, PREPAID.deposit * 100, null);
  }

  async refund(user: User): Promise<number> {
    const total = await takeBalance(this.#db, user.id);
    let left = total;
    for (const deposit of await refundable(this.#db, user.id)) {
      const amount = Math.min(left, deposit.left);
      await this.#db.query('update deposits set refunded_ore = refunded_ore + $2 where id = $1', [deposit.id, amount]);
      left -= amount;
      if (left === 0) break;
    }
    return total - left;
  }

  async resume(user: User): Promise<void> {
    await this.#db.query('update users set cancel_at_period_end = false where id = $1', [user.id]);
  }
}

export class StripeBilling implements Billing {
  readonly mode = 'stripe';
  #db: Db;
  #stripe: Stripe;

  constructor(db: Db, secretKey: string) {
    this.#db = db;
    this.#stripe = new Stripe(secretKey);
  }

  async checkout(user: User, plan: PlanId, interval: Interval): Promise<string> {
    const { name, monthly, yearly } = PLANS[plan];
    const price = {
      currency: 'dkk',
      unit_amount: (interval === 'year' ? yearly : monthly) * 100,
      recurring: { interval },
    };

    // A second checkout would create a second subscription, so change the one they have.
    if (user.stripe_subscription_id) {
      const current = await this.#stripe.subscriptions.retrieve(user.stripe_subscription_id);
      const product = await this.#stripe.products.create({ name: `MartinGPT ${name}` });
      const changed = await this.#stripe.subscriptions.update(current.id, {
        items: [{ id: current.items.data[0]!.id, price_data: { ...price, product: product.id } }],
        metadata: { userId: user.id, plan, interval },
        cancel_at_period_end: false,
        proration_behavior: 'always_invoice',
        payment_behavior: 'error_if_incomplete',
      });
      await this.#sync(changed);
      return '/app/abonnement?betalt=1';
    }
    const session = await this.#stripe.checkout.sessions.create({
      mode: 'subscription',
      ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email }),
      client_reference_id: user.id,
      locale: 'da',
      line_items: [
        {
          quantity: 1,
          price_data: { ...price, product_data: { name: `MartinGPT ${name}` } },
        },
      ],
      subscription_data: { metadata: { userId: user.id, plan, interval } },
      success_url: `${config.publicUrl}/app/abonnement?betalt=1`,
      cancel_url: `${config.publicUrl}/app/abonnement`,
    });
    return session.url!;
  }

  async #setCancel(user: User, cancel: boolean): Promise<void> {
    if (!user.stripe_subscription_id) throw new UserError('Du har ikke et betalt abonnement.');
    await this.#stripe.subscriptions.update(user.stripe_subscription_id, { cancel_at_period_end: cancel });
    await this.#db.query('update users set cancel_at_period_end = $2 where id = $1', [user.id, cancel]);
  }

  cancel = (user: User) => this.#setCancel(user, true);
  resume = (user: User) => this.#setCancel(user, false);

  async deposit(user: User): Promise<string> {
    assertCanDeposit(user);
    const session = await this.#stripe.checkout.sessions.create({
      mode: 'payment',
      ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email }),
      client_reference_id: user.id,
      locale: 'da',
      line_items: [
        {
          quantity: 1,
          price_data: { currency: 'dkk', unit_amount: PREPAID.deposit * 100, product_data: { name: 'MartinGPT Forbrug, indbetaling' } },
        },
      ],
      metadata: { userId: user.id, kind: 'deposit' },
      success_url: `${config.publicUrl}/app/abonnement?indbetalt=1`,
      cancel_url: `${config.publicUrl}/app/abonnement`,
    });
    return session.url!;
  }

  async refund(user: User): Promise<number> {
    const total = await takeBalance(this.#db, user.id);
    let left = total;
    try {
      for (const deposit of await refundable(this.#db, user.id)) {
        if (!deposit.stripe_payment_intent) continue;
        const amount = Math.min(left, deposit.left);
        await this.#stripe.refunds.create({ payment_intent: deposit.stripe_payment_intent, amount }, { idempotencyKey: `refund-${deposit.id}-${deposit.left}-${amount}` });
        await this.#db.query('update deposits set refunded_ore = refunded_ore + $2 where id = $1', [deposit.id, amount]);
        left -= amount;
        if (left === 0) break;
      }
    } catch (error) {
      console.error('Refund failed', error);
    }
    if (left > 0) {
      await returnBalance(this.#db, user.id, left);
      throw new UserError(
        left === total
          ? 'Pengene kunne ikke sendes tilbage til kortet. Skriv til os, så finder vi en løsning.'
          : 'Kun en del af pengene kunne sendes tilbage. Resten står stadig på din saldo. Skriv til os, så finder vi en løsning.',
        503,
      );
    }
    return total;
  }

  /** Stripe is the source of truth: the plan only changes when a signed event says so. */
  async handleWebhook(body: string, signature: string): Promise<void> {
    if (!config.stripeWebhookSecret) throw new UserError('STRIPE_WEBHOOK_SECRET is not set', 503);
    let event: Stripe.Event;
    try {
      event = await this.#stripe.webhooks.constructEventAsync(body, signature, config.stripeWebhookSecret);
    } catch {
      throw new UserError('Invalid signature', 400);
    }
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const { userId, kind } = session.metadata ?? {};
      const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
      if (kind === 'deposit' && userId && intent && session.payment_status === 'paid' && session.amount_total) {
        await addDeposit(this.#db, userId, session.amount_total, intent);
      }
      return;
    }
    if (!event.type.startsWith('customer.subscription.')) return;

    // Events can arrive out of order, so read the current state instead of trusting the payload.
    const { id } = event.data.object as Stripe.Subscription;
    await this.#sync(await this.#stripe.subscriptions.retrieve(id));
  }

  async #sync(subscription: Stripe.Subscription): Promise<void> {
    const { userId, plan } = subscription.metadata;
    if (!userId || !isPlanId(plan)) return;
    const customer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
    const active = ['active', 'trialing', 'past_due'].includes(subscription.status);
    const item = subscription.items.data[0];
    if (active) {
      await this.#db.query(
        `update users set plan = $2, billing_interval = $3, period_end = $4, cancel_at_period_end = $5,
                stripe_customer_id = $6, stripe_subscription_id = $7 where id = $1`,
        [
          userId, plan, item?.price.recurring?.interval ?? 'month',
          item ? new Date(item.current_period_end * 1000) : null,
          subscription.cancel_at_period_end, customer, subscription.id,
        ],
      );
    } else {
      await this.#db.query(
        `update users set plan = case when balance_ore > 0 then 'forbrug' else 'gratis' end, billing_interval = null, period_end = null, cancel_at_period_end = false,
                stripe_subscription_id = null where id = $1 and (stripe_subscription_id = $2 or stripe_subscription_id is null)`,
        [userId, subscription.id],
      );
    }
  }
}

export const createBilling = (db: Db) =>
  config.stripeSecretKey ? new StripeBilling(db, config.stripeSecretKey) : new TestBilling(db);
