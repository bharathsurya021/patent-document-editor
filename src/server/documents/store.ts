/**
 * Documents as files on this computer:
 *   <root>/documents/<id>/document.json      the current text
 *   <root>/documents/<id>/versions/*.json    earlier versions
 *   <root>/images/<hash>.<type>              pictures, shared by all versions
 */
import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { EditorSnapshot } from '@/editor';
import { isMissing, readOrNull, writeWhole } from './files';
import type { DocumentSummary, SaveResult, StoredDocument, VersionKind, VersionSummary } from './types';
import { expired, parseVersionId, shouldKeep, versionId } from './versions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IMAGE_NAME = /^[0-9a-f]{64}\.(png|jpg|gif|webp|bmp|avif|svg)$/;

export const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export class DocumentStore {
  constructor(
    private readonly root: string,
    private readonly now: () => Date = () => new Date(),
    private readonly queues = new Map<string, Promise<unknown>>(),
  ) {}

  /** Newest first. `unreadable` counts damaged files, which stay where they are. */
  async list(): Promise<{ documents: DocumentSummary[]; unreadable: number }> {
    const documents: DocumentSummary[] = [];
    let unreadable = 0;
    for (const id of (await names(join(this.root, 'documents'))).filter(isId)) {
      try {
        const found = await this.read(id);
        if (found) documents.push(summary(found));
      } catch {
        unreadable += 1;
      }
    }
    return { documents: documents.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), unreadable };
  }

  async read(id: string): Promise<StoredDocument | null> {
    const data = isId(id) ? await readOrNull(this.file(id)) : null;
    return data && (JSON.parse(data.toString('utf8')) as StoredDocument);
  }

  async create(title: string, snapshot: EditorSnapshot): Promise<StoredDocument> {
    const at = this.now().toISOString();
    const created: StoredDocument = { id: randomUUID(), title, createdAt: at, updatedAt: at, deletedAt: null, revision: 1, snapshot };
    await mkdir(this.versionFolder(created.id), { recursive: true });
    await this.write(created);
    return created;
  }

  /** `tab` identifies the browser tab, so that repeated conflicts from it leave one version. */
  save(id: string, snapshot: EditorSnapshot, basedOn: number, tab: string): Promise<SaveResult> {
    return this.exclusive(id, async () => {
      const current = await this.read(id);
      if (!current) return { status: 'missing' };
      // Also covers a save that succeeded although its answer got lost.
      if (JSON.stringify(current.snapshot) === JSON.stringify(snapshot)) {
        return { status: 'saved', revision: current.revision };
      }
      if (basedOn !== current.revision) {
        const earlier = (await this.versions(id)).filter((version) => version.id.endsWith(`-conflict-${tab}`));
        await this.keep(id, snapshot, 'conflict', this.now(), tab);
        await this.drop(id, earlier);
        return { status: 'conflict' };
      }
      const versions = await this.versions(id);
      const now = this.now();
      if (shouldKeep(current.snapshot, snapshot, versions[0]?.savedAt ?? current.createdAt, now)) {
        await this.keep(id, current.snapshot, 'auto', now);
        await this.drop(id, expired(versions, now));
      }
      const revision = current.revision + 1;
      await this.write({ ...current, snapshot, revision, updatedAt: now.toISOString() });
      return { status: 'saved', revision };
    });
  }

  /** Changes the name, or moves the document to or from "Recently deleted". */
  update(id: string, change: { title?: string; deleted?: boolean }): Promise<boolean> {
    return this.exclusive(id, async () => {
      const current = await this.read(id);
      if (!current) return false;
      await this.write({
        ...current,
        title: change.title ?? current.title,
        deletedAt: change.deleted === undefined ? current.deletedAt : change.deleted ? this.now().toISOString() : null,
      });
      return true;
    });
  }

  /** Permanent, versions included. Only for documents that were deleted before. */
  destroy(id: string): Promise<boolean> {
    return this.exclusive(id, async () => {
      if (!(await this.read(id))?.deletedAt) return false;
      await rm(this.folder(id), { recursive: true });
      return true;
    });
  }

  /** Newest first. */
  async versions(id: string): Promise<VersionSummary[]> {
    if (!isId(id)) return [];
    const found = (await names(this.versionFolder(id)))
      .flatMap((name) => (name.endsWith('.json') ? (parseVersionId(name.slice(0, -5)) ?? []) : []))
      .sort((a, b) => b.id.localeCompare(a.id));
    return Promise.all(
      found.map(async (version) =>
        version.kind === 'named' ? { ...version, name: await this.versionName(id, version.id) } : version,
      ),
    );
  }

  /** Keeps `snapshot` under a name, apart from the current text. Never removed automatically. */
  addVersion(id: string, name: string, snapshot: EditorSnapshot): Promise<boolean> {
    return this.exclusive(id, async () => {
      if (!(await this.read(id))) return false;
      await mkdir(this.versionFolder(id), { recursive: true });
      await writeWhole(this.versionFile(id, versionId(this.now(), 'named')), JSON.stringify({ name, ...snapshot }));
      return true;
    });
  }

  async readVersion(id: string, version: string): Promise<EditorSnapshot | null> {
    if (!isId(id) || !parseVersionId(version)) return null;
    const data = await readOrNull(this.versionFile(id, version));
    if (!data) return null;
    const { doc, suggestions } = JSON.parse(data.toString('utf8')) as EditorSnapshot;
    return { doc, suggestions };
  }

  /** Makes an earlier version current. What it replaces becomes a version itself. */
  restore(id: string, version: string): Promise<boolean> {
    return this.exclusive(id, async () => {
      const [current, snapshot] = [await this.read(id), await this.readVersion(id, version)];
      if (!current || !snapshot) return false;
      const now = this.now();
      await this.keep(id, current.snapshot, 'restored', now);
      await this.write({ ...current, snapshot, revision: current.revision + 1, updatedAt: now.toISOString() });
      return true;
    });
  }

  /** Named by content, so the same picture is stored once. */
  async addImage(bytes: Uint8Array, type: string): Promise<string> {
    const name = `${createHash('sha256').update(bytes).digest('hex')}.${type}`;
    const path = join(this.root, 'images', name);
    await mkdir(join(this.root, 'images'), { recursive: true });
    try {
      await access(path);
    } catch (error) {
      if (!isMissing(error)) throw error;
      await writeWhole(path, bytes);
    }
    return name;
  }

  async readImage(name: string): Promise<Buffer | null> {
    return IMAGE_NAME.test(name) ? readOrNull(join(this.root, 'images', name)) : null;
  }

  private folder = (id: string) => join(this.root, 'documents', id);
  private file = (id: string) => join(this.folder(id), 'document.json');
  private versionFolder = (id: string) => join(this.folder(id), 'versions');
  private versionFile = (id: string, version: string) => join(this.versionFolder(id), `${version}.json`);

  /** Undefined for a damaged file, so that the other versions still show. */
  private async versionName(id: string, version: string): Promise<string | undefined> {
    try {
      const data = await readOrNull(this.versionFile(id, version));
      return data ? (JSON.parse(data.toString('utf8')) as { name?: string }).name : undefined;
    } catch {
      return undefined;
    }
  }

  private write(document: StoredDocument): Promise<void> {
    return writeWhole(this.file(document.id), JSON.stringify(document));
  }

  private async keep(id: string, snapshot: EditorSnapshot, kind: VersionKind, at: Date, tab?: string): Promise<void> {
    await mkdir(this.versionFolder(id), { recursive: true });
    await writeWhole(this.versionFile(id, versionId(at, kind, tab)), JSON.stringify(snapshot));
  }

  private async drop(id: string, versions: readonly VersionSummary[]): Promise<void> {
    for (const version of versions) await rm(this.versionFile(id, version.id), { force: true });
  }

  /** Runs changes to one document one after the other. */
  private exclusive<T>(id: string, task: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(id) ?? Promise.resolve()).then(task, task);
    const settled = result.catch(() => undefined).then(() => {
      if (this.queues.get(id) === settled) this.queues.delete(id);
    });
    this.queues.set(id, settled);
    return result;
  }
}

function summary({ id, title, createdAt, updatedAt, deletedAt }: StoredDocument): DocumentSummary {
  return { id, title, createdAt, updatedAt, deletedAt };
}

async function names(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/**
 * Every route must share the queues. Only they are global: a global store would
 * keep running its old code after an update in development.
 */
const shared = globalThis as { documentQueues?: Map<string, Promise<unknown>> };
export function documentStore(): DocumentStore {
  const root = resolve(/* turbopackIgnore: true */ process.env.DOCUMENTS_DIR?.trim() || 'data');
  return new DocumentStore(root, undefined, (shared.documentQueues ??= new Map()));
}
