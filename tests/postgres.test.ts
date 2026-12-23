import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openPostgres, sslFor, type Db } from '../server/db/client.ts';

/**
 * The driver used for Neon, talking the real wire protocol to a local database.
 * The test server crashes on vector parameters, so those are only covered by api.test.ts (without a network).
 */
describe('Neon', () => {
  const url = 'postgresql://ejer:kode@ep-proeve-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
  it('gets an address from the console as it is', async () => {
    const sql = postgres(url, { prepare: false, ...sslFor(url) });
    expect(sql.options).toMatchObject({ database: 'neondb', user: 'ejer', ssl: 'verify-full', channel_binding: 'require', prepare: false });
    // PgBouncer turns away a connection with settings it doesn't know.
    expect(Object.keys(sql.options.connection)).toEqual(['application_name']);
    await sql.end();
  });
  it('checks the certificate on Neon and encrypts everywhere but locally', () => {
    expect(sslFor('postgres://a:b@db.example.com/x')).toEqual({ ssl: 'require' });
    expect(sslFor('postgres://a:b@neon.tech.example.com/x')).toEqual({ ssl: 'require' });
    expect(sslFor('postgres://a:b@localhost/x')).toEqual({});
  });
  it('uses nothing that a pooled connection forgets', () => {
    const sql = readFileSync('server/db/schema.sql', 'utf8').replace(/--.*$/gm, '');
    expect(sql).not.toMatch(/^\s*(set|reset|listen|prepare|load)\s/im);
    expect(sql).not.toMatch(/temp(orary)?\s+table|pg_advisory_lock|concurrently/i);
  });
});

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
