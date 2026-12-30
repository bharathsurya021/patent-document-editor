/** Brings the database up to date: runs each file in migrations/ once, in order. */
import { readdir, readFile } from 'node:fs/promises';
import nextEnv from '@next/env';
import pg from 'pg';
import { fileStorage } from './storage.mjs';

const FOLDER = new URL('../migrations/', import.meta.url);
/** Any fixed number: keeps two servers that start together from migrating at once. */
const LOCK = 7_042_026;

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', { info() {}, error: console.error });

try {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Add it to .env, see .env.example.');
  await migrate(process.env.DATABASE_URL);
} catch (error) {
  // Connection errors to several addresses have no message of their own.
  console.error(`The database could not be prepared: ${error.message || error.errors?.[0]?.message || error.code}`);
  process.exitCode = 1;
}

async function migrate(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK]);
    await client.query('create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await client.query('select name from migrations')).rows.map(({ name }) => name));
    for (const name of (await readdir(FOLDER)).filter((file) => /\.(sql|mjs)$/.test(file)).sort()) {
      if (done.has(name)) continue;
      await client.query('begin');
      if (name.endsWith('.sql')) await client.query(await readFile(new URL(name, FOLDER), 'utf8'));
      else await (await import(new URL(name, FOLDER).href)).up(client, fileStorage);
      await client.query('insert into migrations (name) values ($1)', [name]);
      await client.query('commit');
      console.log(`Database: applied ${name}`);
    }
  } finally {
    // Also rolls back a migration that failed, and releases the lock.
    await client.end();
  }
}
