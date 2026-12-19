import { createBilling, type StripeBilling, type TestBilling } from './billing/billing.ts';
import { Indexer } from './bots/indexer.ts';
import type { SafeFetch } from './crawl/safe-fetch.ts';
import type { Db } from './db/client.ts';
import { createMailer, type Mailer } from './lib/mail.ts';
import type { Llm } from './rag/llm/types.ts';

export interface Services {
  db: Db;
  indexer: Indexer;
  llm: Llm | null;
  billing: StripeBilling | TestBilling;
  mailer: Mailer;
}

export const createServices = (db: Db, llm: Llm | null, fetch: SafeFetch): Services => ({
  db,
  llm,
  indexer: new Indexer(db, fetch),
  billing: createBilling(db),
  mailer: createMailer(),
});
