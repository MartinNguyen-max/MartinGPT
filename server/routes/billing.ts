import { Hono } from 'hono';
import { z } from 'zod';
import { PAID_PLANS } from '../../shared/plans.ts';
import { requireUser, type AuthEnv } from '../auth/session.ts';
import { StripeBilling, TestBilling } from '../billing/billing.ts';
import { UserError } from '../lib/errors.ts';
import { readBody } from '../lib/request.ts';
import type { Services } from '../services.ts';

const choice = z.object({
  plan: z.enum(PAID_PLANS, { error: 'Vælg et abonnement.' }),
  interval: z.enum(['month', 'year'], { error: 'Vælg månedlig eller årlig betaling.' }),
});

export function billingRoutes({ db, billing }: Services) {
  const app = new Hono<AuthEnv>();

  app.post('/webhook', async (c) => {
    if (!(billing instanceof StripeBilling)) throw new UserError('Stripe is not configured', 404);
    await billing.handleWebhook(await c.req.text(), c.req.header('stripe-signature') ?? '');
    return c.json({ received: true });
  });

  app.use('*', requireUser(db));

  app.post('/checkout', async (c) => {
    const { plan, interval } = await readBody(c, choice);
    return c.json({ url: await billing.checkout(c.var.user, plan, interval) });
  });

  app.post('/confirm-test', async (c) => {
    if (!(billing instanceof TestBilling)) throw new UserError('Testbetaling er slået fra.', 404);
    const { plan, interval } = await readBody(c, choice);
    await billing.confirm(c.var.user, plan, interval);
    return c.json({ ok: true });
  });

  app.post('/deposit', async (c) => c.json({ url: await billing.deposit(c.var.user) }));

  app.post('/confirm-deposit', async (c) => {
    if (!(billing instanceof TestBilling)) throw new UserError('Testbetaling er slået fra.', 404);
    await billing.confirmDeposit(c.var.user);
    return c.json({ ok: true });
  });

  app.post('/refund', async (c) => c.json({ refunded: await billing.refund(c.var.user) }));

  app.post('/cancel', async (c) => {
    if (!(PAID_PLANS as readonly string[]).includes(c.var.user.plan)) throw new UserError('Du har ikke et abonnement.');
    await billing.cancel(c.var.user);
    return c.json({ ok: true });
  });

  app.post('/resume', async (c) => {
    if (!(PAID_PLANS as readonly string[]).includes(c.var.user.plan)) throw new UserError('Du har ikke et abonnement.');
    await billing.resume(c.var.user);
    return c.json({ ok: true });
  });

  return app;
}
