create extension if not exists vector;

-- Which versions of this file have run; see migrate() in client.ts.
create table if not exists schema_versions (
  version text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  is_test boolean not null default false,
  plan text not null default 'gratis',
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

-- Monthly plans, December 2026: plan is 'gratis' or an id from PLANS in shared/plans.ts. Each month starts
-- over with the plan's answers. Everything about the current month is set together; see server/billing.
alter table users add column if not exists answers_left integer not null default 0;
-- All answers this month: the plan's and those bought on top. What is used is the difference.
alter table users add column if not exists answers_filled integer not null default 0;
-- When the answers ran out, so the pace isn't watered down by the days after.
alter table users add column if not exists answers_empty_at timestamptz;
alter table users add column if not exists period_start timestamptz;
-- A smaller plan that takes over at period_end.
alter table users add column if not exists next_plan text;
alter table users add column if not exists when_empty text not null default 'knapper';
alter table users add column if not exists usage_mails boolean not null default true;
-- Accounts that existed before the setup guide count as set up; new ones start the guide.
alter table users add column if not exists setup_done boolean not null default true;
alter table users alter column setup_done set default false;
-- From the prepaid packs, which were never sold: the plan is gone, answers already there may be used.
update users set plan = 'gratis' where plan in ('pakke', 'forbrug');
-- The plans' first names, used for a day.
update users set plan = case plan when 'mini' then 'start' when 'lille' then 'plus' when 'mellem' then 'pro' else 'max' end
 where plan in ('mini', 'lille', 'mellem', 'stor');
update users set next_plan = case next_plan when 'mini' then 'start' when 'lille' then 'plus' when 'mellem' then 'pro' else 'max' end
 where next_plan in ('mini', 'lille', 'mellem', 'stor');

-- What is bought on top of the monthly payment: 'topup' for the rest of the month, or 'upgrade'.
create table if not exists purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  -- The new plan after an upgrade.
  plan text,
  answers integer not null,
  amount_ore integer not null,
  -- Null for test payments. Unique, so a payment Stripe reports twice is only counted once.
  stripe_payment_intent text unique,
  created_at timestamptz not null default now()
);
create index if not exists purchases_user_idx on purchases(user_id, created_at desc);

-- Which usage mails were sent, so each is sent once. The key says which month and how many answers.
create table if not exists usage_notices (
  user_id uuid not null references users(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Limits on how often something may be done, shared by all instances. The key is a keyed hash.
create table if not exists rate_limits (
  key text primary key,
  hits integer not null,
  resets_at timestamptz not null
);

-- Sites waiting to be read. Whoever reads one holds it until locked_until, and pushes that ahead
-- while it works. If the instance closes, the time runs out and another one takes over.
create table if not exists index_jobs (
  bot_id uuid primary key references bots(id) on delete cascade,
  max_pages integer not null,
  attempts integer not null default 0,
  token uuid,
  locked_until timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
-- Goes up when the owner's own answers change, so every instance builds the buttons again.
alter table bots add column if not exists faq_version integer not null default 0;

-- Vectors have the size their model gives: 384 from the local one, 1024 from Cloudflare. Only vectors
-- from the same model are compared. Null when the model could not be reached; the words still work.
alter table chunks alter column embedding type vector;
alter table chunks alter column embedding drop not null;
alter table chunks add column if not exists embedding_model text default 'multilingual-e5-small';
alter table chunks alter column embedding_model drop default;

-- AI used per day (UTC) by everyone together; see server/rag/budget.ts. Cost in millionths of a dollar.
create table if not exists ai_days (
  day date primary key,
  calls integer not null default 0,
  cost_micros bigint not null default 0,
  -- Cloudflare has said that today's free allowance is gone.
  cloudflare_used_up boolean not null default false
);

-- Hosts such as Neon and Supabase can offer a public API to the tables. With RLS on, it reads nothing.
-- The server owns the tables and is not affected.
-- The server connects as table owner and is not affected; everyone else gets nothing.
alter table schema_versions enable row level security;
alter table ai_days enable row level security;
alter table rate_limits enable row level security;
alter table index_jobs enable row level security;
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
alter table purchases enable row level security;
alter table usage_notices enable row level security;
