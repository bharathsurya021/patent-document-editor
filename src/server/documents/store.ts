import 'server-only';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { EditorSnapshot } from '@/editor';
import { database, type Database, type Queryable } from '@/server/db';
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
  snapshot: EditorSnapshot;
}

interface VersionRow {
  id: string;
  kind: VersionKind;
  name: string | null;
  saved_at: Date;
}

/** The documents of one user. Those of others do not exist for it. */
export class DocumentStore {
  constructor(
    private readonly db: Database,
    private readonly ownerId: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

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
    const row = await this.row(this.db, id);
    return row && { ...summary(row), revision: row.revision, snapshot: row.snapshot };
  }

  async create(title: string, snapshot: EditorSnapshot): Promise<StoredDocument> {
    const [id, at] = [randomUUID(), this.now().toISOString()];
    await this.db.query(
      `insert into documents (id, owner_id, title, snapshot, created_at, updated_at) values ($1, $2, $3, $4, $5, $5)`,
      [id, this.ownerId, title, JSON.stringify(snapshot), at],
    );
    return { id, title, createdAt: at, updatedAt: at, deletedAt: null, revision: 1, snapshot };
  }

  /** `tab` identifies the browser tab, so that repeated conflicts from it leave one version. */
  save(id: string, snapshot: EditorSnapshot, basedOn: number, tab: string): Promise<SaveResult> {
    return this.db.transaction(async (transaction) => {
      const current = await this.row(transaction, id, 'for update');
      if (!current) return { status: 'missing' };
      // Also covers a save that succeeded although its answer got lost.
      if (isDeepStrictEqual(current.snapshot, snapshot)) return { status: 'saved', revision: current.revision };
      const now = this.now();
      if (basedOn !== current.revision) {
        await transaction.query(
          `delete from document_versions where ${OF_OWN_DOCUMENT} and kind = 'conflict' and tab = $3`,
          [id, this.ownerId, tab],
        );
        await this.keep(transaction, id, snapshot, 'conflict', now, { tab });
        return { status: 'conflict' };
      }
      const versions = await this.versionsIn(transaction, id);
      if (shouldKeep(current.snapshot, snapshot, versions[0]?.savedAt ?? current.created_at.toISOString(), now)) {
        await this.keep(transaction, id, current.snapshot, 'auto', now);
        await this.drop(transaction, id, expired(versions, now));
      }
      return { status: 'saved', revision: await this.replace(transaction, id, snapshot, now) };
    });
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
    const { rows } = await this.db.query(
      `delete from documents where ${OWN_DOCUMENT} and deleted_at is not null returning id`,
      [id, this.ownerId],
    );
    return rows.length > 0;
  }

  /** Newest first. */
  async versions(id: string): Promise<VersionSummary[]> {
    return isId(id) ? this.versionsIn(this.db, id) : [];
  }

  /** Keeps `snapshot` under a name, apart from the current text. Never removed automatically. Returns its id. */
  async addVersion(id: string, name: string, snapshot: EditorSnapshot): Promise<string | null> {
    return isId(id) ? this.keep(this.db, id, snapshot, 'named', this.now(), { name }) : null;
  }

  readVersion(id: string, version: string): Promise<EditorSnapshot | null> {
    return this.versionSnapshot(this.db, id, version);
  }

  /** Makes an earlier version current. What it replaces becomes a version itself. */
  restore(id: string, version: string): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const current = await this.row(transaction, id, 'for update');
      const snapshot = current && (await this.versionSnapshot(transaction, id, version));
      if (!snapshot) return false;
      const now = this.now();
      await this.keep(transaction, id, current.snapshot, 'restored', now);
      await this.replace(transaction, id, snapshot, now);
      return true;
    });
  }

  /** With `for update`, other changes to the document wait until the transaction ends. */
  private async row(source: Queryable, id: string, lock: 'for update' | '' = ''): Promise<DocumentRow | null> {
    if (!isId(id)) return null;
    const { rows } = await source.query<DocumentRow>(
      `select id, title, created_at, updated_at, deleted_at, revision, snapshot from documents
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

  private async versionSnapshot(source: Queryable, id: string, version: string): Promise<EditorSnapshot | null> {
    if (!isId(id) || !isId(version)) return null;
    const { rows } = await source.query<{ snapshot: EditorSnapshot }>(
      `select snapshot from document_versions where ${OF_OWN_DOCUMENT} and id = $3`,
      [id, this.ownerId, version],
    );
    return rows[0]?.snapshot ?? null;
  }

  /** Makes `snapshot` the current text and returns the new revision. */
  private async replace(transaction: Queryable, id: string, snapshot: EditorSnapshot, at: Date): Promise<number> {
    const { rows } = await transaction.query<{ revision: number }>(
      `update documents set snapshot = $3, revision = revision + 1, updated_at = $4
       where ${OWN_DOCUMENT} returning revision`,
      [id, this.ownerId, JSON.stringify(snapshot), at.toISOString()],
    );
    return rows[0].revision;
  }

  /** Adds a version and returns its id. Null when there is no such document. */
  private async keep(
    source: Queryable,
    id: string,
    snapshot: EditorSnapshot,
    kind: VersionKind,
    at: Date,
    { name = null, tab = null }: { name?: string | null; tab?: string | null } = {},
  ): Promise<string | null> {
    const { rows } = await source.query<{ id: string }>(
      `insert into document_versions (id, document_id, kind, name, tab, snapshot, saved_at)
       select $3, id, $4, $5, $6, $7, $8 from documents where ${OWN_DOCUMENT} for update
       returning id`,
      [id, this.ownerId, randomUUID(), kind, name, tab, JSON.stringify(snapshot), at.toISOString()],
    );
    return rows[0]?.id ?? null;
  }

  private async drop(transaction: Queryable, id: string, versions: readonly VersionSummary[]): Promise<void> {
    if (versions.length === 0) return;
    await transaction.query(`delete from document_versions where ${OF_OWN_DOCUMENT} and id = any($3::uuid[])`, [
      id,
      this.ownerId,
      versions.map((version) => version.id),
    ]);
  }
}

function summary({ id, title, created_at, updated_at, deleted_at }: SummaryRow): DocumentSummary {
  return {
    id,
    title,
    createdAt: created_at.toISOString(),
    updatedAt: updated_at.toISOString(),
    deletedAt: deleted_at?.toISOString() ?? null,
  };
}

export const documentStore = (ownerId: string) => new DocumentStore(database(), ownerId);
