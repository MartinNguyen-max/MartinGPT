/**
 * Prices and limits. This file is the single source of truth: the pages show these numbers and the
 * server enforces them. Prices are placeholders in DKK. The reasoning is in docs/priser-og-trafik.md.
 *
 * The model is prepaid, like a phone card: the customer buys a pack of AI answers, the answers never
 * expire, and they can top up by hand or automatically. Without answers the chat shows buttons
 * (the free version) or hides, as the customer chose.
 */

/** gratis: has never bought answers. pakke: has bought at least once, so gets the paid limits. */
export type Tier = 'gratis' | 'pakke';
export type PackId = 'lille' | 'mellem' | 'stor';
/** What the chat does when the answers are used up. */
export type WhenEmpty = 'knapper' | 'skjul';

export interface Pack {
  id: PackId;
  name: string;
  /** Who it suits, in words a shop owner recognises. */
  fits: string;
  answers: number;
  /** DKK, paid once. */
  price: number;
}

/** Bigger packs cost less per answer. A Claude Haiku answer costs us about 0.55 øre. */
export const PACKS: Record<PackId, Pack> = {
  lille: { id: 'lille', name: 'Lille', fits: 'Frisør, café eller håndværker', answers: 1_000, price: 49 },
  mellem: { id: 'mellem', name: 'Mellem', fits: 'Webshop, klinik eller restaurant', answers: 5_000, price: 199 },
  stor: { id: 'stor', name: 'Stor', fits: 'Stor webshop eller kæde', answers: 20_000, price: 599 },
};
export const PACK_LIST = [PACKS.lille, PACKS.mellem, PACKS.stor];

export function isPackId(value: unknown): value is PackId {
  return typeof value === 'string' && value in PACKS;
}

/** Øre per answer, for comparing packs. */
export const perAnswer = (pack: Pack) => (pack.price * 100) / pack.answers;

export interface Limits {
  bots: number;
  pages: number;
  /** Shows "Lavet med MartinGPT" in the chat. */
  branding: boolean;
}

export const LIMITS: Record<Tier, Limits> = {
  gratis: { bots: 1, pages: 15, branding: true },
  pakke: { bots: 3, pages: 500, branding: false },
};

/** A conversation is about three questions, and about 3 % of visitors start one. */
export const ANSWERS_PER_CONVERSATION = 3;
export const CHAT_SHARE = 0.03;
export const aboutConversations = (answers: number) => Math.round(answers / ANSWERS_PER_CONVERSATION / 10) * 10;
/** AI answers a month for a site with this many visitors. */
export const answersPerMonth = (visitors: number) => visitors * CHAT_SHARE * ANSWERS_PER_CONVERSATION;

/** Mail when this share of the answers bought last is used, unless automatic top-up is on. */
export const WARN_AT = 0.8;
/** Automatic top-up buys a new pack when this share is used. */
export const REFILL_AT = 0.9;

/** The model the AI answers come from, as the customer is told. */
export const AI_MODEL_NAME = 'Claude Haiku fra Anthropic';

/** Where customers get help. The phone number shows only once it is filled in. */
export const CONTACT_EMAIL = 'hej@martingpt.example';
export const CONTACT_PHONE: string = '';

export const DEMO_LIMITS = { pages: 12, messages: 20, hours: 24 };

/** Days a conversation is kept before it is deleted automatically. */
export const RETENTION_DAYS = 30;
