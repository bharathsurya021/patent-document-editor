import 'server-only';
import { Pool, type PoolClient } from 'pg';

export interface Queryable {
  query<Row>(text: string, values?: unknown[]): Promise<{ rows: Row[] }>;
}

export interface Database extends Queryable {
  /** Commits when `task` resolves, undoes everything when it rejects. */
  transaction<T>(task: (transaction: Queryable) => Promise<T>): Promise<T>;
}

/** One pool per process. In development the module reloads but the connections must not pile up. */
const shared = globalThis as { databasePool?: Pool };

export function databasePool(): Pool {
  if (!shared.databasePool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set. Add it to .env, see .env.example.');
    shared.databasePool = new Pool({ connectionString });
    // Without a listener, a connection lost while idle would end the process.
    shared.databasePool.on('error', (error) => console.error('[database] idle connection lost:', error.message));
  }
  return shared.databasePool;
}

export function database(): Database {
  const pool = databasePool();
  return { ...queryable(pool), transaction: (task) => inTransaction(pool, task) };
}

function queryable(source: Pool | PoolClient): Queryable {
  return {
    async query<Row>(text: string, values?: unknown[]) {
      return { rows: (await source.query(text, values)).rows as Row[] };
    },
  };
}

async function inTransaction<T>(pool: Pool, task: (transaction: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let failure: Error | undefined;
  try {
    await client.query('begin');
    const result = await task(queryable(client));
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch((cause: Error) => {
      failure = cause;
    });
    throw error;
  } finally {
    // A connection that could not roll back is closed, not reused.
    client.release(failure);
  }
}
