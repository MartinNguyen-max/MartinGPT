import Stripe from 'stripe';
import { PACKS, type PackId } from '../../shared/plans.ts';
import type { User } from '../auth/session.ts';
import { config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { refreshWidgets } from '../lib/edge-cache.ts';
import { UserError } from '../lib/errors.ts';

/** Where the customer lands after paying: the pack page or the setup guide. */
export type ReturnTo = '/app/pakker' | '/app/kom-i-gang';

/** Who is charged for an automatic top-up. */
export type Payer = Pick<User, 'id' | 'email' | 'stripe_customer_id' | 'stripe_payment_method'>;

export interface Billing {
  readonly mode: 'stripe' | 'test';
  /** Returns the page where the customer pays for a pack. */
  buy(user: User, pack: PackId, returnTo: ReturnTo): Promise<string>;
  /** Automatic top-up with the saved card. Returns whether the pack was added. */
  refill(payer: Payer, pack: PackId): Promise<boolean>;
}

/**
 * Adds a pack's answers and marks the account as paying. One statement, so it is all or nothing,
 * and a payment Stripe reports twice is only counted once.
 */
export async function addPack(db: Db, userId: string, pack: PackId, amountOre: number, paymentIntent: string | null, automatic = false): Promise<void> {
  await db.query(
    `with p as (
       insert into packs (user_id, pack, answers, amount_ore, stripe_payment_intent, automatic) values ($1, $2, $3, $4, $5, $6)
       on conflict (stripe_payment_intent) do nothing returning user_id, answers
     )
     update users set answers_left = users.answers_left + p.answers, answers_filled = users.answers_left + p.answers,
                      plan = 'pakke', refill_started_at = null
     from p where users.id = p.user_id`,
    [userId, pack, PACKS[pack].answers, amountOre, paymentIntent, automatic],
  );
  refreshWidgets(userId);
}

const productName = (pack: PackId) => `MartinGPT ${PACKS[pack].name}, ${new Intl.NumberFormat('da-DK').format(PACKS[pack].answers)} AI-svar`;

/** Used until Stripe is connected. Runs the whole flow, but no money moves. */
export class TestBilling implements Billing {
  readonly mode = 'test';
  #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  async buy(_user: User, pack: PackId, returnTo: ReturnTo): Promise<string> {
    this.#assertAllowed();
    return `/betaling?pakke=${pack}&tilbage=${encodeURIComponent(returnTo)}`;
  }

  async confirm(user: User, pack: PackId): Promise<void> {
    this.#assertAllowed();
    await addPack(this.#db, user.id, pack, PACKS[pack].price * 100, null);
  }

  async refill(payer: Payer, pack: PackId): Promise<boolean> {
    if (config.isProduction) return false;
    await addPack(this.#db, payer.id, pack, PACKS[pack].price * 100, null, true);
    return true;
  }

  /** In production this would hand out answers for free. */
  #assertAllowed(): void {
    if (config.isProduction) throw new UserError('Betaling er ikke åbnet endnu. Brug den gratis udgave så længe.', 503);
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

  async buy(user: User, pack: PackId, returnTo: ReturnTo): Promise<string> {
    const metadata = { userId: user.id, kind: 'pack', pack };
    const session = await this.#stripe.checkout.sessions.create({
      mode: 'payment',
      ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email, customer_creation: 'always' }),
      client_reference_id: user.id,
      locale: 'da',
      line_items: [{ quantity: 1, price_data: { currency: 'dkk', unit_amount: PACKS[pack].price * 100, product_data: { name: productName(pack) } } }],
      // The card is saved, so automatic top-up can use it later.
      payment_intent_data: { setup_future_usage: 'off_session', metadata },
      metadata,
      success_url: `${config.publicUrl}${returnTo}?betalt=1`,
      cancel_url: `${config.publicUrl}${returnTo}`,
    });
    return session.url!;
  }

  async refill(payer: Payer, pack: PackId): Promise<boolean> {
    if (!payer.stripe_customer_id || !payer.stripe_payment_method) return false;
    // The same key for the same top-up, so a retry can never charge twice.
    const [count] = await this.#db.query<{ n: number }>('select count(*)::int as n from packs where user_id = $1', [payer.id]);
    try {
      const intent = await this.#stripe.paymentIntents.create(
        {
          amount: PACKS[pack].price * 100,
          currency: 'dkk',
          customer: payer.stripe_customer_id,
          payment_method: payer.stripe_payment_method,
          off_session: true,
          confirm: true,
          description: `${productName(pack)}, automatisk optankning`,
          metadata: { userId: payer.id, kind: 'refill', pack },
        },
        { idempotencyKey: `refill-${payer.id}-${count!.n}` },
      );
      if (intent.status !== 'succeeded') return false;
      await addPack(this.#db, payer.id, pack, intent.amount, intent.id, true);
      return true;
    } catch (error) {
      // Usually the bank wants the customer to confirm, or the card is expired.
      console.warn('Automatic top-up failed', (error as Error).message);
      return false;
    }
  }

  /** Stripe is the source of truth: answers are only added when a signed event says so. */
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
      const { userId, kind, pack } = session.metadata ?? {};
      const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
      if (kind !== 'pack' || !userId || !intent || !(pack && pack in PACKS) || session.payment_status !== 'paid' || !session.amount_total) return;
      await addPack(this.#db, userId, pack as PackId, session.amount_total, intent);
      const customer = typeof session.customer === 'string' ? session.customer : session.customer?.id;
      const paid = await this.#stripe.paymentIntents.retrieve(intent);
      const method = typeof paid.payment_method === 'string' ? paid.payment_method : paid.payment_method?.id;
      await this.#db.query(
        'update users set stripe_customer_id = coalesce($2, stripe_customer_id), stripe_payment_method = coalesce($3, stripe_payment_method) where id = $1',
        [userId, customer ?? null, method ?? null],
      );
      return;
    }
    // An automatic top-up that the bank confirmed later.
    if (event.type === 'payment_intent.succeeded') {
      const intent = event.data.object as Stripe.PaymentIntent;
      const { userId, kind, pack } = intent.metadata ?? {};
      if (kind === 'refill' && userId && pack && pack in PACKS) await addPack(this.#db, userId, pack as PackId, intent.amount, intent.id, true);
    }
  }
}

export const createBilling = (db: Db) =>
  config.stripeSecretKey ? new StripeBilling(db, config.stripeSecretKey) : new TestBilling(db);
