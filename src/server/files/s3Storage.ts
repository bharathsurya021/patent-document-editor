import 'server-only';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { FileStorage } from './storage';

export interface S3Settings {
  bucket: string;
  prefix: string;
  region: string;
  /** Only for services other than AWS. */
  endpoint?: string;
  credentials?: { accessKeyId: string; secretAccessKey: string };
}

const CONNECTION_TIMEOUT = 3_000;
/** For a whole upload or download, repeated attempts included. */
const TOTAL_TIMEOUT = 60_000;

export function s3Storage(settings: S3Settings, timeout = TOTAL_TIMEOUT): FileStorage {
  const { bucket, prefix, region, endpoint, credentials } = settings;
  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle: endpoint !== undefined,
    credentials,
    requestHandler: { connectionTimeout: CONNECTION_TIMEOUT },
    // Not every S3-compatible service knows the newer checksums. The signature already covers what is uploaded.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const object = (key: string) => ({ Bucket: bucket, Key: `${prefix}/${key}` });

  return {
    async put(key, bytes, contentType) {
      try {
        await client.send(new PutObjectCommand({ ...object(key), Body: bytes, ContentType: contentType }), {
          abortSignal: AbortSignal.timeout(timeout),
        });
      } catch (error) {
        throw new Error(`S3 could not store a file: ${reason(error)}`);
      }
    },
    async get(key) {
      try {
        const { Body } = await client.send(new GetObjectCommand(object(key)), { abortSignal: AbortSignal.timeout(timeout) });
        if (!Body) throw new Error('S3 answered without a body.');
        return await Body.transformToByteArray();
      } catch (error) {
        if (isMissing(error)) return null;
        if (isDenied(error)) {
          // S3 answers this for a missing file too, unless the key may list the bucket.
          console.error(`[files] S3 denied reading ${prefix}/${key}: it is missing, or s3:GetObject is not allowed.`);
          return null;
        }
        throw new Error(`S3 could not read a file: ${reason(error)}`);
      }
    },
    async delete(key) {
      try {
        await client.send(new DeleteObjectCommand(object(key)), { abortSignal: AbortSignal.timeout(timeout) });
      } catch (error) {
        throw new Error(`S3 could not delete a file: ${reason(error)}`);
      }
    },
  };
}

interface S3Error {
  name?: string;
  code?: string;
  $metadata?: { httpStatusCode?: number };
}

const isMissing = (error: unknown) => status(error) === 404 && (error as S3Error).name !== 'NoSuchBucket';
const isDenied = (error: unknown) => status(error) === 403 && (error as S3Error).name === 'AccessDenied';
const status = (error: unknown) => (error as S3Error).$metadata?.httpStatusCode;

/** Never the error itself: S3 repeats the access key and the signed request in some of them. */
function reason(error: unknown): string {
  const { name, code } = error as S3Error;
  return [name, code, status(error)].filter(Boolean).join(' ');
}
