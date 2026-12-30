import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import type { Database } from '@/server/db';

const MIGRATIONS = new URL('../../migrations/', import.meta.url);

/** Postgres in memory, with the tables of the real migrations. */
export async function memoryDatabase(): Promise<Database> {
  const db = await PGlite.create();
  for (const name of (await readdir(MIGRATIONS)).sort()) await db.exec(await readFile(new URL(name, MIGRATIONS), 'utf8'));
  return {
    query: (text, values) => db.query(text, values),
    transaction: (task) => db.transaction((transaction) => task({ query: (text, values) => transaction.query(text, values) })),
  };
}
