import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { folderStorage } from '@/server/files/folderStorage';
import { s3Storage } from '@/server/files/s3Storage';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 13, 10]);
const PNG_NAME = `${createHash('sha256').update(PNG).digest('hex')}.png`;
const SECRET = 'dummy-secret';
const KEY_ID = 'DUMMYKEYID';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'pictures-'));
  // Nothing of this computer's own AWS setup may reach the tests.
  for (const name of Object.keys(process.env)) if (/^(AWS|S3)_/.test(name)) vi.stubEnv(name, undefined);
  vi.stubEnv('AWS_EC2_METADATA_DISABLED', 'true');
  vi.stubEnv('AWS_SHARED_CREDENTIALS_FILE', join(root, 'no-credentials'));
  vi.stubEnv('AWS_CONFIG_FILE', join(root, 'no-config'));
  vi.stubEnv('DOCUMENTS_DIR', root);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(root, { recursive: true });
});

/** The settings are read once per process, so every test needs the module anew. */
async function pictures(env: Record<string, string> = {}) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
  return import('@/server/pictures/pictures');
}

describe('pictures in a folder', () => {
  it('stores a picture once per user, under its hash', async () => {
    const { addPicture, readPicture } = await pictures({ S3_BUCKET: '', S3_PREFIX: '', S3_REGION: '' });
    expect(await addPicture('ann', PNG, 'png')).toBe(PNG_NAME);
    expect(await addPicture('ann', PNG, 'png')).toBe(PNG_NAME);
    expect(new Uint8Array((await readPicture('ann', PNG_NAME))!)).toEqual(PNG);
    expect(await readdir(join(root, 'images', 'ann'))).toEqual([PNG_NAME]);
  });

  it("does not show another user's picture", async () => {
    const { addPicture, readPicture } = await pictures();
    await addPicture('ann', PNG, 'png');
    expect(await readPicture('bob', PNG_NAME)).toBeNull();
  });

  it('refuses names, types and owners that could lead elsewhere', async () => {
    const { addPicture, readPicture } = await pictures();
    await addPicture('ann', PNG, 'png');
    for (const name of ['', `../ann/${PNG_NAME}`, `${PNG_NAME}\n`, PNG_NAME.replace('png', 'exe'), PNG_NAME.toUpperCase()]) {
      expect(await readPicture('ann', name)).toBeNull();
    }
    await expect(addPicture('ann', PNG, 'png/../x')).rejects.toThrow('Unknown picture type');
    for (const owner of ['', '.', '..', 'bob/../ann', 'bob\\..\\ann', 'ann\n']) {
      await expect(addPicture(owner, PNG, 'png')).rejects.toThrow('Invalid owner id');
      await expect(readPicture(owner, PNG_NAME)).rejects.toThrow('Invalid owner id');
    }
  });
});

describe('pictures in S3', () => {
  interface Received {
    method?: string;
    url?: string;
    headers: IncomingHttpHeaders;
  }
  let server: Server;
  let requests: Received[];
  let stored: Map<string, { bytes: Buffer; type?: string }>;
  let failure: { status: number; code: string } | null;
  let env: Record<string, string>;

  beforeEach(async () => {
    requests = [];
    stored = new Map();
    failure = null;
    server = createServer(async (request, response) => {
      const { method, url = '', headers } = request;
      requests.push({ method, url, headers });
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const refuse = (status: number, code: string) =>
        response
          .writeHead(status, { 'content-type': 'application/xml' })
          .end(`<Error><Code>${code}</Code><Message>${KEY_ID}</Message><AWSAccessKeyId>${KEY_ID}</AWSAccessKeyId></Error>`);
      const path = url.split('?')[0];
      if (failure) return refuse(failure.status, failure.code);
      if (method === 'PUT') {
        stored.set(path, { bytes: Buffer.concat(chunks), type: headers['content-type'] });
        return response.end();
      }
      if (method === 'DELETE') {
        stored.delete(path);
        return response.writeHead(204).end();
      }
      const found = stored.get(path);
      if (!found) return refuse(404, 'NoSuchKey');
      return response.writeHead(200, { 'content-type': found.type }).end(found.bytes);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    env = {
      S3_BUCKET: 'bucket',
      S3_PREFIX: 'dev',
      S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      S3_REGION: 'eu-central-1',
      S3_ACCESS_KEY_ID: KEY_ID,
      S3_SECRET_ACCESS_KEY: SECRET,
    };
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('stores the bytes unchanged under prefix and user, with their type', async () => {
    const { addPicture, readPicture } = await pictures(env);
    expect(await addPicture('ann', PNG, 'png')).toBe(PNG_NAME);
    const path = `/bucket/dev/images/ann/${PNG_NAME}`;
    expect(stored.get(path)).toEqual({ bytes: Buffer.from(PNG), type: 'image/png' });
    expect(requests[0]).toMatchObject({ method: 'PUT', headers: { 'content-length': `${PNG.length}` } });
    expect(requests[0].headers.authorization).toContain(`Credential=${KEY_ID}/`);
    expect(await readPicture('ann', PNG_NAME)).toEqual(PNG);
    expect(requests[1].method).toBe('GET');
    expect(requests[1].url?.split('?')[0]).toBe(path);
    expect(await readdir(root)).toEqual([]);
  });

  it.each(['S3', 'a folder'])('deletes a file in %s, also when it is already gone', async (place) => {
    const settings = { bucket: 'bucket', prefix: 'dev', region: 'x', endpoint: env.S3_ENDPOINT };
    const credentials = { accessKeyId: KEY_ID, secretAccessKey: SECRET };
    const storage = place === 'S3' ? s3Storage({ ...settings, credentials }) : folderStorage(root);
    await storage.put('documents/a.json', PNG, 'application/json');
    await storage.delete('documents/a.json');
    expect(await storage.get('documents/a.json')).toBeNull();
    await storage.delete('documents/a.json');
  });

  it('stores a large picture unchanged', async () => {
    const { addPicture, readPicture } = await pictures(env);
    const large = new Uint8Array(5_000_000).map((_, index) => index % 251);
    const name = await addPicture('ann', large, 'jpg');
    expect(Buffer.compare((await readPicture('ann', name))!, large)).toBe(0);
  });

  it("does not show another user's picture, or one of another prefix", async () => {
    await (await pictures(env)).addPicture('ann', PNG, 'png');
    expect(await (await pictures(env)).readPicture('bob', PNG_NAME)).toBeNull();
    expect(await (await pictures({ ...env, S3_PREFIX: 'prod' })).readPicture('ann', PNG_NAME)).toBeNull();
  });

  it('logs a denied read, which can also mean a missing picture', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { addPicture, readPicture } = await pictures(env);
    failure = { status: 403, code: 'AccessDenied' };
    expect(await readPicture('ann', PNG_NAME)).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('s3:GetObject'));
    await expect(addPicture('ann', PNG, 'png')).rejects.toThrow('S3 could not store a file: AccessDenied 403');
  });

  it.each([
    [500, 'InternalError'],
    [403, 'InvalidAccessKeyId'],
    [404, 'NoSuchBucket'],
  ])('fails on %i %s without repeating the credentials', async (status, code) => {
    const { readPicture } = await pictures(env);
    failure = { status, code };
    const error = await readPicture('ann', PNG_NAME).catch((cause: Error) => cause);
    expect(error).toEqual(new Error(`S3 could not read a file: ${code} ${status}`));
    expect(Object.keys(error!)).toEqual([]);
  });

  it.each([
    ['before answering', false],
    ['in the middle of a picture', true],
  ])('gives up on a server that stalls %s', async (_, answers) => {
    server.removeAllListeners('request');
    server.on('request', (_request, response) => {
      if (answers) response.writeHead(200, { 'content-length': '100' }).write('part');
    });
    const storage = s3Storage(
      {
        bucket: 'bucket',
        prefix: 'dev',
        region: 'eu-central-1',
        endpoint: env.S3_ENDPOINT,
        credentials: { accessKeyId: KEY_ID, secretAccessKey: SECRET },
      },
      200,
    );
    await expect(storage.get('images/ann/x.png')).rejects.toThrow('S3 could not read a file');
  });

  it.each([
    ['S3_PREFIX', '', 'S3_PREFIX is required'],
    ['S3_PREFIX', '  ', 'S3_PREFIX is required'],
    ['S3_PREFIX', '../prod', 'S3_PREFIX may only contain'],
    ['S3_REGION', '', 'S3_REGION is required'],
    ['S3_ENDPOINT', 'localhost:9000', 'S3_ENDPOINT must be'],
    ['S3_ACCESS_KEY_ID', '', 'Set both'],
    ['S3_SECRET_ACCESS_KEY', '', 'Set both'],
  ])('refuses %s="%s"', async (name, value, message) => {
    const { addPicture } = await pictures({ ...env, [name]: value });
    await expect(addPicture('ann', PNG, 'png')).rejects.toThrow(message);
    expect(requests).toEqual([]);
  });

  it("uses its own keys, not the computer's AWS ones", async () => {
    const { addPicture } = await pictures({
      ...env,
      AWS_ACCESS_KEY_ID: 'OTHERKEYID',
      AWS_SECRET_ACCESS_KEY: 'other-secret',
      AWS_SESSION_TOKEN: 'other-token',
      AWS_REGION: 'us-east-1',
    });
    await addPicture('ann', PNG, 'png');
    expect(requests[0].headers.authorization).toMatch(new RegExp(`Credential=${KEY_ID}/\\d+/eu-central-1/`));
    expect(requests[0].headers).not.toHaveProperty('x-amz-security-token');
  });

  it('leaves blank credentials to the SDK, which finds none here', async () => {
    const { addPicture } = await pictures({
      ...env,
      S3_ACCESS_KEY_ID: '',
      S3_SECRET_ACCESS_KEY: '',
      AWS_SESSION_TOKEN: '',
      AWS_PROFILE: '',
    });
    await expect(addPicture('ann', PNG, 'png')).rejects.toThrow('S3 could not store a file: CredentialsProviderError');
    expect(requests).toEqual([]);
  });
});
