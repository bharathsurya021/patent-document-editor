import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EditorSnapshot } from '@/editor';
import type { FileStorage } from '@/server/files/storage';

/**
 * The texts of documents and versions as files. A file is never changed: a new
 * text gets a new path, so whoever holds a path always reads one whole text.
 * Each path belongs to exactly one row of the database.
 */
export class Texts {
  constructor(
    private readonly files: FileStorage,
    private readonly ownerId: string,
  ) {}

  /** Returns the path. */
  async add(documentId: string, snapshot: EditorSnapshot): Promise<string> {
    const path = `documents/${this.ownerId}/${documentId}/text/${randomUUID()}.json`;
    await this.files.put(path, Buffer.from(JSON.stringify(snapshot)), 'application/json');
    return path;
  }

  /** Null when the file is gone, for example replaced by a save a moment ago. */
  async read(path: string): Promise<EditorSnapshot | null> {
    const bytes = await this.files.get(path);
    return bytes && (JSON.parse(new TextDecoder().decode(bytes)) as EditorSnapshot);
  }

  /** For files that no row names any more. One that stays behind only takes up space, so it fails nothing. */
  async remove(paths: readonly string[]): Promise<void> {
    await Promise.all(
      paths.map((path) =>
        this.files.delete(path).catch((error: Error) => console.error(`[documents] left behind ${path}: ${error.message}`)),
      ),
    );
  }
}
