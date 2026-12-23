import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.ts';
import { config } from '../server/config.ts';
import type { SafeFetch } from '../server/crawl/safe-fetch.ts';
import { openPglite, type Db } from '../server/db/client.ts';
import type { Llm } from '../server/rag/llm/types.ts';
import { createServices } from '../server/services.ts';
import type { Bot, ChatEvent, ConversationDetail, ConversationSummary, Lead, Me, MenuNode, Stats } from '../shared/types.ts';

const HTML = `<html><head><title>Priser | Salon Test</title><meta property="og:site_name" content="Salon Test"></head><body>
<h1>Priser</h1><p>Herreklip koster 320 kr. Dameklip koster 450 kr. Vi klipper også børn, og prisen er 250 kr.</p>
<h2>Åbningstider</h2><p>Mandag: Lukket<br>Tirsdag-fredag: 9-17<br>Lørdag: 9-14</p>
<p>Vi bor på Eksempelvej 12 i Aarhus, og du kan altid parkere gratis i gården bag salonen, når du skal klippes.</p></body></html>`;
const fetchSite: SafeFetch = async (url) => ({
  url, status: url.endsWith('.example/') ? 200 : 404, contentType: 'text/html; charset=utf-8', headers: {}, body: Buffer.from(url.endsWith('.example/') ? HTML : ''),
});

let reply = '';
let seen = '';
let answeredBy = '';
const fake = (name: 'claude' | 'local'): Llm => ({
  name,
  price: { input: 0, output: 0 },
  maxTokens: 100,
  async *stream({ system, prompt }) {
    seen = `${system}\n${prompt}`;
    answeredBy = name;
    if (reply === 'CRASH') throw new Error('model is down');
    yield* reply.match(/.{1,7}/gs) ?? [];
  },
});
const llm = fake('claude');
const freeLlm = fake('local');

let db: Db;
let services: ReturnType<typeof createServices>;
let app: ReturnType<typeof createApp>;
let quoting: ReturnType<typeof createApp>;

class Visitor {
  cookie = '';
  async call<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
    const response = await app.request(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(this.cookie && { cookie: this.cookie }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const cookie = response.headers.get('set-cookie');
    if (cookie) this.cookie = cookie.split(';')[0]!;
    return { status: response.status, headers: response.headers, data: (await response.json().catch(() => null)) as T & { error?: string } };
  }
}

async function ask(siteKey: string, message: string, { origin = 'https://salon.example', target = app, conversationId = undefined as string | undefined } = {}) {
  const response = await target.request('/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ siteKey, message, conversationId }),
  });
  const body = await response.text();
  if (!response.ok) return { status: response.status, text: '', events: [] as ChatEvent[], error: body };
  const events = body.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)) as ChatEvent);
  return { status: 200, events, text: events.map((e) => (e.type === 'text' ? e.text : '')).join(''), error: events.find((e) => e.type === 'error')?.message };
}
const done = (events: ChatEvent[]) => events.find((e) => e.type === 'done')!;

const anna = new Visitor();
const bo = new Visitor();
let bot: Bot;

beforeAll(async () => {
  db = await openPglite();
  services = createServices(db, llm, fetchSite, freeLlm);
  app = createApp(services);
  quoting = createApp(createServices(db, null, fetchSite));
  expect((await anna.call('/auth/signup', 'POST', { email: 'Anna@x.example', password: 'langtkodeord1' })).status).toBe(201);
  expect((await bo.call('/auth/signup', 'POST', { email: 'bo@x.example', password: 'langtkodeord2' })).status).toBe(201);
  bot = (await anna.call<{ bot: Bot }>('/bots', 'POST', { url: 'salon.example' })).data.bot;
  await vi.waitFor(async () => expect((await anna.call<{ bot: Bot }>(`/bots/${bot.id}`)).data.bot.status).toBe('ready'), { timeout: 60_000, interval: 300 });
  bot = (await anna.call<{ bot: Bot }>(`/bots/${bot.id}`)).data.bot;
  // Visitors only get AI while the owner has bought answers.
  await db.query(`update users set plan = 'mini', answers_left = 1000, answers_filled = 1000, period_start = now() - interval '20 days', period_end = now() + interval '10 days' where email = 'anna@x.example'`);
});

// All apps share the limits in the database, so each test starts with none used.
beforeEach(() => db.query('delete from rate_limits'));

async function menu(node: string, conversationId?: string) {
  const response = await app.request('/api/menu', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://salon.example' },
    body: JSON.stringify({ siteKey: bot.siteKey, node, conversationId }),
  });
  return { status: response.status, ...((await response.json()) as { node: MenuNode; conversationId?: string }) };
}

describe('accounts', () => {
  it('logs in, out and back in', async () => {
    const guest = new Visitor();
    expect((await guest.call('/auth/login', 'POST', { email: 'anna@x.example', password: 'forkert-kode' })).status).toBe(401);
    expect((await guest.call('/auth/login', 'POST', { email: 'anna@x.example', password: 'langtkodeord1' })).status).toBe(200);
    expect((await guest.call<{ me: Me }>('/me')).data.me.email).toBe('anna@x.example');
    const old = guest.cookie;
    await guest.call('/auth/logout', 'POST');
    guest.cookie = old;
    expect((await guest.call<{ me: Me | null }>('/me')).data.me).toBeNull();
  });
  it('validates input in Danish and sets a safe cookie', async () => {
    const guest = new Visitor();
    expect((await guest.call('/auth/signup', 'POST', { email: 'c@x.example', password: 'kort' })).data.error).toMatch(/10 tegn/);
    expect((await guest.call('/auth/signup', 'POST', { email: 'anna@x.example', password: 'langtkodeord1' })).status).toBe(409);
    const ok = await guest.call('/auth/login', 'POST', { email: 'anna@x.example', password: 'langtkodeord1' });
    expect(ok.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(ok.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
  });
  it('can be closed for new accounts, while the old ones still work', async () => {
    const settings = config as { signupsOpen: boolean };
    settings.signupsOpen = false;
    const guest = new Visitor();
    expect((await guest.call('/config')).data).toMatchObject({ signupsOpen: false });
    expect((await guest.call('/auth/signup', 'POST', { email: 'ny@x.example', password: 'langtkodeord1' })).status).toBe(403);
    expect((await guest.call('/auth/login', 'POST', { email: 'anna@x.example', password: 'langtkodeord1' })).status).toBe(200);
    settings.signupsOpen = true;
  });
  it('refuses requests from other sites', async () => {
    expect((await anna.call(`/bots/${bot.id}`, 'DELETE', undefined, { origin: 'https://ond.example' })).status).toBe(403);
  });
});

describe('bots', () => {
  it('reads the company name and the content', async () => {
    expect(bot.company).toBe('Salon Test');
    expect(bot.suggestions.length).toBeGreaterThan(0);
  });
  it("never shows or changes another customer's bot", async () => {
    const paths: [string, string, unknown?][] = [
      ['', 'GET'], ['', 'PATCH', { name: 'x' }], ['', 'DELETE'], ['/reindex', 'POST'], ['/content', 'GET'], ['/conversations', 'GET'], ['/leads', 'GET'],
      ['/stats', 'GET'], ['/faqs', 'POST', { question: 'Hvad?', answer: 'Det' }],
    ];
    for (const [path, method, body] of paths) expect((await bo.call(`/bots/${bot.id}${path}`, method, body)).status, `${method} ${path}`).toBe(404);
    expect((await new Visitor().call(`/bots/${bot.id}`)).status).toBe(401);
  });
  it('saves how the chat button looks, and the widget gets it', async () => {
    const settings = { name: bot.name, company: bot.company, color: '#2f6fb0', tone: bot.tone, welcome: bot.welcome, notifyEmail: '' };
    expect(bot.launcher).toEqual({ style: 'both', icon: 'chat', text: 'Spørg os', side: 'right' });
    const launcher = { style: 'icon', icon: 'smile', text: 'Chat med os', side: 'left' };
    expect((await anna.call(`/bots/${bot.id}`, 'PATCH', { ...settings, launcher: { ...launcher, icon: 'kat' } })).status).toBe(400);
    expect((await anna.call<{ bot: Bot }>(`/bots/${bot.id}`, 'PATCH', { ...settings, launcher })).data.bot.launcher).toEqual(launcher);
    // Leaving the launcher out keeps it.
    expect((await anna.call<{ bot: Bot }>(`/bots/${bot.id}`, 'PATCH', settings)).data.bot.launcher).toEqual(launcher);
    const widget = await app.request(`/api/widget/${bot.siteKey}`, { headers: { origin: 'https://salon.example' } });
    // The CDN answers for page views on the customer's site, so they don't keep the database awake.
    expect(widget.headers.get('vercel-cdn-cache-control')).toBe('max-age=3600');
    expect(widget.headers.get('vercel-cache-tag')).toMatch(/^ejer-[0-9a-f-]{36}$/);
    expect(widget.headers.get('vary')).toBe('Origin');
    // The owner's own preview and refused sites are never stored.
    expect((await app.request(`/api/widget/${bot.siteKey}`)).headers.get('vercel-cdn-cache-control')).toBeNull();
    const refused = await app.request(`/api/widget/${bot.siteKey}`, { headers: { origin: 'https://andre.example' } });
    expect([refused.status, refused.headers.get('vercel-cdn-cache-control')]).toEqual([403, null]);
    expect(((await widget.json()) as { launcher: unknown }).launcher).toEqual(launcher);
  });
  it('holds the free version to one site', async () => {
    await db.query(`update users set plan = 'gratis' where email = 'anna@x.example'`);
    expect((await anna.call('/bots', 'POST', { url: 'to.example' })).data.error).toMatch(/gratis version dækker én/);
    await db.query(`update users set plan = 'mini' where email = 'anna@x.example'`);
  });
});

describe('chat', () => {
  it('answers with a source and remembers the conversation', async () => {
    reply = 'Et herreklip koster 320 kr.';
    const first = await ask(bot.siteKey, 'Hvad koster et herreklip?');
    expect(first.text).toBe(reply);
    expect(done(first.events)).toMatchObject({ kind: 'answer', sources: [{ url: 'https://salon.example/' }] });
    const { conversations } = (await anna.call<{ conversations: { id: string }[] }>(`/bots/${bot.id}/conversations`)).data;
    expect(conversations).toHaveLength(1);
    expect((await bo.call(`/bots/${bot.id}/conversations/${conversations[0]!.id}`)).status).toBe(404);
  });
  it('never shows a price that is not on the site', async () => {
    reply = 'Et herreklip koster 299 kr.';
    const { text, events } = await ask(bot.siteKey, 'Hvad koster et herreklip?');
    expect(text).not.toContain('299');
    expect(done(events)).toMatchObject({ kind: 'unknown', askForEmail: true });
  });
  it('quotes the opening hours when the model gets them wrong', async () => {
    reply = 'Vi har lukket om lørdagen.';
    expect((await ask(bot.siteKey, 'Har I åbent lørdag?')).text).toContain('Lørdag: 9-14');
  });
  it('admits it when the model does not know', async () => {
    reply = 'VED_IKKE';
    const { text, events } = await ask(bot.siteKey, 'Sælger I cykler?');
    expect(text).toMatch(/ikke finde på hjemmesiden/);
    expect(text).not.toContain('VED_IKKE');
    expect(done(events).kind).toBe('unknown');
  });
  it('offers the buttons when the model is down', async () => {
    reply = 'CRASH';
    const { text, events } = await ask(bot.siteKey, 'Hvad koster et herreklip?');
    expect(text).toMatch(/knapperne/);
    expect(done(events)).toMatchObject({ showMenu: true });
  });
  it('never writes answers without AI', async () => {
    const { text, events } = await ask(bot.siteKey, 'Hvad koster et dameklip?', { target: quoting });
    expect(text).not.toContain('450');
    expect(done(events)).toMatchObject({ showMenu: true });
  });
  it('answers with the free model without bought answers, and with Claude while there are some', async () => {
    await db.query(`update users set plan = 'gratis', answers_left = 0 where email = 'anna@x.example'`);
    const [before] = await db.query<{ ai_answers: number }>(`select coalesce(sum(ai_answers), 0)::int as ai_answers from usage`);
    reply = 'Et herreklip koster 320 kr.';
    expect((await ask(bot.siteKey, 'Hvad koster et herreklip?')).text).toBe(reply);
    expect(answeredBy).toBe('local');
    expect((await (await app.request(`/api/widget/${bot.siteKey}`, { headers: { origin: 'https://salon.example' } })).json()).mode).toBe('ai');
    // Free answers are not counted as bought ones.
    const [after] = await db.query<{ ai_answers: number }>(`select coalesce(sum(ai_answers), 0)::int as ai_answers from usage`);
    expect(after!.ai_answers).toBe(before!.ai_answers);
    await db.query(`update users set plan = 'mini', answers_left = 1000 where email = 'anna@x.example'`);
    await ask(bot.siteKey, 'Hvad koster et herreklip?');
    expect(answeredBy).toBe('claude');
  });
  it('shows the front page in a sandbox with no scripts', async () => {
    const response = await app.request(`/api/side/${bot.siteKey}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toMatch(/^sandbox; default-src 'none'/);
    expect(await response.text()).toContain('Herreklip koster 320 kr.');
    expect((await app.request('/api/side/sk_findes_ikke')).status).toBe(404);
  });
  it("only works on the customer's own domain", async () => {
    expect((await ask(bot.siteKey, 'Hej', { origin: 'https://andensalon.example' })).status).toBe(403);
    expect((await ask(bot.siteKey, 'Hej', { origin: 'https://salon.example.ond.example' })).status).toBe(403);
    expect((await ask(bot.siteKey, 'Hej', { origin: 'https://www.salon.example' })).status).toBe(200);
  });
  it('uses the owner’s own answers at once', async () => {
    const { status } = await anna.call(`/bots/${bot.id}/faqs`, 'POST', { question: 'Må jeg tage min hund med?', answer: 'Ja, hunde er velkomne.' });
    expect(status).toBe(201);
    reply = 'Ja, hunde er velkomne.';
    await ask(bot.siteKey, 'Må jeg tage min hund med?');
    expect(seen).toContain('hunde er velkomne');
  });
  it('switches to the free model when the answers are used up, and to buttons without one', async () => {
    const { me } = (await anna.call<{ me: Me }>('/me')).data;
    await db.query('update usage set ai_answers = 1000 where user_id = $1', [me.id]);
    await db.query('update users set answers_left = 0 where id = $1', [me.id]);
    reply = 'Gratis svar';
    expect((await ask(bot.siteKey, 'Hvad koster et herreklip?')).text).toBe(reply);
    expect(answeredBy).toBe('local');
    const withoutFree = createApp(createServices(db, llm, fetchSite));
    reply = 'Må ikke bruges';
    const { text, events } = await ask(bot.siteKey, 'Hvad koster et herreklip?', { target: withoutFree });
    expect(text).not.toContain(reply);
    expect(done(events)).toMatchObject({ showMenu: true });
    await db.query('update users set answers_left = 1000 where id = $1', [me.id]);
  });
});

describe('button bot', () => {
  it('shows the site as topics, so the prices and hours are a click or two away', async () => {
    const root = await menu('');
    expect(root.status).toBe(200);
    expect(root.conversationId).toBeUndefined();

    const found = new Map<string, string>();
    const walk = async (node: MenuNode, conversationId?: string): Promise<void> => {
      for (const child of node.children) {
        const next = await menu(child.id, conversationId);
        expect(next.status).toBe(200);
        if (next.node.text) found.set(next.node.label, next.node.text);
        await walk(next.node, next.conversationId);
      }
    };
    await walk(root.node);
    expect(found.get('Åbningstider')).toContain('Lørdag: 9-14');
    expect(found.get('Priser')).toContain('Herreklip koster 320 kr.');
  });
  it('saves the clicks so the owner can see them', async () => {
    const { node } = await menu('');
    const { conversationId } = await menu(node.children[0]!.id);
    const { messages } = (await anna.call<{ conversation: ConversationDetail }>(`/bots/${bot.id}/conversations/${conversationId}`)).data.conversation;
    expect(messages[0]).toMatchObject({ content: node.children[0]!.label, kind: 'menu' });
  });
  it('shows the owner’s own answers at once', async () => {
    await anna.call(`/bots/${bot.id}/faqs`, 'POST', { question: 'Har I gavekort?', answer: 'Ja, i salonen.' });
    expect((await menu('')).node.children.map((c) => c.label).join('|')).toMatch(/Har I gavekort\?|Spørgsmål og svar/);
  });
  it('refuses unknown topics and other domains', async () => {
    expect((await menu('99.99')).status).toBe(404);
    const response = await app.request('/api/menu', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://ond.example' }, body: JSON.stringify({ siteKey: bot.siteKey, node: '' }),
    });
    expect(response.status).toBe(403);
  });
});

describe('leads, statistics and deletion', () => {
  it('delivers a message to the owner', async () => {
    const guest = new Visitor();
    const lead = { siteKey: bot.siteKey, email: 'kunde@x.example', message: 'Ring til mig' };
    expect((await guest.call('/leads', 'POST', { ...lead, email: 'nej' }, { origin: 'https://salon.example' })).status).toBe(400);
    expect((await guest.call('/leads', 'POST', lead, { origin: 'https://salon.example' })).status).toBe(201);
    expect((await anna.call<{ leads: Lead[] }>(`/bots/${bot.id}/leads`)).data.leads[0]).toMatchObject({ email: 'kunde@x.example', message: 'Ring til mig' });
  });
  it('puts every message in a conversation, and the owner answers it there', async () => {
    const { conversations } = (await anna.call<{ conversations: ConversationSummary[] }>(`/bots/${bot.id}/conversations`)).data;
    const waiting = conversations.find((c) => c.waiting)!;
    expect(waiting).toMatchObject({ leadEmail: 'kunde@x.example', preview: 'Ring til mig', answered: false });
    const path = `/bots/${bot.id}/conversations/${waiting.id}`;
    const { leads, messages } = (await anna.call<{ conversation: ConversationDetail }>(path)).data.conversation;
    expect(messages).toMatchObject([{ role: 'user', kind: 'lead', content: 'Ring til mig' }]);
    expect((await bo.call(`/bots/${bot.id}/leads/${leads[0]!.id}/reply`, 'POST', { text: 'Hej' })).status).toBe(404);
    expect((await anna.call(`/bots/${bot.id}/leads/${leads[0]!.id}/reply`, 'POST', { text: ' ' })).status).toBe(400);
    expect((await anna.call<{ sent: boolean }>(`/bots/${bot.id}/leads/${leads[0]!.id}/reply`, 'POST', { text: 'Vi ringer i morgen.' })).data.sent).toBe(false);
    const after = (await anna.call<{ conversation: ConversationDetail }>(path)).data.conversation;
    expect(after.leads[0]).toMatchObject({ handled: true, reply: 'Vi ringer i morgen.' });
    expect(after.messages.at(-1)).toMatchObject({ role: 'assistant', kind: 'owner', content: 'Vi ringer i morgen.' });
    expect((await anna.call<{ stats: Stats }>(`/bots/${bot.id}/stats`)).data.stats.waiting).toBe(0);
  });
  it('saves the visitor’s thumbs on the conversation', async () => {
    const root = await menu('');
    const conversationId = (await menu(root.node.children[0]!.id)).conversationId!;
    const vote = (helpful: boolean, siteKey = bot.siteKey) => app.request('/api/feedback', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://salon.example' }, body: JSON.stringify({ siteKey, conversationId, helpful }),
    });
    expect((await vote(false)).status).toBe(200);
    const find = async () => (await anna.call<{ conversations: ConversationSummary[] }>(`/bots/${bot.id}/conversations`)).data.conversations.find((c) => c.id === conversationId)!;
    expect(await find()).toMatchObject({ helpful: false, answered: true });
    expect((await vote(true)).status).toBe(200);
    expect((await find()).helpful).toBe(true);
    expect((await anna.call<{ stats: Stats }>(`/bots/${bot.id}/stats`)).data.stats.helpful).toBeGreaterThan(0);
  });
  it('counts questions', async () => {
    const { stats } = (await anna.call<{ stats: { questions: number; perDay: unknown[]; unanswered: { question: string }[] } }>(`/bots/${bot.id}/stats`)).data;
    expect(stats.questions).toBeGreaterThan(5);
    expect(stats.perDay).toHaveLength(14);
    expect(stats.unanswered.map((u) => u.question)).toContain('Sælger I cykler?');
  });
  it('sells monthly plans: up at once for the difference, down from next month', async () => {
    const me = async () => (await bo.call<{ me: Me }>('/me')).data.me;
    const url = async (path: string, body: object) => (await bo.call<{ url: string }>(path, 'POST', body)).data.url;
    expect(await me()).toMatchObject({ tier: 'gratis', answersLeft: 0, setupDone: false });
    expect((await bo.call('/billing/plan', 'POST', { plan: 'kæmpe' })).data.error).toMatch(/plan/);
    expect((await bo.call('/billing/topup', 'POST', {})).status).toBe(400);
    expect((await bo.call('/billing/cancel', 'POST', {})).status).toBe(400);
    expect(await url('/billing/plan', { plan: 'lille', returnTo: '/app/kom-i-gang' })).toBe('/betaling?plan=lille&tilbage=%2Fapp%2Fkom-i-gang');
    await bo.call('/billing/confirm-test', 'POST', { plan: 'lille' });
    expect(await me()).toMatchObject({ tier: 'lille', answersLeft: 3_000, answersFilled: 3_000 });
    // Paying again gives nothing, and extra answers are only for those running low.
    expect((await bo.call('/billing/confirm-test', 'POST', { plan: 'lille' })).status).toBe(400);
    expect((await bo.call('/billing/confirm-test', 'POST', {})).status).toBe(400);
    await bo.call('/billing/confirm-test', 'POST', { plan: 'mellem' });
    expect(await me()).toMatchObject({ tier: 'mellem', answersLeft: 8_000, answersFilled: 8_000 });
    expect(await db.query("select p.kind, p.plan, p.answers, p.amount_ore from purchases p join users u on u.id = p.user_id where u.email = 'bo@x.example'"))
      .toEqual([{ kind: 'upgrade', plan: 'mellem', answers: 5_000, amount_ore: 8_000 }]);
    expect(await url('/billing/plan', { plan: 'mini' })).toBe('/app/abonnement?aendret=1');
    expect(await me()).toMatchObject({ tier: 'mellem', nextPlan: 'mini' });
    await url('/billing/plan', { plan: 'mellem' });
    expect(await me()).toMatchObject({ tier: 'mellem', nextPlan: null });
    await bo.call('/billing/cancel', 'POST', {});
    expect(await me()).toMatchObject({ tier: 'mellem', cancelled: true });
    await bo.call('/billing/resume', 'POST', {});
    expect(await me()).toMatchObject({ cancelled: false });
  });
  it('saves the settings from the setup guide', async () => {
    const me = async () => (await bo.call<{ me: Me }>('/me')).data.me;
    expect((await bo.call('/me', 'PATCH', { whenEmpty: 'kæmpe' })).status).toBe(400);
    await bo.call('/me', 'PATCH', { whenEmpty: 'skjul' });
    expect(await me()).toMatchObject({ whenEmpty: 'skjul', usageMails: true, setupDone: false });
    await bo.call('/me', 'PATCH', { setupDone: true });
    expect(await me()).toMatchObject({ whenEmpty: 'skjul', setupDone: true });
  });
  it('mails at 80 % and when the answers run out, and hides the chat if the owner wants', async () => {
    const send = vi.spyOn(services.mailer, 'send');
    const subjects = () => send.mock.calls.map(([mail]) => mail.subject);
    const setLeft = (n: number) => db.query(`update users set answers_left = $1, answers_filled = 1000, answers_empty_at = null where email = 'anna@x.example'`, [n]);
    const widget = async (origin: string) => (await app.request(`/api/widget/${bot.siteKey}`, { headers: { origin } })).json() as Promise<{ mode: string; hidden?: boolean }>;
    reply = 'Et herreklip koster 320 kr.';
    const question = () => ask(bot.siteKey, 'Hvad koster et herreklip?');

    await setLeft(201);
    await question();
    await vi.waitFor(() => expect(subjects()).toEqual(['Du har brugt 80 % af månedens AI-svar']));
    expect(send.mock.calls[0]![0]).toMatchObject({ to: 'anna@x.example' });
    expect(send.mock.calls[0]![0].text).toMatch(/200 AI-svar tilbage/);
    expect(send.mock.calls[0]![0].text).toMatch(/Skift til Lille, og få 2\.000 ekstra svar/);
    await question();

    await setLeft(1);
    await question();
    await vi.waitFor(() => expect(subjects()).toEqual(['Du har brugt 80 % af månedens AI-svar', 'Dine AI-svar er brugt']));
    // Used up: the free model answers instead, and the chat stays one you write in.
    await question();
    expect(answeredBy).toBe('local');
    expect(await widget('https://salon.example')).toMatchObject({ mode: 'ai' });

    await anna.call('/me', 'PATCH', { whenEmpty: 'skjul' });
    expect(await widget('https://salon.example')).toMatchObject({ hidden: true });
    expect(await widget('http://localhost:8787')).not.toHaveProperty('hidden');

    // More answers bring the AI back, and the warnings start over; with mails off, none are sent.
    expect((await anna.call<{ url: string }>('/billing/topup', 'POST', {})).data.url).toBe('/betaling?ekstra=1');
    expect((await anna.call('/billing/confirm-test', 'POST', {})).status).toBe(200);
    expect((await anna.call<{ me: Me }>('/me')).data.me).toMatchObject({ tier: 'mini', answersLeft: 500, answersFilled: 1_500, emptyAt: null });
    expect(await widget('https://salon.example')).toMatchObject({ mode: 'ai' });
    await anna.call('/me', 'PATCH', { usageMails: false, whenEmpty: 'knapper' });
    await setLeft(1);
    await question();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(subjects()).toHaveLength(2);
    await anna.call('/me', 'PATCH', { usageMails: true });
    send.mockRestore();
  });
  it('deletes everything with the account', async () => {
    const { id } = (await anna.call<{ me: Me }>('/me')).data.me;
    expect((await anna.call('/me', 'DELETE')).status).toBe(200);
    for (const table of ['bots', 'chunks', 'pages', 'faqs', 'conversations', 'messages', 'leads']) {
      expect(await db.query(`select 1 from ${table}`), table).toHaveLength(0);
    }
    for (const table of ['usage', 'purchases', 'usage_notices']) {
      expect(await db.query(`select 1 from ${table} where user_id = $1`, [id]), table).toHaveLength(0);
    }
  });
});

describe('older messages from the form', () => {
  it('get their own conversation, once', async () => {
    const { moveLeadsIntoConversations } = await import('../server/maintenance.ts');
    const fresh = await openPglite();
    const [owner] = await fresh.query<{ id: string }>("insert into users (email, password_hash) values ('o@x.example', 'x') returning id");
    const [b] = await fresh.query<{ id: string }>(
      "insert into bots (user_id, site_key, url, host, name, company, welcome) values ($1, 'k', 'https://a.example/', 'a.example', 'Maja', 'A', 'Hej') returning id", [owner!.id],
    );
    await fresh.query("insert into leads (bot_id, email, message) values ($1, 'k@x.example', 'Ring mig op')", [b!.id]);
    await moveLeadsIntoConversations(fresh);
    await moveLeadsIntoConversations(fresh);
    expect(await fresh.query('select kind, content from messages')).toEqual([{ kind: 'lead', content: 'Ring mig op' }]);
    expect(await fresh.query('select 1 from conversations')).toHaveLength(1);
  });
});
