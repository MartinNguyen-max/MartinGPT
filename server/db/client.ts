import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from '../config.ts';

export type Row = Record<string, unknown>;

export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(run: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const schema = () => readFileSync(path.join(ROOT, 'server/db/schema.sql'), 'utf8');

/** PGlite is real Postgres compiled to WebAssembly, so the SQL is the same as on Supabase. */
export async function openPglite(dir?: string): Promise<Db> {
  const [{ PGlite }, { vector }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('@electric-sql/pglite-pgvector'),
  ]);
  if (dir) mkdirSync(path.dirname(dir), { recursive: true });
  const pg = await PGlite.create({ ...(dir ? { dataDir: dir } : {}), extensions: { vector } });
  await pg.exec(schema());

  type Executor = { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };
  const wrap = (executor: Executor): Db => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await executor.query<T>(sql, params)).rows,
    transaction: (run) => pg.transaction((tx) => run(wrap(tx as Executor))),
    close: () => pg.close(),
  });
  return wrap(pg as Executor);
}

export async function openPostgres(url: string, max = 5): Promise<Db> {
  const { default: postgres } = await import('postgres');
  // prepare: false is required by Supabase's transaction pooler.
  const sql = postgres(url, { prepare: false, max, onnotice: () => undefined });
  await sql.unsafe(schema());

  type Executor = Pick<typeof sql, 'unsafe'>;
  const wrap = (executor: Executor): Db => ({
    query: async <T>(text: string, params: unknown[] = []) =>
      [...(await executor.unsafe(text, params as never[]))] as T[],
    transaction: async (run) => (await sql.begin((tx) => run(wrap(tx as unknown as Executor)))) as never,
    close: () => sql.end(),
  });
  return wrap(sql);
}

export function openDb(): Promise<Db> {
  return config.databaseUrl ? openPostgres(config.databaseUrl) : openPglite(path.join(config.dataDir, 'pg'));
}
