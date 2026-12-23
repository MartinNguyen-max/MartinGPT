import { createBilling, type StripeBilling, type TestBilling } from './billing/billing.ts';
import { Indexer } from './bots/indexer.ts';
import type { SafeFetch } from './crawl/safe-fetch.ts';
import type { Db } from './db/client.ts';
import { createMailer, type Mailer } from './lib/mail.ts';
import { AiBudget } from './rag/budget.ts';
import { createEmbedder, type Embedder } from './rag/embed.ts';
import type { Llm } from './rag/llm/types.ts';

export interface Services {
  db: Db;
  indexer: Indexer;
  /** Answers for bought answers: Claude, or the free model when there is no key. */
  llm: Llm | null;
  /** Answers for the free version and the landing page demo: Cloudflare or the local model, or null for buttons. */
  freeLlm: Llm | null;
  embedder: Embedder;
  /** The daily limit on AI. The engines above are already inside it. */
  budget: AiBudget;
  billing: StripeBilling | TestBilling;
  mailer: Mailer;
  /** Fetches customers' pages without reaching our own network. */
  fetch: SafeFetch;
}

export function createServices(db: Db, llm: Llm | null, fetch: SafeFetch, freeLlm: Llm | null = null, embedder = createEmbedder(), budget = new AiBudget(db)): Services {
  const guarded = budget.embedder(embedder);
  return {
    db,
    llm: llm && budget.llm(llm),
    freeLlm: freeLlm && budget.llm(freeLlm),
    embedder: guarded,
    budget,
    indexer: new Indexer(db, fetch, guarded),
    billing: createBilling(db),
    mailer: createMailer(),
    fetch,
  };
}
