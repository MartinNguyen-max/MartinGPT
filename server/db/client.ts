import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { attachDatabasePool } from '@vercel/functions';
import { config, ROOT } from '../config.ts';

export type Row = Record<string, unknown>;

export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(run: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const schema = () => readFileSync(path.join(ROOT, 'server/db/schema.sql'), 'utf8');

/**
 * Runs the schema once per version. Serverless instances start all the time, and the schema locks
 * every table while it runs. Each version is remembered, so an old deployment never runs its own again.
 */
async function migrate(db: Db, run: (tx: Db, sql: string) => Promise<unknown>): Promise<void> {
  const sql = schema();
  const version = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
  const applied = async (on: Db) => {
    const [known] = await on.query<{ found: boolean }>("select to_regclass('public.schema_versions') is not null as found");
    return known!.found && (await on.query('select 1 from schema_versions where version = $1', [version])).length > 0;
  };
  if (await applied(db)) return;
  await db.transaction(async (tx) => {
    // Two instances may start at once: the second waits here and then finds the work done.
    await tx.query('select pg_advisory_xact_lock(724001)');
    if (await applied(tx)) return;
    await run(tx, sql);
    await tx.query('insert into schema_versions (version) values ($1)', [version]);
  });
}

/** PGlite is real Postgres compiled to WebAssembly, so the SQL is the same as on Neon. */
export async function openPglite(dir?: string): Promise<Db> {
  const [{ PGlite }, { vector }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('@electric-sql/pglite-pgvector'),
  ]);
  if (dir) mkdirSync(path.dirname(dir), { recursive: true });
  const pg = await PGlite.create({ ...(dir ? { dataDir: dir } : {}), extensions: { vector } });

  type Executor = { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>; exec(sql: string): Promise<unknown> };
  type PgliteDb = Db & Pick<Executor, 'exec'>;
  const wrap = (executor: Executor): PgliteDb => ({
    exec: (sql) => executor.exec(sql),
    query: async <T>(sql: string, params: unknown[] = []) => (await executor.query<T>(sql, params)).rows,
    transaction: (run) => pg.transaction((tx) => run(wrap(tx as Executor))),
    close: () => pg.close(),
  });
  const db = wrap(pg as Executor);
  // Several statements at once need exec(), and it must run inside the transaction that holds the lock.
  await migrate(db, (tx, sql) => (tx as PgliteDb).exec(sql));
  return db;
}

/** The driver's "require" encrypts but accepts any certificate. Neon's is publicly trusted, so there it is checked. */
export function sslFor(url: string): { ssl?: 'require' | 'verify-full' } {
  const { hostname } = new URL(url);
  if (['localhost', '127.0.0.1'].includes(hostname)) return {};
  return { ssl: hostname.endsWith('.neon.tech') ? 'verify-full' : 'require' };
}

export async function openPostgres(url: string, max = 5): Promise<Db> {
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, {
    // Neon's pooler (PgBouncer) gives each transaction any free connection, so nothing may be remembered on one.
    prepare: false,
    max,
    // Shorter on Vercel, where the instance has to stay awake until its connections are closed.
    idle_timeout: config.onVercel ? 5 : 20,
    connect_timeout: 15,
    onnotice: () => undefined,
    ...sslFor(url),
  });
  // Closes idle connections before Vercel freezes the instance; a frozen one would leave them hanging.
  if (config.onVercel) attachDatabasePool(sql);

  type Executor = Pick<typeof sql, 'unsafe'>;
  const wrap = (executor: Executor): Db => ({
    query: async <T>(text: string, params: unknown[] = []) =>
      [...(await executor.unsafe(text, params as never[]))] as T[],
    transaction: async (run) => (await sql.begin((tx) => run(wrap(tx as unknown as Executor)))) as never,
    close: () => sql.end(),
  });
  const db = wrap(sql);
  try {
    // Without parameters, several statements may be sent at once.
    await migrate(db, (tx, text) => tx.query(text));
  } catch (error) {
    await sql.end({ timeout: 1 }).catch(() => undefined);
    throw error;
  }
  return db;
}

export function openDb(): Promise<Db> {
  if (config.onVercel && !config.databaseUrl) return Promise.reject(new Error('DATABASE_URL is missing. On Vercel the database must be Neon.'));
  return config.databaseUrl ? openPostgres(config.databaseUrl) : openPglite(path.join(config.dataDir, 'pg'));
}

/** Connects at the first query, so pages without data don't wait for the database. A failed start is tried again. */
export function lazyDb(open: () => Promise<Db> = openDb): Db {
  let opening: Promise<Db> | undefined;
  const ready = () =>
    (opening ??= open().catch((error: unknown) => {
      opening = undefined;
      throw error;
    }));
  return {
    query: async (sql, params) => (await ready()).query(sql, params),
    transaction: async (run) => (await ready()).transaction(run),
    close: async () => void (await (await opening)?.close()),
  };
}
