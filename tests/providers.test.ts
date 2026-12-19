import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ClaudeLlm } from '../server/rag/llm/claude.ts';

vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_stub');
vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_stub');
const { StripeBilling } = await import('../server/billing/billing.ts');
const { openPglite } = await import('../server/db/client.ts');

describe('Claude', () => {
  let server: Server;
  let request: Record<string, any>;
  let baseURL: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (part) => (body += part)).on('end', () => {
        request = JSON.parse(body);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (event: { type: string; [key: string]: unknown }) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        send({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        for (const text of ['Et klip ', 'koster 320 kr.']) send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
        send({ type: 'content_block_stop', index: 0 });
        send({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
        send({ type: 'message_stop' });
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it('streams text and sends a cacheable system prompt', async () => {
    const llm = new ClaudeLlm('key', 'claude-haiku-5-5', { baseURL });
    let text = '';
    for await (const piece of llm.stream({ system: 'S', history: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], prompt: 'P' })) text += piece;
    expect(text).toBe('Et klip koster 320 kr.');
    expect(request).toMatchObject({ model: 'claude-haiku-5-5', thinking: { type: 'disabled' }, system: [{ text: 'S', cache_control: { type: 'ephemeral' } }] });
    expect(request.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(request).not.toHaveProperty('temperature');
  });
});

describe('Stripe webhook', () => {
  it('only changes the plan when the event is signed', async () => {
    const db = await openPglite();
    const [user] = await db.query<{ id: string }>("insert into users (email, password_hash) values ('a@x.example', 'x') returning id");
    const billing = new StripeBilling(db, 'sk_test_stub');
    const subscription = (status: string) => ({
      id: 'sub_1', object: 'subscription', status, customer: 'cus_1', cancel_at_period_end: false, metadata: { userId: user!.id, plan: 'lille', interval: 'month' },
      items: { data: [{ id: 'si_1', current_period_end: 1_800_000_000, price: { recurring: { interval: 'month' } } }] },
    });
    let current = subscription('active');
    const resource = Object.getPrototypeOf(new Stripe('sk_test_stub').subscriptions) as { retrieve: unknown };
    const stripe = new Stripe('sk_test_stub');
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'customer.subscription.updated', data: { object: current } });
    const header = await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_stub' });
    const plan = async () => (await db.query<{ plan: string }>('select plan from users'))[0]!.plan;

    await expect(billing.handleWebhook(payload, 't=1,v1=forkert')).rejects.toThrow('Invalid signature');
    expect(await plan()).toBe('gratis');

    const retrieve = vi.spyOn(resource as any, 'retrieve').mockImplementation((async () => current) as never);
    await billing.handleWebhook(payload, header);
    expect(await plan()).toBe('lille');
    current = subscription('canceled');
    await billing.handleWebhook(payload, header);
    expect(await plan()).toBe('gratis');
    expect(retrieve).toHaveBeenCalledTimes(2);
  });
});

describe('Stripe Forbrug', () => {
  it('counts a deposit once, even when Stripe sends it twice, and pays back from the newest payment', async () => {
    const db = await openPglite();
    const [user] = await db.query<{ id: string }>("insert into users (email, password_hash) values ('b@x.example', 'x') returning id");
    const billing = new StripeBilling(db, 'sk_test_stub');
    const stripe = new Stripe('sk_test_stub');
    const paid = async (intent: string) => {
      const payload = JSON.stringify({
        id: `evt_${intent}`, object: 'event', type: 'checkout.session.completed',
        data: { object: { id: `cs_${intent}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 10_000, payment_intent: intent, metadata: { userId: user!.id, kind: 'deposit' } } },
      });
      await billing.handleWebhook(payload, await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_stub' }));
    };
    const state = async () => (await db.query<{ plan: string; balance_ore: number }>('select plan, balance_ore from users'))[0]!;
    await paid('pi_1');
    await paid('pi_1');
    expect(await state()).toEqual({ plan: 'forbrug', balance_ore: 10_000 });
    await paid('pi_2');
    await db.query('update users set balance_ore = 12_000');

    const resource = Object.getPrototypeOf(new Stripe('sk_test_stub').refunds) as { create: unknown };
    const create = vi.spyOn(resource as any, 'create').mockImplementation((async () => ({})) as never);
    const user0 = { ...(await db.query<any>('select * from users'))[0], balance_ore: 12_000 };
    expect(await billing.refund(user0)).toBe(12_000);
    expect(create.mock.calls.map(([params]) => params)).toEqual([{ payment_intent: 'pi_2', amount: 10_000 }, { payment_intent: 'pi_1', amount: 2_000 }]);
    expect(await state()).toEqual({ plan: 'gratis', balance_ore: 0 });

    // If Stripe refuses, the money stays on the balance.
    await db.query("update users set balance_ore = 500, plan = 'forbrug'");
    create.mockImplementation((async () => { throw new Error('card closed'); }) as never);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(billing.refund(user0)).rejects.toThrow(/kunne ikke sendes tilbage/);
    expect(await state()).toEqual({ plan: 'forbrug', balance_ore: 500 });
  });
});
