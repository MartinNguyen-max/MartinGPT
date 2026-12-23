import { Hono } from 'hono';
import { z } from 'zod';
import { PACKS } from '../../shared/plans.ts';
import { requireUser, type AuthEnv } from '../auth/session.ts';
import { StripeBilling, TestBilling } from '../billing/billing.ts';
import { UserError } from '../lib/errors.ts';
import { readBody } from '../lib/request.ts';
import type { Services } from '../services.ts';

const packField = z.enum(Object.keys(PACKS) as [keyof typeof PACKS], { error: 'Vælg en pakke.' });
const buyBody = z.object({
  pack: packField,
  returnTo: z.enum(['/app/pakker', '/app/kom-i-gang']).default('/app/pakker'),
});

export function billingRoutes({ db, billing }: Services) {
  const app = new Hono<AuthEnv>();

  app.post('/webhook', async (c) => {
    if (!(billing instanceof StripeBilling)) throw new UserError('Stripe is not configured', 404);
    await billing.handleWebhook(await c.req.text(), c.req.header('stripe-signature') ?? '');
    return c.json({ received: true });
  });

  app.use('*', requireUser(db));

  app.post('/buy', async (c) => {
    const { pack, returnTo } = await readBody(c, buyBody);
    return c.json({ url: await billing.buy(c.var.user, pack, returnTo) });
  });

  app.post('/confirm-test', async (c) => {
    if (!(billing instanceof TestBilling)) throw new UserError('Testbetaling er slået fra.', 404);
    const { pack } = await readBody(c, z.object({ pack: packField }));
    await billing.confirm(c.var.user, pack);
    return c.json({ ok: true });
  });

  return app;
}
