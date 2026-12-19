create extension if not exists vector;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  is_test boolean not null default false,
  plan text not null default 'gratis',
  billing_interval text,
  period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists password_resets (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

-- user_id is null for anonymous demo bots; those have expires_at set and are cleaned up.
create table if not exists bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  site_key text not null unique,
  url text not null,
  host text not null,
  name text not null,
  company text not null,
  color text not null default '#143d33',
  tone text not null default 'venlig',
  welcome text not null,
  notify_email text not null default '',
  status text not null default 'pending',
  status_message text,
  progress jsonb,
  suggestions jsonb not null default '[]',
  last_indexed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists bots_user_idx on bots(user_id);

create table if not exists pages (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references bots(id) on delete cascade,
  url text not null,
  title text not null,
  chars integer not null,
  unique (bot_id, url)
);

create table if not exists faqs (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references bots(id) on delete cascade,
  question text not null,
  answer text not null,
  created_at timestamptz not null default now()
);

create table if not exists chunks (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references bots(id) on delete cascade,
  faq_id uuid references faqs(id) on delete cascade,
  url text not null,
  title text not null,
  content text not null,
  embedding vector(384) not null,
  tsv tsvector generated always as (to_tsvector('danish', title || ' ' || content)) stored
);
create index if not exists chunks_bot_idx on chunks(bot_id);

-- Crawl order, so the button bot lists key pages and sections the way the site does.
alter table pages add column if not exists position integer not null default 0;
alter table chunks add column if not exists position integer not null default 0;
create index if not exists chunks_tsv_idx on chunks using gin(tsv);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references bots(id) on delete cascade,
  source text not null,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists conversations_bot_idx on conversations(bot_id, last_at desc);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null,
  content text not null,
  kind text,
  sources jsonb not null default '[]',
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists messages_conversation_idx on messages(conversation_id, created_at);

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references bots(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete set null,
  email text not null,
  message text not null,
  handled boolean not null default false,
  created_at timestamptz not null default now()
);
-- How the chat button looks on the customer's site; see shared/launcher.ts.
alter table bots add column if not exists launcher jsonb not null default '{}';
-- The visitor's thumbs up or down in the widget; null until they click.
alter table conversations add column if not exists helpful boolean;
-- The owner's answer, written in the dashboard and sent by mail.
alter table leads add column if not exists reply text;
alter table leads add column if not exists replied_at timestamptz;
create index if not exists leads_bot_idx on leads(bot_id, created_at desc);

create table if not exists usage (
  user_id uuid not null references users(id) on delete cascade,
  month text not null,
  ai_answers integer not null default 0,
  primary key (user_id, month)
);

-- Pay as you go: money paid in, in øre. Each AI answer takes PREPAID.perAnswer from the balance.
alter table users add column if not exists balance_ore integer not null default 0;

create table if not exists deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  amount_ore integer not null,
  refunded_ore integer not null default 0,
  -- Null for test payments. Unique, so a webhook delivered twice is only counted once.
  stripe_payment_intent text unique,
  created_at timestamptz not null default now()
);
create index if not exists deposits_user_idx on deposits(user_id, created_at desc);

-- On Supabase, tables in "public" are reachable with the anon key unless RLS is on.
-- The server connects as table owner and is not affected; everyone else gets nothing.
alter table users enable row level security;
alter table sessions enable row level security;
alter table password_resets enable row level security;
alter table bots enable row level security;
alter table pages enable row level security;
alter table faqs enable row level security;
alter table chunks enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table leads enable row level security;
alter table usage enable row level security;
alter table deposits enable row level security;
