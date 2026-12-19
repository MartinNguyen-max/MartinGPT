/**
 * Plans and limits. This file is the single source of truth: the landing page shows these numbers
 * and the server enforces them. Prices are placeholders in DKK. The reasoning behind them is in
 * docs/priser-og-trafik.md.
 */
/** forbrug: pay as you go from a prepaid balance. The others are fixed monthly or yearly prices. */
export type PlanId = 'gratis' | 'lille' | 'mellem' | 'stor' | 'forbrug';
export type Interval = 'month' | 'year';

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  /** Who it suits, in words a shop owner recognises. */
  fits: string;
  /** Monthly visitors the plan's AI answers cover, if about 3 % chat and ask 3 questions each. */
  visitors: number;
  /** DKK per month when billed monthly. */
  monthly: number;
  /** DKK per year when billed yearly: two months free. */
  yearly: number;
  /** What visitors get on the customer's site. */
  chat: 'menu' | 'ai';
  bots: number;
  pages: number;
  /** On the free plan these are only for the owner's own tests in the dashboard. */
  aiAnswers: number;
  branding: boolean;
}

/** A conversation is about three questions, and about 3 % of visitors start one. */
export const ANSWERS_PER_CONVERSATION = 3;
export const CHAT_SHARE = 0.03;
export const conversations = (plan: Plan) => Math.round(plan.aiAnswers / ANSWERS_PER_CONVERSATION / 10) * 10;

export const PLANS: Record<PlanId, Plan> = {
  gratis: {
    id: 'gratis',
    name: 'Gratis',
    tagline: 'Kunderne trykker sig frem til svaret',
    fits: 'Til at prøve det af, eller hvis knapper er nok',
    visitors: 0,
    monthly: 0,
    yearly: 0,
    chat: 'menu',
    bots: 1,
    pages: 15,
    aiAnswers: 25,
    branding: true,
  },
  lille: {
    id: 'lille',
    name: 'Lille',
    tagline: 'Kunderne skriver, og AI svarer',
    fits: 'Frisør, café, håndværker eller lille webshop',
    visitors: 10_000,
    monthly: 39,
    yearly: 390,
    chat: 'ai',
    bots: 1,
    pages: 60,
    aiAnswers: 1_000,
    branding: false,
  },
  mellem: {
    id: 'mellem',
    name: 'Mellem',
    tagline: 'Til en side med fast trafik',
    fits: 'Webshop, klinik, restaurant eller butik med flere afdelinger',
    visitors: 50_000,
    monthly: 99,
    yearly: 990,
    chat: 'ai',
    bots: 1,
    pages: 200,
    aiAnswers: 5_000,
    branding: false,
  },
  stor: {
    id: 'stor',
    name: 'Stor',
    tagline: 'Til mange besøgende eller flere sider',
    fits: 'Kendt webshop, kæde eller forlystelse',
    visitors: 200_000,
    monthly: 349,
    yearly: 3_490,
    chat: 'ai',
    bots: 3,
    pages: 1_000,
    aiAnswers: 20_000,
    branding: false,
  },
  forbrug: {
    id: 'forbrug',
    name: 'Forbrug',
    tagline: 'Betal kun for de svar, AI’en giver',
    fits: 'Til sider med få eller svingende besøg',
    visitors: 0,
    monthly: 0,
    yearly: 0,
    chat: 'ai',
    bots: 1,
    pages: 200,
    // The balance is the limit; see PREPAID.
    aiAnswers: 0,
    branding: false,
  },
};

/** Pay as you go: the customer pays in up front, and gets back what they don't use. */
export const PREPAID = {
  /** DKK paid in at a time. */
  deposit: 100,
  /** Øre per AI answer. A conversation of three answers is 9 øre. */
  perAnswer: 3,
};

/** Estimated DKK a month on Forbrug for a site with this many visitors. */
export const prepaidMonthly = (visitors: number) => (visitors * CHAT_SHARE * ANSWERS_PER_CONVERSATION * PREPAID.perAnswer) / 100;

/** The plans shown side by side. Forbrug is explained on its own below them. */
export const PLAN_LIST = [PLANS.gratis, PLANS.lille, PLANS.mellem, PLANS.stor];
export const PAID_PLANS = ['lille', 'mellem', 'stor'] as const;

/** Above the biggest plan the price is agreed by e-mail. */
export const CONTACT_EMAIL = 'hej@martingpt.example';

export const DEMO_LIMITS = { pages: 12, messages: 20, hours: 24 };

/** Days a conversation is kept before it is deleted automatically. */
export const RETENTION_DAYS = 30;

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && value in PLANS;
}

/** The smallest plan whose AI answers cover a site with this many visitors a month. */
export function planForVisitors(visitors: number): PlanId | null {
  return PAID_PLANS.find((id) => visitors <= PLANS[id].visitors) ?? null;
}
