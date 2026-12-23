import { Hono } from 'hono';
import { z } from 'zod';
import { PLANS } from '../../shared/plans.ts';
import { requireUser, type AuthEnv } from '../auth/session.ts';
import { StripeBilling, TestBilling } from '../billing/billing.ts';
import { UserError } from '../lib/errors.ts';
import { readBody } from '../lib/request.ts';
import type { Services } from '../services.ts';

const planField = z.enum(Object.keys(PLANS) as [keyof typeof PLANS], { error: 'Vælg en plan.' });
const planBody = z.object({
  plan: planField,
  returnTo: z.enum(['/app/abonnement', '/app/kom-i-gang']).default('/app/abonnement'),
});

export function billingRoutes({ db, billing }: Services) {
  const app = new Hono<AuthEnv>();

  app.post('/webhook', async (c) => {
    if (!(billing instanceof StripeBilling)) throw new UserError('Stripe is not configured', 404);
    await billing.handleWebhook(await c.req.text(), c.req.header('stripe-signature') ?? '');
    return c.json({ received: true });
  });

  app.use('*', requireUser(db));

  app.post('/plan', async (c) => {
    const { plan, returnTo } = await readBody(c, planBody);
    return c.json({ url: await billing.choosePlan(c.var.user, plan, returnTo) });
  });

  app.post('/topup', async (c) => c.json({ url: await billing.topUp(c.var.user) }));

  for (const [action, cancelled] of [['cancel', true], ['resume', false]] as const) {
    app.post(`/${action}`, async (c) => {
      if (c.var.user.plan === 'gratis') throw new UserError('Du har ikke en betalt plan.');
      await billing.setCancelled(c.var.user, cancelled);
      return c.json({ ok: true });
    });
  }

  app.post('/confirm-test', async (c) => {
    if (!(billing instanceof TestBilling)) throw new UserError('Testbetaling er slået fra.', 404);
    // Without a plan it is a top-up.
    const { plan } = await readBody(c, z.object({ plan: planField.optional() }));
    await billing.confirm(c.var.user, plan ?? null);
    return c.json({ ok: true });
  });

  return app;
}
