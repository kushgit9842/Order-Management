// One tiny interface over two Postgres drivers:
//   - Neon / any Postgres via `pg` when DATABASE_URL is set (production)
//   - PGlite (real Postgres in WASM) for local development and tests
// Both expose: query(sql, params) -> { rows }, tx(fn), close().
import { readdirSync, readFileSync } from 'node:fs';

export async function openDb({ url, dataDir } = {}) {
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on('error', error => console.error('Idle database connection failed', error.code ?? error.name));
    return {
      kind: 'pg',
      query: (sql, params = []) => pool.query(sql, params),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn({ query: (sql, params = []) => client.query(sql, params) });
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite(dataDir);
  await lite.waitReady;
  return {
    kind: 'pglite',
    query: (sql, params = []) => lite.query(sql, params),
    tx: fn => lite.transaction(t => fn({ query: (sql, params = []) => t.query(sql, params) })),
    close: () => lite.close(),
  };
}

export async function migrate(db, dir = new URL('../migrations/', import.meta.url)) {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map(row => row.name));
  const files = readdirSync(dir).filter(name => name.endsWith('.sql')).sort();
  const applied = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(new URL(file, dir), 'utf8');
    await db.tx(async t => {
      // Split on statement boundaries so both drivers accept multi-statement files.
      for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean)) await t.query(statement);
      await t.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
    });
    applied.push(file);
  }
  return applied;
}
