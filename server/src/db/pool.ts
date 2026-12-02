import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { config } from '../config.js';

// DATE e TIME voltam como string (sem conversão de fuso pelo driver)
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(1083, (v) => v); // time

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: config.serverless ? 3 : 10,
  idleTimeoutMillis: config.serverless ? 10_000 : 30_000,
  // evita ficar pendurado em conexões mortas (função congelada/retomada na Vercel)
  connectionTimeoutMillis: 10_000,
  query_timeout: 20_000,
  keepAlive: true,
});
// na Vercel, libera as conexões ociosas antes de a função ser suspensa
if (config.serverless) {
  try { attachDatabasePool(pool); } catch { /* ambiente sem suporte */ }
}

pool.on('error', (err) => console.error('[db] erro inesperado no pool', err));

export type Queryable = pg.Pool | pg.PoolClient;

export async function query<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = [], db: Queryable = pool) {
  return db.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
