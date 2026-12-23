import type { Launcher } from './launcher.ts';
import type { PackId, Tier, WhenEmpty } from './plans.ts';

export type BotStatus = 'pending' | 'crawling' | 'ready' | 'failed';
export type Tone = 'venlig' | 'formel' | 'frisk';
export type AnswerKind = 'answer' | 'unknown' | 'smalltalk' | 'limit' | 'menu';
/** lead: a message the visitor sent through the form. owner: the owner's mailed answer to it. */
export type MessageKind = AnswerKind | 'lead' | 'owner';
/** menu: visitors click through topics from the site. ai: they write, and AI answers. */
export type ChatMode = 'menu' | 'ai';

export interface CrawlProgress {
  found: number;
  done: number;
  current?: string;
  phase: 'fetching' | 'indexing' | 'done';
}

export interface Source {
  url: string;
  title: string;
}

export interface PublicBot {
  siteKey: string;
  name: string;
  company: string;
  color: string;
  welcome: string;
  suggestions: string[];
  branding: boolean;
  privacyUrl: string;
  mode: ChatMode;
  launcher: Launcher;
  /** The owner chose to hide the chat when the answers are used up. */
  hidden?: boolean;
}

/** One step in the button bot. Children are only labels; the widget asks for a child when it is clicked. */
export interface MenuNode {
  id: string;
  label: string;
  text?: string;
  url?: string;
  children: { id: string; label: string }[];
}

export interface Bot {
  id: string;
  siteKey: string;
  url: string;
  host: string;
  name: string;
  company: string;
  color: string;
  tone: Tone;
  welcome: string;
  notifyEmail: string;
  launcher: Launcher;
  status: BotStatus;
  statusMessage: string | null;
  progress: CrawlProgress | null;
  suggestions: string[];
  pageCount: number;
  lastIndexedAt: string | null;
  createdAt: string;
}

export interface BotPage {
  id: string;
  url: string;
  title: string;
  chars: number;
}

export interface Faq {
  id: string;
  question: string;
  answer: string;
}

export interface ConversationSummary {
  id: string;
  source: string;
  createdAt: string;
  lastAt: string;
  messageCount: number;
  firstQuestion: string | null;
  hasUnknown: boolean;
  /** The bot answered at least once, by AI or a button. */
  answered: boolean;
  leadEmail: string | null;
  /** The visitor's thumbs up or down, if they gave one. */
  helpful: boolean | null;
  /** A message through the form that the owner hasn't answered. */
  waiting: boolean;
  /** The newest message, for the list. */
  preview: string;
}

export interface ConversationDetail {
  id: string;
  source: string;
  createdAt: string;
  helpful: boolean | null;
  messages: ChatMessage[];
  leads: Lead[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  kind: MessageKind | null;
  sources: Source[];
  createdAt: string;
}

export interface Lead {
  id: string;
  email: string;
  message: string;
  handled: boolean;
  createdAt: string;
  conversationId: string | null;
  reply: string | null;
  repliedAt: string | null;
}

export interface Stats {
  conversations: number;
  questions: number;
  answered: number;
  unknown: number;
  helpful: number;
  notHelpful: number;
  waiting: number;
  perDay: { day: string; questions: number }[];
  topQuestions: { question: string; count: number }[];
  unanswered: { question: string; count: number; lastAt: string }[];
}

export interface Me {
  id: string;
  email: string;
  isTest: boolean;
  tier: Tier;
  answersLeft: number;
  /** answersLeft right after the last top-up. */
  answersFilled: number;
  /** The pack bought automatically when REFILL_AT is used; null: by hand. */
  autoRefill: PackId | null;
  whenEmpty: WhenEmpty;
  /** Mails when the AI answers are running out. */
  usageMails: boolean;
  setupDone: boolean;
  /** Stripe has a card for automatic top-up. */
  cardSaved: boolean;
  /** AI answers this calendar month, and the average a month lately. */
  usage: { thisMonth: number; perMonth: number };
}

export interface AppConfig {
  testLogin: boolean;
  /** Whether new accounts can be made right now. */
  signupsOpen: boolean;
  payments: 'stripe' | 'test';
  mail: boolean;
  engine: 'claude' | 'cloudflare' | 'local' | 'extract';
  /** What answers in the free version and the landing page demo: an open model, or buttons. */
  freeEngine: 'cloudflare' | 'local' | 'extract';
}

/** Server-sent events from POST /api/chat. */
export type ChatEvent =
  | { type: 'start'; conversationId: string }
  /** Sent while the model is reading, with the page it found. */
  | { type: 'reading'; title: string }
  | { type: 'text'; text: string }
  /** showMenu: the AI can't answer now, so the widget switches to the buttons. */
  | { type: 'done'; kind: AnswerKind; sources: Source[]; askForEmail: boolean; showMenu?: boolean }
  | { type: 'error'; message: string };
