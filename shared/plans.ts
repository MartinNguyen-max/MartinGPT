/**
 * Prices and limits. This file is the single source of truth: the pages, the mails and the payments
 * all use these numbers. The reasoning is in docs/priser-og-trafik.md.
 *
 * The model is a monthly plan with a number of AI answers. Each month starts over: unused answers are
 * not carried on. Someone about to run out can buy just enough for the rest of the month, or move to a
 * bigger plan and only pay the difference. Nothing is ever bought automatically.
 */

export type PlanId = 'start' | 'plus' | 'pro' | 'max';
export type Tier = 'gratis' | PlanId;
/** What the chat does when the answers are used up. "knapper" now means the free AI. */
export type WhenEmpty = 'knapper' | 'skjul';

export interface Plan {
  id: PlanId;
  name: string;
  /** Who it suits, and typical sites, in words a shop owner recognises. */
  fits: string;
  examples: string[];
  /** AI answers a month. */
  answers: number;
  /** DKK a month. */
  price: number;
}

/** Bigger plans cost less per answer. A Claude Haiku answer costs us about 0.55 øre. */
export const PLANS: Record<PlanId, Plan> = {
  start: {
    id: 'start', name: 'Start', answers: 1_000, price: 39,
    fits: 'Til den lille side med nogle få henvendelser om dagen.',
    examples: ['Frisør eller skønhedsklinik', 'Håndværker', 'Café', 'Lille webshop med få ordrer'],
  },
  plus: {
    id: 'plus', name: 'Plus', answers: 3_000, price: 79,
    fits: 'Til siden, hvor kunderne spørger hver dag.',
    examples: ['Restaurant med bordbestilling', 'Tandlæge eller klinik', 'Fitnesscenter', 'Webshop med nogle ordrer om dagen'],
  },
  pro: {
    id: 'pro', name: 'Pro', answers: 8_000, price: 159,
    fits: 'Til siden med mange besøgende.',
    examples: ['Webshop med mange ordrer om dagen', 'Hotel eller feriehuse', 'Butik med flere afdelinger'],
  },
  max: {
    id: 'max', name: 'Max', answers: 20_000, price: 349,
    fits: 'Til de helt travle sider.',
    examples: ['Stor webshop med tusindvis af varer', 'Butikskæde', 'Forlystelse eller museum'],
  },
};
export const PLAN_LIST = [PLANS.start, PLANS.plus, PLANS.pro, PLANS.max];
/** The plan we point new customers to: enough for most small shops. */
export const SUGGESTED: PlanId = 'start';

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && Object.hasOwn(PLANS, value);
}

/** Øre per answer, for comparing plans. */
export const perAnswer = (plan: Plan) => (plan.price * 100) / plan.answers;

export interface Limits {
  bots: number;
  pages: number;
  /** Shows "Lavet med MartinGPT" in the chat. */
  branding: boolean;
}

export const LIMITS: Record<Tier, Limits> = {
  gratis: { bots: 1, pages: 15, branding: true },
  start: { bots: 1, pages: 100, branding: false },
  plus: { bots: 1, pages: 200, branding: false },
  pro: { bots: 2, pages: 500, branding: false },
  max: { bots: 3, pages: 500, branding: false },
};

/** A conversation is about three questions, and about 3 % of visitors start one. */
export const ANSWERS_PER_CONVERSATION = 3;
export const CHAT_SHARE = 0.03;
export const aboutConversations = (answers: number) => Math.round(answers / ANSWERS_PER_CONVERSATION / 10) * 10;
/** AI answers a month for a site with this many visitors. */
export const answersPerMonth = (visitors: number) => visitors * CHAT_SHARE * ANSWERS_PER_CONVERSATION;
/** Visitors a month a plan is enough for, rounded down. */
export const visitorsFor = (plan: Plan) => Math.floor(plan.answers / CHAT_SHARE / ANSWERS_PER_CONVERSATION / 1_000) * 1_000;
/** The cheapest plan with this many answers a month; null when even the biggest is too small. */
export const planFor = (answers: number): Plan | null => PLAN_LIST.find((plan) => plan.answers >= answers) ?? null;

/** From when this share of the month's answers is used, we warn and offer more. */
export const WARN_AT = 0.8;

/** Where a customer stands this month. Times are ISO strings. */
export interface Month {
  tier: Tier;
  answersLeft: number;
  /** All answers this month: the plan's and those bought on top. */
  answersFilled: number;
  periodStart: string | null;
  periodEnd: string | null;
  /** When the answers ran out; null while there are some. */
  emptyAt: string | null;
}

const DAY = 86_400_000;
/** A busy first day says little about a month, so the pace is measured over at least this long. */
const MIN_PACE_DAYS = 3;
/** The card fee makes very small payments pointless. */
const MIN_TOP_UP_KR = 10;

export const isRunningLow = (m: Month) =>
  m.tier !== 'gratis' && m.answersFilled > 0 && m.answersLeft <= Math.round(m.answersFilled * (1 - WARN_AT));

/** Answers a day so far this month, and how many are missing if it goes on like that. */
export function pace(m: Month, now = new Date()): { perDay: number; daysLeft: number; missing: number } {
  if (!m.periodStart || !m.periodEnd) return { perDay: 0, daysLeft: 0, missing: 0 };
  const start = Date.parse(m.periodStart);
  // Once empty no more are used, so the days since then would make the pace look slower than it is.
  const until = m.emptyAt ? Date.parse(m.emptyAt) : now.getTime();
  const perDay = (m.answersFilled - m.answersLeft) / Math.max((until - start) / DAY, MIN_PACE_DAYS);
  const daysLeft = Math.max((Date.parse(m.periodEnd) - now.getTime()) / DAY, 0);
  return { perDay, daysLeft, missing: Math.max(Math.ceil(perDay * daysLeft - m.answersLeft), 0) };
}

export interface TopUp {
  answers: number;
  /** DKK, paid once. */
  price: number;
}

/**
 * Just enough answers for the rest of the month at the pace so far, at the plan's own price per
 * answer. Never more than a whole plan at a time, so a wild day can't turn into a wild bill.
 */
export function topUp(m: Month, now = new Date()): TopUp | null {
  if (m.tier === 'gratis' || !isRunningLow(m)) return null;
  const plan = PLANS[m.tier];
  const roundUp = (n: number) => Math.ceil(n / 50) * 50;
  const smallest = roundUp((MIN_TOP_UP_KR * 100) / perAnswer(plan));
  const answers = Math.min(Math.max(roundUp(pace(m, now).missing), smallest), plan.answers);
  return { answers, price: Math.ceil((answers * plan.price) / plan.answers) };
}

export const isUpgrade = (from: Tier, to: PlanId) => from !== 'gratis' && PLANS[to].price > PLANS[from].price;

/** Moving up in the middle of a month costs the difference and gives the difference. There is no fee. */
export function upgrade(from: PlanId, to: PlanId): TopUp {
  return { answers: PLANS[to].answers - PLANS[from].answers, price: PLANS[to].price - PLANS[from].price };
}

export interface Advice {
  topUp: TopUp;
  /** The smallest bigger plan that lasts the month out, or the biggest there is; null on the biggest. */
  plan: Plan | null;
  best: 'topUp' | 'upgrade';
}

/** Both ways out for someone running low, and which is cheaper for them. We say it even when we earn less. */
export function advice(m: Month, now = new Date()): Advice | null {
  const extra = topUp(m, now);
  if (!extra || m.tier === 'gratis') return null;
  const { tier } = m;
  const { missing } = pace(m, now);
  const bigger = PLAN_LIST.filter((plan) => isUpgrade(tier, plan.id));
  const plan = bigger.find((p) => upgrade(tier, p.id).answers >= missing) ?? bigger.at(-1) ?? null;
  const upgradeWins = plan && (extra.answers < missing || upgrade(tier, plan.id).price <= extra.price);
  return { topUp: extra, plan, best: upgradeWins ? 'upgrade' : 'topUp' };
}

/** The model the AI answers come from, as the customer is told. */
export const AI_MODEL_NAME = 'Claude Haiku fra Anthropic';

/** Where customers get help. The phone number shows only once it is filled in. */
export const CONTACT_EMAIL = 'hej@martingpt.example';
export const CONTACT_PHONE: string = '';

export const DEMO_LIMITS = { pages: 12, messages: 20, hours: 24 };

/** Days a conversation is kept before it is deleted automatically. */
export const RETENTION_DAYS = 30;
