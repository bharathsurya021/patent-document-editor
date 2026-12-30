import 'server-only';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { EditorSnapshot } from '@/editor';
import { database, type Database, type Queryable } from '@/server/db';
import { fileStorage, type FileStorage } from '@/server/files/storage';
import { Texts } from './texts';
import type { DocumentSummary, SaveResult, StoredDocument, VersionKind, VersionSummary } from './types';
import { expired, shouldKeep } from './versions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Every query names the owner. $1 is the document, $2 the owner. */
const OWN_DOCUMENT = 'id = $1 and owner_id = $2';
const OF_OWN_DOCUMENT = `document_id = (select id from documents where ${OWN_DOCUMENT})`;

export const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

interface SummaryRow {
  id: string;
  title: string;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

interface DocumentRow extends SummaryRow {
  revision: number;
  text_path: string;
}

interface VersionRow {
  id: string;
  kind: VersionKind;
  name: string | null;
  saved_at: Date;
}

const READ_ATTEMPTS = 3;

/**
 * The documents of one user. Those of others do not exist for it. The database
 * holds everything but the texts, for which it names a file.
 */
export class DocumentStore {
  private readonly texts: Texts;

  constructor(
    private readonly db: Database,
    files: FileStorage,
    private readonly ownerId: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.texts = new Texts(files, ownerId);
  }

  /** Newest first. */
  async list(): Promise<DocumentSummary[]> {
    const { rows } = await this.db.query<SummaryRow>(
      `select id, title, created_at, updated_at, deleted_at from documents
       where owner_id = $1 order by updated_at desc, id`,
      [this.ownerId],
    );
    return rows.map(summary);
  }

  async read(id: string): Promise<StoredDocument | null> {
    for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt += 1) {
      const row = await this.row(this.db, id);
      if (!row) return null;
      const snapshot = await this.texts.read(row.text_path);
      if (snapshot) return { ...summary(row), revision: row.revision, snapshot };
      // A save in between replaced the file. The row now names the new one.
    }
    throw missingText(id);
  }

  async create(title: string, snapshot: EditorSnapshot): Promise<StoredDocument> {
    const [id, at] = [randomUUID(), this.now().toISOString()];
    await this.withText(id, snapshot, (path) =>
      this.db.query(
        `insert into documents (id, owner_id, title, text_path, created_at, updated_at) values ($1, $2, $3, $4, $5, $5)`,
        [id, this.ownerId, title, path, at],
      ),
    );
    return { id, title, createdAt: at, updatedAt: at, deletedAt: null, revision: 1, snapshot };
  }

  /** `tab` identifies the browser tab, so that repeated conflicts from it leave one version. */
  async save(id: string, snapshot: EditorSnapshot, basedOn: number, tab: string): Promise<SaveResult> {
    if (!(await this.row(this.db, id))) return { status: 'missing' };
    const unused: string[] = [];
    const result = await this.withText(id, snapshot, (path) =>
      this.db.transaction(async (transaction): Promise<SaveResult> => {
        const current = await this.row(transaction, id, 'for update');
        const before = current && (await this.texts.read(current.text_path));
        if (current && !before) throw missingText(id);
        if (!current || !before || isDeepStrictEqual(before, snapshot)) {
          unused.push(path);
          // The same text again: also a save that succeeded although its answer got lost.
          return current ? { status: 'saved', revision: current.revision } : { status: 'missing' };
        }
        const now = this.now();
        if (basedOn !== current.revision) {
          unused.push(...(await this.dropConflicts(transaction, id, tab)));
          await this.keep(transaction, id, path, 'conflict', now, { tab });
          return { status: 'conflict' };
        }
        const versions = await this.versionsIn(transaction, id);
        if (shouldKeep(before, snapshot, versions[0]?.savedAt ?? current.created_at.toISOString(), now)) {
          await this.keep(transaction, id, current.text_path, 'auto', now);
          unused.push(...(await this.drop(transaction, id, expired(versions, now))));
        } else {
          unused.push(current.text_path);
        }
        return { status: 'saved', revision: await this.replace(transaction, id, path, now) };
      }),
    );
    await this.texts.remove(unused);
    return result;
  }

  /** Changes the name, or moves the document to or from "Recently deleted". */
  async update(id: string, change: { title?: string; deleted?: boolean }): Promise<boolean> {
    if (!isId(id)) return false;
    const { rows } = await this.db.query(
      `update documents set
         title = coalesce($3, title),
         deleted_at = case when $4::boolean is null then deleted_at when $4 then $5::timestamptz end
       where ${OWN_DOCUMENT} returning id`,
      [id, this.ownerId, change.title ?? null, change.deleted ?? null, this.now().toISOString()],
    );
    return rows.length > 0;
  }

  /** Permanent, versions included. Only for documents that were deleted before. */
  async destroy(id: string): Promise<boolean> {
    if (!isId(id)) return false;
    const paths = await this.db.transaction(async (transaction) => {
      const current = await this.row(transaction, id, 'for update');
      if (!current?.deleted_at) return null;
      const versions = await this.drop(transaction, id, await this.versionsIn(transaction, id));
      await transaction.query(`delete from documents where ${OWN_DOCUMENT}`, [id, this.ownerId]);
      return [current.text_path, ...versions];
    });
    await this.texts.remove(paths ?? []);
    return paths !== null;
  }

  /** Newest first. */
  async versions(id: string): Promise<VersionSummary[]> {
    return isId(id) ? this.versionsIn(this.db, id) : [];
  }

  /** Keeps `snapshot` under a name, apart from the current text. Never removed automatically. Returns its id. */
  async addVersion(id: string, name: string, snapshot: EditorSnapshot): Promise<string | null> {
    if (!(await this.row(this.db, id))) return null;
    return this.withText(id, snapshot, (path) => this.keep(this.db, id, path, 'named', this.now(), { name }));
  }

  async readVersion(id: string, version: string): Promise<EditorSnapshot | null> {
    if (!isId(id) || !isId(version)) return null;
    const { rows } = await this.db.query<{ text_path: string }>(
      `select text_path from document_versions where ${OF_OWN_DOCUMENT} and id = $3`,
      [id, this.ownerId, version],
    );
    if (!rows[0]) return null;
    const snapshot = await this.texts.read(rows[0].text_path);
    if (!snapshot) throw missingText(id);
    return snapshot;
  }

  /** Makes an earlier version current. What it replaces becomes a version itself. */
  async restore(id: string, version: string): Promise<boolean> {
    const snapshot = await this.readVersion(id, version);
    if (!snapshot) return false;
    // A copy, because the version stays and each file belongs to one row.
    return this.withText(id, snapshot, (path) =>
      this.db.transaction(async (transaction) => {
        const current = await this.row(transaction, id, 'for update');
        if (!current) throw new Error(`Document ${id} was deleted while a version was being restored.`);
        const now = this.now();
        await this.keep(transaction, id, current.text_path, 'restored', now);
        await this.replace(transaction, id, path, now);
        return true;
      }),
    );
  }

  /** Stores the text before the row that names it. If `task` fails, the file goes away again. */
  private async withText<T>(id: string, snapshot: EditorSnapshot, task: (path: string) => Promise<T>): Promise<T> {
    const path = await this.texts.add(id, snapshot);
    try {
      return await task(path);
    } catch (error) {
      await this.texts.remove([path]);
      throw error;
    }
  }

  /** With `for update`, other changes to the document wait until the transaction ends. */
  private async row(source: Queryable, id: string, lock: 'for update' | '' = ''): Promise<DocumentRow | null> {
    if (!isId(id)) return null;
    const { rows } = await source.query<DocumentRow>(
      `select id, title, created_at, updated_at, deleted_at, revision, text_path from documents
       where ${OWN_DOCUMENT} ${lock}`,
      [id, this.ownerId],
    );
    return rows[0] ?? null;
  }

  private async versionsIn(source: Queryable, id: string): Promise<VersionSummary[]> {
    const { rows } = await source.query<VersionRow>(
      `select id, kind, name, saved_at from document_versions where ${OF_OWN_DOCUMENT} order by saved_at desc, id`,
      [id, this.ownerId],
    );
    return rows.map(({ id: version, kind, name, saved_at }) => ({
      id: version,
      savedAt: saved_at.toISOString(),
      kind,
      ...(name !== null && { name }),
    }));
  }

  /** Makes the text at `path` the current one and returns the new revision. */
  private async replace(transaction: Queryable, id: string, path: string, at: Date): Promise<number> {
    const { rows } = await transaction.query<{ revision: number }>(
      `update documents set text_path = $3, revision = revision + 1, updated_at = $4
       where ${OWN_DOCUMENT} returning revision`,
      [id, this.ownerId, path, at.toISOString()],
    );
    return rows[0].revision;
  }

  /** Adds a version with the text at `path` and returns its id. */
  private async keep(
    source: Queryable,
    id: string,
    path: string,
    kind: VersionKind,
    at: Date,
    { name = null, tab = null }: { name?: string | null; tab?: string | null } = {},
  ): Promise<string> {
    const { rows } = await source.query<{ id: string }>(
      `insert into document_versions (id, document_id, kind, name, tab, text_path, saved_at)
       select $3, id, $4, $5, $6, $7, $8 from documents where ${OWN_DOCUMENT} for update
       returning id`,
      [id, this.ownerId, randomUUID(), kind, name, tab, path, at.toISOString()],
    );
    if (!rows[0]) throw new Error(`Document ${id} was deleted while a version was being added.`);
    return rows[0].id;
  }

  /** Both return the paths of the texts that are no longer needed. */
  private async drop(transaction: Queryable, id: string, versions: readonly VersionSummary[]): Promise<string[]> {
    if (versions.length === 0) return [];
    const { rows } = await transaction.query<{ text_path: string }>(
      `delete from document_versions where ${OF_OWN_DOCUMENT} and id = any($3::uuid[]) returning text_path`,
      [id, this.ownerId, versions.map((version) => version.id)],
    );
    return rows.map(({ text_path }) => text_path);
  }

  private async dropConflicts(transaction: Queryable, id: string, tab: string): Promise<string[]> {
    const { rows } = await transaction.query<{ text_path: string }>(
      `delete from document_versions where ${OF_OWN_DOCUMENT} and kind = 'conflict' and tab = $3 returning text_path`,
      [id, this.ownerId, tab],
    );
    return rows.map(({ text_path }) => text_path);
  }
}

const missingText = (id: string) => new Error(`The text of document ${id} is missing from the file storage.`);

function summary({ id, title, created_at, updated_at, deleted_at }: SummaryRow): DocumentSummary {
  return {
    id,
    title,
    createdAt: created_at.toISOString(),
    updatedAt: updated_at.toISOString(),
    deletedAt: deleted_at?.toISOString() ?? null,
  };
}

export const documentStore = (ownerId: string) => new DocumentStore(database(), fileStorage(), ownerId);
