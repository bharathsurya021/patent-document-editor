/**
 * Copies documents that earlier versions of this app kept as files into an account:
 *   node scripts/import-files.mjs person@example.com [folder]
 * The files stay as they are. Can be run again: documents that are already there are skipped.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import nextEnv from '@next/env';
import pg from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** For example `20261230T201530123Z-auto.json`. A conflict adds its browser tab. */
const VERSION_FILE =
  /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z-(auto|restored|conflict|named)(?:-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?\.json$/;
const PICTURE_FILE = /^([0-9a-f]{64})\.(png|jpg|gif|webp|bmp|avif|svg)$/;
const PICTURE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', { info() {}, error: console.error });
const appFolder = resolve(setting('DOCUMENTS_DIR') ?? 'data');

try {
  const [email, folder] = process.argv.slice(2);
  if (!email) throw new Error('Name the account: node scripts/import-files.mjs person@example.com [folder]');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Add it to .env, see .env.example.');
  await importFolder(email, folder ? resolve(folder) : appFolder);
} catch (error) {
  // Connection errors to several addresses have no message of their own.
  console.error(`The import stopped: ${error.message || error.errors?.[0]?.message || error.code}`);
  process.exitCode = 1;
}

async function importFolder(email, folder) {
  if (!existsSync(folder)) throw new Error(`There is no folder ${folder}.`);
  // First, so that wrong settings stop the import before it begins.
  const storePicture = pictureStorage();
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const userId = await findUser(client, email);
    const documents = await importDocuments(client, userId, join(folder, 'documents'));
    const pictures = await importPictures(storePicture, userId, join(folder, 'images'));
    console.log(
      `Imported ${documents.imported} documents and ${pictures.imported} pictures from ${folder} for ${email}. ` +
        `Skipped ${documents.skipped} documents that were already there. Damaged files: ${documents.damaged + pictures.damaged}.`,
    );
  } finally {
    await client.end();
  }
}

async function findUser(client, email) {
  const { rows } = await client.query('select id from "user" where email = $1', [email.trim().toLowerCase()]);
  if (!rows[0]) throw new Error(`There is no account for ${email}. Sign up in the app first.`);
  return rows[0].id;
}

async function importDocuments(client, userId, folder) {
  const count = { imported: 0, skipped: 0, damaged: 0 };
  for (const id of (await names(folder)).filter((name) => UUID.test(name))) {
    let document;
    try {
      document = await readDocument(join(folder, id), id);
    } catch (error) {
      reportDamaged(count, join(folder, id, 'document.json'), error);
      continue;
    }
    const versions = await readVersions(join(folder, id, 'versions'), count);
    await client.query('begin');
    try {
      const isNew = await insertDocument(client, userId, document, versions);
      await client.query('commit');
      count[isNew ? 'imported' : 'skipped'] += 1;
      if (!isNew) console.log(`Skipped "${document.title}" (${id}): ${await whereItIs(client, userId, id)}.`);
    } catch (error) {
      // Fails too when the connection is lost, which stops the import.
      await client.query('rollback');
      reportDamaged(count, join(folder, id), error);
    }
  }
  return count;
}

async function insertDocument(client, userId, { id, title, revision, snapshot, createdAt, updatedAt, deletedAt }, versions) {
  const { rows } = await client.query(
    `insert into documents (id, owner_id, title, revision, snapshot, created_at, updated_at, deleted_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing returning id`,
    [id, userId, title, revision, JSON.stringify(snapshot), createdAt, updatedAt, deletedAt],
  );
  if (!rows[0]) return false;
  for (const { kind, name, tab, savedAt, snapshot: text } of versions) {
    await client.query(
      `insert into document_versions (id, document_id, kind, name, tab, snapshot, saved_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), id, kind, name, tab, JSON.stringify(text), savedAt],
    );
  }
  return true;
}

async function whereItIs(client, userId, id) {
  const { rows } = await client.query('select owner_id from documents where id = $1', [id]);
  return rows[0]?.owner_id === userId ? 'already in this account' : 'already in another account';
}

async function readDocument(folder, id) {
  const data = await readJson(join(folder, 'document.json'));
  if (data.id !== id) throw new Error('its id is not the name of its folder');
  if (typeof data.title !== 'string') throw new Error('it has no title');
  if (!Number.isInteger(data.revision)) throw new Error('it has no revision');
  return {
    id,
    title: withoutNull(data.title),
    revision: data.revision,
    snapshot: snapshotOf(data.snapshot),
    createdAt: dateOf(data.createdAt),
    updatedAt: dateOf(data.updatedAt),
    deletedAt: data.deletedAt ? dateOf(data.deletedAt) : null,
  };
}

/** A damaged version is reported and left out. */
async function readVersions(folder, count) {
  const versions = [];
  for (const file of await names(folder)) {
    const match = VERSION_FILE.exec(file);
    if (!match) continue;
    const [, year, month, day, hour, minute, second, ms, kind, tab = null] = match;
    try {
      const data = await readJson(join(folder, file));
      const name = kind === 'named' && typeof data.name === 'string' ? withoutNull(data.name) : null;
      const savedAt = dateOf(`${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}Z`);
      versions.push({ kind, name, tab, savedAt, snapshot: snapshotOf(data) });
    } catch (error) {
      reportDamaged(count, join(folder, file), error);
    }
  }
  return versions;
}

/** Copies the pictures to where the app looks for those of this user. */
async function importPictures(storePicture, userId, folder) {
  const count = { imported: 0, damaged: 0 };
  for (const name of (await names(folder)).filter((file) => PICTURE_FILE.test(file))) {
    const [, hash, type] = PICTURE_FILE.exec(name);
    const bytes = await readFile(join(folder, name));
    if (createHash('sha256').update(bytes).digest('hex') !== hash) {
      reportDamaged(count, join(folder, name), new Error('its content does not match its name'));
      continue;
    }
    await storePicture(`images/${userId}/${name}`, bytes, PICTURE_TYPES[type]);
    count.imported += 1;
  }
  return count;
}

/** The same places and settings as in src/server/pictures/. */
function pictureStorage() {
  const Bucket = setting('S3_BUCKET');
  if (!Bucket) {
    return async (key, bytes) => {
      const path = join(appFolder, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    };
  }
  const [prefix, region, endpoint] = [setting('S3_PREFIX'), setting('S3_REGION'), setting('S3_ENDPOINT')];
  if (!prefix || !/^[A-Za-z0-9_-]+$/.test(prefix)) throw new Error('S3_PREFIX is missing or not valid, see .env.example.');
  if (!region) throw new Error('S3_REGION is missing, see .env.example.');
  const [accessKeyId, secretAccessKey] = [setting('S3_ACCESS_KEY_ID'), setting('S3_SECRET_ACCESS_KEY')];
  if (!accessKeyId !== !secretAccessKey) throw new Error('Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither.');
  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle: endpoint !== undefined,
    credentials: accessKeyId ? { accessKeyId, secretAccessKey } : undefined,
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  return async (key, bytes, ContentType) => {
    try {
      await client.send(new PutObjectCommand({ Bucket, Key: `${prefix}/${key}`, Body: bytes, ContentType }), {
        abortSignal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      // Not its message: S3 repeats the access key in some of them.
      const reason = [error.name, error.code, error.$metadata?.httpStatusCode].filter(Boolean).join(' ');
      throw new Error(`S3 could not store a picture: ${reason}. Run the import again to continue.`);
    }
  };
}

/** An unset value in a .env file arrives as an empty string. */
function setting(name) {
  return process.env[name]?.trim() || undefined;
}

function reportDamaged(count, path, error) {
  count.damaged += 1;
  console.error(`Not imported: ${path} (${error.message})`);
}

async function readJson(path) {
  const data = JSON.parse(await readFile(path, 'utf8'));
  if (!data || typeof data !== 'object') throw new Error('it is not a document');
  return data;
}

function snapshotOf(value) {
  const { doc, suggestions } = value ?? {};
  if (doc?.type !== 'doc' || !Array.isArray(suggestions)) throw new Error('it has no text');
  return { doc, suggestions };
}

function dateOf(value) {
  const date = new Date(value);
  if (typeof value !== 'string' || Number.isNaN(date.getTime())) throw new Error('it has no valid date');
  return date.toISOString();
}

/** Postgres cannot store U+0000 in text. */
function withoutNull(value) {
  return value.replaceAll('\0', '');
}

async function names(folder) {
  try {
    return await readdir(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
