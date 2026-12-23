import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { User } from '../server/auth/session.ts';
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

describe('Stripe plans', () => {
  it('follows the subscription through a new month, an upgrade, a top-up and the end', async () => {
    const db = await openPglite();
    const [row] = await db.query<{ id: string }>("insert into users (email, password_hash) values ('a@x.example', 'x') returning id");
    const userId = row!.id;
    const user = async () => (await db.query<User>('select * from users'))[0]!;
    const state = async () => { const u = await user(); return [u.plan, u.answers_left, u.answers_filled]; };
    const billing = new StripeBilling(db, 'sk_test_stub');
    const stripe = new Stripe('sk_test_stub');
    const day = 86_400;
    let begin = Math.floor(Date.now() / 1000) - 20 * day;
    const sub = (id: string, plan: string) => ({
      id, status: 'active', cancel_at_period_end: false, customer: 'cus_1', metadata: { userId, plan } as Record<string, string>,
      items: { data: [{ id: 'si_1', current_period_start: begin, current_period_end: begin + 30 * day }] },
    });
    const subs: Record<string, ReturnType<typeof sub>> = { sub_1: sub('sub_1', 'start') };
    const mock = (resource: object, method: string, run: (...args: any[]) => unknown) =>
      vi.spyOn(Object.getPrototypeOf(resource), method).mockImplementation((async (...args: unknown[]) => run(...args)) as never);
    mock(stripe.subscriptions, 'retrieve', (id: string) => structuredClone(subs[id]));
    const update = mock(stripe.subscriptions, 'update', (id: string, change: { metadata?: Record<string, string> }) => Object.assign(subs[id]!, change.metadata && { metadata: change.metadata }));
    const cancel = mock(stripe.subscriptions, 'cancel', (id: string) => { subs[id]!.status = 'canceled'; });
    mock(stripe.products, 'create', () => ({ id: 'prod_1' }));
    const checkout = mock(stripe.checkout.sessions, 'create', () => ({ url: 'https://checkout.stripe.example/x' }));
    const send = async (type: string, object: object, signature?: string) => {
      const payload = JSON.stringify({ id: 'evt', object: 'event', type, data: { object } });
      await billing.handleWebhook(payload, signature ?? await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_stub' }));
    };
    const paid = (metadata: Record<string, string>, more: object) => send('checkout.session.completed', { id: 'cs', payment_status: 'paid', metadata: { userId, ...metadata }, ...more });

    // The first payment. Only a signed event counts, and it may come twice.
    await billing.choosePlan(await user(), 'start', '/app/kom-i-gang');
    expect(checkout.mock.calls[0]![0]).toMatchObject({ mode: 'subscription', line_items: [{ price_data: { unit_amount: 3_900, recurring: { interval: 'month' } } }], subscription_data: { metadata: { plan: 'start' } } });
    await expect(send('customer.subscription.created', { id: 'sub_1' }, 't=1,v1=forkert')).rejects.toThrow('Invalid signature');
    expect(await state()).toEqual(['gratis', 0, 0]);
    subs.sub_1!.status = 'incomplete';
    await send('customer.subscription.created', { id: 'sub_1' });
    expect(await state()).toEqual(['gratis', 0, 0]);
    subs.sub_1!.status = 'active';
    await paid({ kind: 'plan' }, { subscription: 'sub_1' });
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect(await state()).toEqual(['start', 1_000, 1_000]);

    // Running out after 20 of 30 days: 500 for 20 kr., counted once. The same event again doesn't refill.
    await expect(billing.topUp(await user())).rejects.toThrow(/rigeligt/);
    await db.query('update users set answers_left = 0, answers_empty_at = now()');
    await billing.topUp(await user());
    expect(checkout.mock.lastCall![0]).toMatchObject({ mode: 'payment', customer: 'cus_1', line_items: [{ price_data: { unit_amount: 2_000 } }], metadata: { kind: 'topup', answers: '500' } });
    for (let i = 0; i < 2; i++) await paid({ kind: 'topup', answers: '500' }, { payment_intent: 'pi_1', amount_total: 2_000 });
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect(await state()).toEqual(['start', 500, 1_500]);

    // Up at once for the difference. Next month costs more, and nothing else is charged now.
    await billing.choosePlan(await user(), 'plus', '/app/abonnement');
    const { metadata } = checkout.mock.lastCall![0] as { metadata: Record<string, string> };
    expect(checkout.mock.lastCall![0]).toMatchObject({ mode: 'payment', line_items: [{ price_data: { unit_amount: 4_000 } }] });
    await paid(metadata, { payment_intent: 'pi_2', amount_total: 4_000 });
    expect(await state()).toEqual(['plus', 2_500, 3_500]);
    expect(update.mock.lastCall![1]).toMatchObject({ proration_behavior: 'none', metadata: { plan: 'plus' }, items: [{ id: 'si_1', price_data: { unit_amount: 7_900 } }] });

    // Down next month. A late repeat of the upgrade must not undo it.
    await billing.choosePlan(await user(), 'start', '/app/abonnement');
    await paid(metadata, { payment_intent: 'pi_2', amount_total: 4_000 });
    expect([subs.sub_1!.metadata.plan, (await user()).next_plan, ...(await state())]).toEqual(['start', 'start', 'plus', 2_500, 3_500]);

    // The new month comes only when it is paid for, and nothing is carried on.
    begin += 30 * day;
    subs.sub_1 = { ...sub('sub_1', 'start'), status: 'past_due' };
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect(await state()).toEqual(['plus', 2_500, 3_500]);
    subs.sub_1.status = 'active';
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect([...(await state()), (await user()).next_plan]).toEqual(['start', 1_000, 1_000, null]);

    // Paid in a second tab: the first subscription is stopped, and its last event changes nothing.
    subs.sub_2 = sub('sub_2', 'max');
    await paid({ kind: 'plan' }, { subscription: 'sub_2' });
    expect(cancel).toHaveBeenCalledWith('sub_1');
    await send('customer.subscription.deleted', { id: 'sub_1' });
    expect(await state()).toEqual(['max', 20_000, 20_000]);

    await billing.end(await user());
    await send('customer.subscription.deleted', { id: 'sub_2' });
    expect(await state()).toEqual(['gratis', 0, 0]);
    vi.restoreAllMocks();
  });
});
