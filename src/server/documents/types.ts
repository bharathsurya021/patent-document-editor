import type { EditorSnapshot } from '@/editor';

export interface DocumentSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Set while the document is in "Recently deleted". */
  deletedAt: string | null;
}

export interface StoredDocument extends DocumentSummary {
  /** Goes up with every save. A save names the one it is based on. */
  revision: number;
  snapshot: EditorSnapshot;
}

/** `auto`: before a stretch of editing. `restored`: replaced by a restore. `conflict`: lost to another tab. */
export type VersionKind = 'auto' | 'restored' | 'conflict';

export interface VersionSummary {
  id: string;
  savedAt: string;
  kind: VersionKind;
}

export type SaveResult = { status: 'saved'; revision: number } | { status: 'conflict' } | { status: 'missing' };
