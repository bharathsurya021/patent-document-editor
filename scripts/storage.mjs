/** File storage for the scripts: the same places and settings as in src/server/files/. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** An unset value in a .env file arrives as an empty string. */
const setting = (name) => process.env[name]?.trim() || undefined;

export const appFolder = () => resolve(setting('DOCUMENTS_DIR') ?? 'data');

export function fileStorage() {
  const bucket = setting('S3_BUCKET');
  return bucket ? s3Storage(bucket) : folderStorage(appFolder());
}

function folderStorage(root) {
  return {
    async put(key, bytes) {
      const path = join(root, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    },
    get: (key) => readFile(join(root, key)),
  };
}

function s3Storage(Bucket) {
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
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const send = async (what, command) => {
    try {
      return await client.send(command, { abortSignal: AbortSignal.timeout(60_000) });
    } catch (error) {
      // Not its message: S3 repeats the access key in some of them.
      const reason = [error.name, error.code, error.$metadata?.httpStatusCode].filter(Boolean).join(' ');
      throw new Error(`S3 could not ${what} a file: ${reason}. Check the permissions of the key, then run this again.`);
    }
  };
  return {
    async put(key, Body, ContentType) {
      await send('store', new PutObjectCommand({ Bucket, Key: `${prefix}/${key}`, Body, ContentType }));
    },
    async get(key) {
      const { Body } = await send('read', new GetObjectCommand({ Bucket, Key: `${prefix}/${key}` }));
      return Body.transformToByteArray();
    },
  };
}
