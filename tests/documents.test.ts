import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorSnapshot } from '@/editor';
import { imageType } from '@/server/documents/imageType';
import { DocumentStore } from '@/server/documents/store';
import { expired, parseVersionId, versionId } from '@/server/documents/versions';
import { isLocalRequest } from '@/server/local';

const MINUTE = 60_000;
const TAB = '11111111-1111-4111-8111-111111111111';
const text = (...lines: string[]): EditorSnapshot => ({
  doc: { type: 'doc', content: lines.map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) },
  suggestions: [],
});

describe('DocumentStore', () => {
  let root: string;
  let time: number;
  let store: DocumentStore;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'documents-'));
    time = Date.parse('2026-01-01T10:00:00Z');
    store = new DocumentStore(root, () => new Date(time));
  });
  afterEach(() => rm(root, { recursive: true }));

  it('stores, renames and lists documents, newest first', async () => {
    const first = await store.create('First', text('one'));
    time += MINUTE;
    const second = await store.create('Second', text('two'));
    await store.update(first.id, { title: 'Renamed' });
    expect((await store.list()).documents.map(({ title }) => title)).toEqual(['Second', 'Renamed']);
    expect((await new DocumentStore(root).read(second.id))?.snapshot).toEqual(text('two'));
  });

  it('keeps an earlier version after ten minutes, not on every save', async () => {
    const { id } = await store.create('A', text('one', 'same'));
    time += MINUTE;
    expect(await store.save(id, text('two', 'same'), 1, TAB)).toEqual({ status: 'saved', revision: 2 });
    expect(await store.versions(id)).toHaveLength(0);
    time += 10 * MINUTE;
    await store.save(id, text('three', 'same'), 2, TAB);
    const [version] = await store.versions(id);
    expect(await store.readVersion(id, version.id)).toEqual(text('two', 'same'));
  });

  it('keeps the text at once when most of it is replaced, but never a blank document', async () => {
    const { id } = await store.create('A', text(''));
    await store.save(id, text('a', 'b', 'c'), 1, TAB);
    expect(await store.versions(id)).toHaveLength(0);
    await store.save(id, text(''), 2, TAB);
    const [version] = await store.versions(id);
    expect(await store.readVersion(id, version.id)).toEqual(text('a', 'b', 'c'));
  });

  it('refuses a save based on an old revision and keeps its text once per tab', async () => {
    const { id } = await store.create('A', text('one'));
    await store.save(id, text('mine'), 1, TAB);
    for (const line of ['theirs', 'theirs, longer']) {
      time += 1000;
      expect(await store.save(id, text(line), 1, TAB)).toEqual({ status: 'conflict' });
    }
    expect((await store.read(id))?.snapshot).toEqual(text('mine'));
    const versions = await store.versions(id);
    expect(versions.map(({ kind }) => kind)).toEqual(['conflict']);
    expect(await store.readVersion(id, versions[0].id)).toEqual(text('theirs, longer'));
  });

  it('accepts a repeated save whose first answer was lost', async () => {
    const { id } = await store.create('A', text('one'));
    await store.save(id, text('two'), 1, TAB);
    expect(await store.save(id, text('two'), 1, TAB)).toEqual({ status: 'saved', revision: 2 });
  });

  it('lets only one of two simultaneous saves win', async () => {
    const { id } = await store.create('A', text('one'));
    const results = await Promise.all([store.save(id, text('x'), 1, TAB), store.save(id, text('y'), 1, TAB)]);
    expect(results.map(({ status }) => status)).toEqual(['saved', 'conflict']);
  });

  it('restores a version and keeps what it replaced', async () => {
    const { id } = await store.create('A', text('one'));
    time += 11 * MINUTE;
    await store.save(id, text('two'), 1, TAB);
    const [version] = await store.versions(id);
    time += MINUTE;
    expect(await store.restore(id, version.id)).toBe(true);
    expect(await store.read(id)).toMatchObject({ revision: 3, snapshot: text('one') });
    const [replaced] = await store.versions(id);
    expect(replaced.kind).toBe('restored');
    expect(await store.readVersion(id, replaced.id)).toEqual(text('two'));
  });

  it('keeps a named version apart from the current text, for good', async () => {
    const { id } = await store.create('A', text('one'));
    expect(await store.addVersion(id, 'Sent to client', text('draft'))).toBe(true);
    const [version] = await store.versions(id);
    expect(version).toMatchObject({ kind: 'named', name: 'Sent to client' });
    expect(await store.read(id)).toMatchObject({ revision: 1, snapshot: text('one') });
    expect(expired([version], new Date('2030-01-01'))).toEqual([]);
    await store.restore(id, version.id);
    expect((await store.read(id))?.snapshot).toEqual(text('draft'));
  });

  it('deletes permanently only what was deleted before', async () => {
    const { id } = await store.create('A', text('one'));
    expect(await store.destroy(id)).toBe(false);
    await store.update(id, { deleted: true });
    expect((await store.read(id))?.deletedAt).not.toBeNull();
    expect(await store.destroy(id)).toBe(true);
    expect(await store.read(id)).toBeNull();
  });

  it('counts a damaged file and still lists the others', async () => {
    const damaged = await store.create('Damaged', text('one'));
    await store.create('Fine', text('two'));
    await writeFile(join(root, 'documents', damaged.id, 'document.json'), '{"id":');
    const { documents, unreadable } = await store.list();
    expect([documents.map(({ title }) => title), unreadable]).toEqual([['Fine'], 1]);
  });

  it('does not follow names that lead out of its folder', async () => {
    await writeFile(join(root, 'secret.json'), '{}');
    const { id } = await store.create('A', text('one'));
    expect(await store.read('../..')).toBeNull();
    expect(await store.readVersion(id, '../../../secret')).toBeNull();
    expect(await store.readImage('../secret.json')).toBeNull();
  });

  it('stores the same picture once and leaves no temporary files', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const name = await store.addImage(bytes, 'png');
    expect(await store.addImage(bytes, 'png')).toBe(name);
    expect(await readdir(join(root, 'images'))).toEqual([name]);
    expect(new Uint8Array((await store.readImage(name))!)).toEqual(bytes);
  });
});

describe('versions', () => {
  it('reads back its own names', () => {
    const at = new Date('2026-12-30T20:15:30.123Z');
    expect(parseVersionId(versionId(at, 'conflict', TAB))).toMatchObject({ savedAt: at.toISOString(), kind: 'conflict' });
    expect(parseVersionId('../document')).toBeNull();
  });

  it('thins out automatic versions with age and keeps the others', () => {
    const now = new Date('2026-06-30T12:00:00Z');
    const at = (iso: string, kind: 'auto' | 'restored' = 'auto') => parseVersionId(versionId(new Date(iso), kind))!;
    const recent = [at('2026-06-30T11:00:00Z'), at('2026-06-30T11:20:00Z')];
    const week = [at('2026-06-27T09:10:00Z'), at('2026-06-27T09:40:00Z'), at('2026-06-27T10:10:00Z')];
    const old = [at('2026-05-01T08:00:00Z'), at('2026-05-01T18:00:00Z'), at('2026-05-01T09:00:00Z', 'restored')];
    const gone = expired([...recent, ...week, ...old], now).map(({ savedAt }) => savedAt);
    expect(gone.sort()).toEqual(['2026-05-01T08:00:00.000Z', '2026-06-27T09:10:00.000Z']);
  });
});

describe('isLocalRequest', () => {
  const ask = (method: string, headers: Record<string, string>) =>
    isLocalRequest({ method, headers: new Headers(headers) } as Request);

  it.each(['localhost:3000', '127.0.0.1:3000', '[::1]:3000'])('accepts %s', (host) => {
    expect(ask('GET', { host })).toBe(true);
    expect(ask('POST', { host, origin: `http://${host}` })).toBe(true);
  });
  it('refuses other hosts, foreign origins and writes without an origin', () => {
    expect(ask('GET', { host: '192.168.1.5:3000' })).toBe(false);
    expect(ask('GET', { host: 'localhost.example.com' })).toBe(false);
    expect(ask('POST', { host: 'localhost:3000', origin: 'https://example.com' })).toBe(false);
    expect(ask('POST', { host: 'localhost:3000', origin: 'http://localhost:4000' })).toBe(false);
    expect(ask('POST', { host: 'localhost:3000' })).toBe(false);
  });
});

describe('imageType', () => {
  const bytes = (value: string) => new TextEncoder().encode(value);
  it('goes by content', () => {
    expect(imageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))).toBe('png');
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(imageType(bytes('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('svg');
    expect(imageType(bytes('<html><svg></svg></html>'))).toBeNull();
    expect(imageType(bytes('MZ'))).toBeNull();
  });
});
