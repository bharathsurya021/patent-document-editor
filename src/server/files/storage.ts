import 'server-only';
import { resolve } from 'node:path';
import { folderStorage } from './folderStorage';
import { s3Storage, type S3Settings } from './s3Storage';

export interface FileStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Null when there is nothing under `key`. */
  get(key: string): Promise<Uint8Array | null>;
  /** Does nothing when there is nothing under `key`. */
  delete(key: string): Promise<void>;
}

let storage: FileStorage | undefined;

/** Whether files go to S3, and not to a folder on this computer. */
export const usesS3 = (): boolean => setting('S3_BUCKET') !== undefined;

/** S3 when S3_BUCKET is set, otherwise a folder on this computer. */
export function fileStorage(): FileStorage {
  return (storage ??= createStorage());
}

function createStorage(): FileStorage {
  const bucket = setting('S3_BUCKET');
  if (bucket) return s3Storage(s3Settings(bucket));
  return folderStorage(resolve(/* turbopackIgnore: true */ setting('DOCUMENTS_DIR') ?? 'data'));
}

function s3Settings(bucket: string): S3Settings {
  const prefix = required('S3_PREFIX', 'for example "dev" or "prod", so that they never share files');
  if (!/^[A-Za-z0-9_-]+$/.test(prefix)) throw new Error('S3_PREFIX may only contain letters, digits, "-" and "_".');
  const endpoint = setting('S3_ENDPOINT');
  if (endpoint && !(/^https?:\/\//.test(endpoint) && URL.canParse(endpoint))) {
    throw new Error('S3_ENDPOINT must be a complete http:// or https:// address.');
  }
  const region = required('S3_REGION', 'the region of the bucket, for example "eu-central-1"');
  return { bucket, prefix, region, endpoint, credentials: credentials() };
}

/** Undefined leaves it to the AWS SDK to find them, for example from the role of the server. */
function credentials(): S3Settings['credentials'] {
  const accessKeyId = setting('S3_ACCESS_KEY_ID');
  const secretAccessKey = setting('S3_SECRET_ACCESS_KEY');
  if (accessKeyId && secretAccessKey) return { accessKeyId, secretAccessKey };
  if (accessKeyId || secretAccessKey) {
    throw new Error('Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither.');
  }
  return undefined;
}

function required(name: string, meaning: string): string {
  const value = setting(name);
  if (!value) throw new Error(`${name} is required when S3_BUCKET is set: ${meaning}.`);
  return value;
}

/** An unset value in a .env file arrives as an empty string. */
function setting(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}
