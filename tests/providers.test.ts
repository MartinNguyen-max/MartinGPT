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

describe('Stripe packs', () => {
  it('adds a pack once, only from a signed event, and saves the card for automatic top-up', async () => {
    const db = await openPglite();
    const [user] = await db.query<{ id: string }>("insert into users (email, password_hash) values ('a@x.example', 'x') returning id");
    const billing = new StripeBilling(db, 'sk_test_stub');
    const stripe = new Stripe('sk_test_stub');
    const intents = Object.getPrototypeOf(stripe.paymentIntents) as { retrieve: unknown; create: unknown };
    vi.spyOn(intents as any, 'retrieve').mockImplementation((async () => ({ id: 'pi_1', payment_method: 'pm_1' })) as never);
    const payload = JSON.stringify({
      id: 'evt_1', object: 'event', type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 19_900, payment_intent: 'pi_1', customer: 'cus_1', metadata: { userId: user!.id, kind: 'pack', pack: 'mellem' } } },
    });
    const header = await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_stub' });
    const state = async () => (await db.query<Record<string, unknown>>('select plan, answers_left, stripe_customer_id, stripe_payment_method from users'))[0];

    await expect(billing.handleWebhook(payload, 't=1,v1=forkert')).rejects.toThrow('Invalid signature');
    expect(await state()).toMatchObject({ plan: 'gratis', answers_left: 0 });
    await billing.handleWebhook(payload, header);
    await billing.handleWebhook(payload, header);
    expect(await state()).toEqual({ plan: 'pakke', answers_left: 5_000, stripe_customer_id: 'cus_1', stripe_payment_method: 'pm_1' });

    // Automatic top-up charges the saved card, and a refused card changes nothing.
    const create = vi.spyOn(intents as any, 'create').mockImplementation((async () => ({ id: 'pi_2', status: 'succeeded', amount: 4_900 })) as never);
    const payer = { id: user!.id, email: 'a@x.example', stripe_customer_id: 'cus_1', stripe_payment_method: 'pm_1' };
    expect(await billing.refill(payer, 'lille')).toBe(true);
    expect(create.mock.calls[0]![0]).toMatchObject({ amount: 4_900, customer: 'cus_1', payment_method: 'pm_1', off_session: true, confirm: true });
    expect(await state()).toMatchObject({ answers_left: 6_000 });
    create.mockImplementation((async () => { throw new Error('authentication_required'); }) as never);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await billing.refill(payer, 'lille')).toBe(false);
    expect(await billing.refill({ ...payer, stripe_payment_method: null }, 'lille')).toBe(false);
    expect(await state()).toMatchObject({ answers_left: 6_000 });
  });
});
