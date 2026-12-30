import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorSnapshot } from '@/editor';
import type { Database } from '@/server/db';
import { titleFrom } from '@/server/documents/http';
import { copyName } from '@/server/documents/copies';
import { imageType } from '@/server/documents/imageType';
import { DocumentStore } from '@/server/documents/store';
import type { VersionKind, VersionSummary } from '@/server/documents/types';
import { expired } from '@/server/documents/versions';
import { memoryDatabase } from './stubs/database';
import { memoryFiles } from './stubs/files';

const MINUTE = 60_000;
const TAB = '11111111-1111-4111-8111-111111111111';
const text = (...lines: string[]): EditorSnapshot => ({
  doc: { type: 'doc', content: lines.map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) },
  suggestions: [],
});

describe('DocumentStore', () => {
  let db: Database;
  let storage: ReturnType<typeof memoryFiles>;
  let time: number;
  let store: DocumentStore;
  const storeOf = (ownerId: string) => new DocumentStore(db, storage, ownerId, () => new Date(time));

  // Starting it takes a second or more, so the tests share one.
  beforeAll(async () => {
    db = await memoryDatabase();
  }, 60_000);
  beforeEach(async () => {
    await db.query('delete from "user"');
    for (const id of ['ann', 'bob']) {
      await db.query('insert into "user" (id, name, email, "emailVerified") values ($1, $1, $2, true)', [id, `${id}@example.com`]);
    }
    storage = memoryFiles();
    time = Date.parse('2026-01-01T10:00:00Z');
    store = storeOf('ann');
  });
  // After every test: each path in the database has its file, and no file is left over.
  afterEach(async () => {
    const { rows } = await db.query<{ text_path: string }>(
      'select text_path from documents union all select text_path from document_versions',
    );
    expect([...storage.files.keys()].sort()).toEqual(rows.map(({ text_path }) => text_path).sort());
  });

  it('stores, renames and lists documents, newest first', async () => {
    const first = await store.create('First', text('one'));
    time += MINUTE;
    const second = await store.create('Second', text('two'));
    await store.update(first.id, { title: 'Renamed' });
    expect((await store.list()).map(({ title }) => title)).toEqual(['Second', 'Renamed']);
    expect((await store.list())[0]).toEqual({
      id: second.id,
      title: 'Second',
      createdAt: '2026-01-01T10:01:00.000Z',
      updatedAt: '2026-01-01T10:01:00.000Z',
      deletedAt: null,
    });
    expect(await store.read(second.id)).toEqual(second);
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
    const added = await store.addVersion(id, 'Sent to client', text('draft'));
    const [version] = await store.versions(id);
    expect(version).toMatchObject({ id: added, kind: 'named', name: 'Sent to client' });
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

  it('brings a deleted document back', async () => {
    const { id } = await store.create('A', text('one'));
    await store.update(id, { deleted: true });
    await store.update(id, { title: 'B' });
    expect(await store.read(id)).toMatchObject({ title: 'B', deletedAt: '2026-01-01T10:00:00.000Z' });
    await store.update(id, { deleted: false });
    expect(await store.read(id)).toMatchObject({ title: 'B', deletedAt: null });
  });

  it('answers unknown and malformed ids', async () => {
    const { id } = await store.create('A', text('one'));
    for (const unknown of ['../..', TAB]) {
      expect(await store.read(unknown)).toBeNull();
      expect(await store.save(unknown, text('x'), 1, TAB)).toEqual({ status: 'missing' });
      expect(await store.update(unknown, { title: 'x' })).toBe(false);
      expect(await store.destroy(unknown)).toBe(false);
      expect(await store.versions(unknown)).toEqual([]);
      expect(await store.addVersion(unknown, 'x', text('x'))).toBeNull();
      expect(await store.readVersion(id, unknown)).toBeNull();
      expect(await store.restore(id, unknown)).toBe(false);
    }
  });

  it('stores text with the character U+0000', async () => {
    const { id } = await store.create(titleFrom('A\0B'), text('one\0'));
    expect(await store.read(id)).toMatchObject({ title: 'AB', snapshot: text('one\0') });
    expect(await store.save(id, text('two\0'), 1, TAB)).toEqual({ status: 'saved', revision: 2 });
    expect((await store.read(id))?.snapshot).toEqual(text('two\0'));
  });

  it('keeps the stored text when the new one cannot be written, or the database fails', async () => {
    const { id } = await store.create('A', text('one'));
    vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('S3 is down'));
    await expect(store.save(id, text('two'), 1, TAB)).rejects.toThrow('S3 is down');
    vi.spyOn(db, 'transaction').mockRejectedValueOnce(new Error('connection lost'));
    await expect(store.save(id, text('two'), 1, TAB)).rejects.toThrow('connection lost');
    expect(await store.read(id)).toMatchObject({ revision: 1, snapshot: text('one') });
  });

  it('saves although the replaced file cannot be deleted', async () => {
    const { id } = await store.create('A', text('one'));
    const [old] = storage.files.keys();
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('not allowed'));
    expect(await store.save(id, text('two'), 1, TAB)).toEqual({ status: 'saved', revision: 2 });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(old));
    storage.files.delete(old);
  });

  it('reads again when a save replaces the file in between', async () => {
    const { id } = await store.create('A', text('one'));
    const get = storage.get;
    vi.spyOn(storage, 'get').mockImplementationOnce(async (key) => {
      await store.save(id, text('two'), 1, TAB);
      return get(key);
    });
    expect(await store.read(id)).toMatchObject({ revision: 2, snapshot: text('two') });
  });

  it('says so when a text is missing, and does not save over it', async () => {
    const { id } = await store.create('A', text('one'));
    const [path] = storage.files.keys();
    const bytes = storage.files.get(path)!;
    storage.files.clear();
    await expect(store.read(id)).rejects.toThrow('missing');
    await expect(store.save(id, text('two'), 1, TAB)).rejects.toThrow('missing');
    storage.files.set(path, bytes);
  });

  it('hides a document and its versions from other users', async () => {
    const { id } = await store.create('A', text('one'));
    await store.addVersion(id, 'Draft', text('draft'));
    // Deleted, so that only the owner check stops `destroy`.
    await store.update(id, { deleted: true });
    const [before, versions] = [await store.read(id), await store.versions(id)];

    const other = storeOf('bob');
    const own = await other.create('Own', text('own'));
    expect((await other.list()).map((document) => document.id)).toEqual([own.id]);
    expect(await other.read(id)).toBeNull();
    expect(await other.save(id, text('x'), 1, TAB)).toEqual({ status: 'missing' });
    expect(await other.save(id, text('x'), 7, TAB)).toEqual({ status: 'missing' });
    expect(await other.update(id, { title: 'x' })).toBe(false);
    expect(await other.update(id, { deleted: false })).toBe(false);
    expect(await other.destroy(id)).toBe(false);
    expect(await other.versions(id)).toEqual([]);
    expect(await other.addVersion(id, 'x', text('x'))).toBeNull();
    for (const document of [id, own.id]) {
      expect(await other.readVersion(document, versions[0].id)).toBeNull();
      expect(await other.restore(document, versions[0].id)).toBe(false);
    }

    expect(await store.read(id)).toEqual(before);
    expect(await store.versions(id)).toEqual(versions);
    expect(await other.read(own.id)).toEqual(own);
  });
});

describe('versions', () => {
  it('thins out automatic versions with age and keeps the others', () => {
    const now = new Date('2026-06-30T12:00:00Z');
    const at = (iso: string, kind: VersionKind = 'auto'): VersionSummary => ({ id: iso, savedAt: new Date(iso).toISOString(), kind });
    const recent = [at('2026-06-30T11:00:00Z'), at('2026-06-30T11:20:00Z')];
    const week = [at('2026-06-27T09:10:00Z'), at('2026-06-27T09:40:00Z'), at('2026-06-27T10:10:00Z')];
    const old = [at('2026-05-01T08:00:00Z'), at('2026-05-01T18:00:00Z'), at('2026-05-01T09:00:00Z', 'restored')];
    const gone = expired([...recent, ...week, ...old], now).map(({ savedAt }) => savedAt);
    expect(gone.sort()).toEqual(['2026-05-01T08:00:00.000Z', '2026-06-27T09:10:00.000Z']);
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

describe('copyName', () => {
  const nameOf = (name: string) => copyName({ id: 'x', kind: 'named', savedAt: '2026-12-30T20:15:30.123Z', name });
  it('starts with the time and keeps the name', () => {
    expect(nameOf('Sent to client')).toBe('2026-12-30 201530 Sent to client.docx');
  });
  it('cannot lead to another folder', () => {
    expect(nameOf('../../x\\y:z')).toBe('2026-12-30 201530 .. .. x y z.docx');
    expect(nameOf('é'.repeat(200))).toBe(`2026-12-30 201530 ${'é'.repeat(80)}.docx`);
  });
});
