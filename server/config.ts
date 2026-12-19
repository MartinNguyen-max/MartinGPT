import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const text = (name: string) => process.env[name]?.trim() || undefined;
const isProduction = process.env.NODE_ENV === 'production';

export const config = {
  isProduction,
  port: Number(text('PORT') ?? 8787),
  publicUrl: (text('PUBLIC_URL') ?? `http://localhost:${text('PORT') ?? 8787}`).replace(/\/$/, ''),
  databaseUrl: text('DATABASE_URL'),
  dataDir: path.resolve(ROOT, text('DATA_DIR') ?? 'data'),
  modelsDir: path.join(ROOT, 'models'),
  anthropicKey: text('ANTHROPIC_API_KEY'),
  claudeModel: text('CLAUDE_MODEL') ?? 'claude-haiku-5-5',
  localModel: text('LOCAL_MODEL') ?? 'qwen3.5-2b.gguf',
  /** auto | claude | local | extract */
  engine: text('AI_ENGINE') ?? 'auto',
  stripeSecretKey: text('STRIPE_SECRET_KEY'),
  stripeWebhookSecret: text('STRIPE_WEBHOOK_SECRET'),
  /** The test login gives anyone access to the demo account, so it can never be on in production. */
  testLogin: !isProduction && text('TEST_LOGIN') !== 'false',
  /** Only set behind a reverse proxy that overwrites X-Forwarded-For. */
  trustProxy: text('TRUST_PROXY') === 'true',
  smtpUrl: text('SMTP_URL'),
  mailFrom: text('MAIL_FROM') ?? 'MartinGPT <hej@martingpt.example>',
  browserPath: text('BROWSER_PATH'),
} as const;
