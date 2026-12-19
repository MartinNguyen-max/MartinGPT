import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openPostgres, type Db } from '../server/db/client.ts';

/**
 * The driver used for Supabase, talking the real wire protocol to a local database.
 * The test server crashes on vector parameters, so those are only covered by api.test.ts (without a network).
 */
describe('Postgres over the network', () => {
  let server: PGLiteSocketServer;
  let db: Db;
  beforeAll(async () => {
    const pg = await PGlite.create({ extensions: { vector } });
    server = new PGLiteSocketServer({ db: pg, port: 54391, host: '127.0.0.1', maxConnections: 10 });
    await server.start();
    db = await openPostgres('postgres://postgres:postgres@127.0.0.1:54391/postgres?sslmode=disable', 1);
  });
  afterAll(async () => {
    await db?.close();
    await server?.stop();
  });

  it('creates the schema and can run it again', async () => {
    const [row] = await db.query<{ count: number }>("select count(*)::int as count from information_schema.tables where table_schema = 'public'");
    expect(row!.count).toBeGreaterThanOrEqual(10);
  });
  it('handles json, dates, Danish search and rollbacks', async () => {
    const [bot] = await db.query<{ id: string; suggestions: string[]; created_at: Date }>(
      "insert into bots (site_key, url, host, name, company, welcome, suggestions) values ('k', 'u', 'h', 'n', 'c', 'w', $1::text::jsonb) returning *",
      [JSON.stringify(['Hvornår har I åbent?'])],
    );
    expect(bot!.suggestions).toEqual(['Hvornår har I åbent?']);
    expect(bot!.created_at).toBeInstanceOf(Date);
    const found = await db.query("select 1 where to_tsvector('danish', $1) @@ to_tsquery('danish', $2)", ['Priser på klip', 'pris']);
    expect(found).toHaveLength(1);

    await expect(db.transaction(async (tx) => {
      await tx.query('delete from bots where id = $1', [bot!.id]);
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await db.query('select 1 from bots')).toHaveLength(1);
  });
});
