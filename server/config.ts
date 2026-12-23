import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const text = (name: string) => process.env[name]?.trim() || undefined;
/** Vercel sets this itself. There we are always in production, so the test login can never slip through. */
const onVercel = Boolean(process.env.VERCEL);
const isProduction = onVercel || process.env.NODE_ENV === 'production';
const vercelUrl = text('VERCEL_PROJECT_PRODUCTION_URL');

/** A limit that can't be read must stop the server, not turn into no limit. */
const amount = (name: string, normal: number) => {
  const value = Number(text(name) ?? normal);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number, for example ${normal}`);
  return value;
};

const cloudflareAccount = text('CLOUDFLARE_ACCOUNT_ID');
const cloudflareToken = text('CLOUDFLARE_API_TOKEN');

export const config = {
  onVercel,
  isProduction,
  port: Number(text('PORT') ?? 8787),
  publicUrl: (text('PUBLIC_URL') ?? (vercelUrl ? `https://${vercelUrl}` : undefined) ?? `http://localhost:${text('PORT') ?? 8787}`).replace(/\/$/, ''),
  databaseUrl: text('DATABASE_URL'),
  dataDir: path.resolve(ROOT, text('DATA_DIR') ?? 'data'),
  modelsDir: path.join(ROOT, 'models'),
  anthropicKey: text('ANTHROPIC_API_KEY'),
  claudeModel: text('CLAUDE_MODEL') ?? 'claude-haiku-5-5',
  localModel: text('LOCAL_MODEL') ?? 'qwen3.5-2b.gguf',
  /** The free AI: Cloudflare Workers AI. Null without both values. */
  cloudflare: cloudflareAccount && cloudflareToken ? { accountId: cloudflareAccount, token: cloudflareToken } : null,
  cloudflareModel: text('CLOUDFLARE_MODEL') ?? '@cf/google/gemma-4-26b-a4b-it',
  /** The most AI for all users together per day (UTC). An answer is two calls: the search and the reply. 0 turns AI off. */
  aiDailyCalls: Math.floor(amount('AI_DAILY_CALLS', 2000)),
  aiDailyUsd: amount('AI_DAILY_USD', 0.5),
  /** auto | claude | cloudflare | local | extract */
  engine: text('AI_ENGINE') ?? 'auto',
  /** Whether new accounts can be made. Closed in production until SIGNUPS_OPEN=true; existing accounts always work. */
  signupsOpen: text('SIGNUPS_OPEN') ? text('SIGNUPS_OPEN') === 'true' : !isProduction,
  stripeSecretKey: text('STRIPE_SECRET_KEY'),
  stripeWebhookSecret: text('STRIPE_WEBHOOK_SECRET'),
  /** The test login gives anyone access to the demo account, so it can never be on in production. */
  testLogin: !isProduction && text('TEST_LOGIN') !== 'false',
  /** Only set behind a reverse proxy that overwrites X-Forwarded-For, as Vercel does. */
  trustProxy: onVercel || text('TRUST_PROXY') === 'true',
  smtpUrl: text('SMTP_URL'),
  mailFrom: text('MAIL_FROM') ?? 'MartinGPT <hej@martingpt.example>',
  browserPath: text('BROWSER_PATH'),
  /** Most pages read per site, whatever the plan allows. A site must be read well within one run on Vercel. */
  maxPages: amount('MAX_PAGES', onVercel ? 40 : 500),
  /** Opens /api/cron/maintenance. Without it the address is closed. */
  cronSecret: text('CRON_SECRET'),
} as const;
