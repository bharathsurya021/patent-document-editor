/**
 * Public contracts of the editor package.
 *
 * Everything a host application, an AI adapter or an export service needs to
 * know about lives here. This module has no runtime dependencies.
 */
import type { Editor, JSONContent } from '@tiptap/core';

export type { JSONContent };

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

/** `ask` never changes the document. `edit` may return reviewable edits. */
export type AiMode = 'ask' | 'edit';

/** Which document content accompanies a request. Always shown to the user. */
export type AiContextScope = 'selection' | 'document' | 'none';

/**
 * One text block (paragraph, heading, caption, code block...) sent as context.
 * `text` is the editor's inline markdown: **bold**, *italic*, <u>underline</u>,
 * ~~strike~~, <sup>superscript</sup>, <sub>subscript</sub>, `code`, [label](url),
 * $latex$, and "\n" for a hard line break.
 * Block math is sent as type `blockMath` with `$$latex$$` text and is read-only.
 */
export interface AiContextBlock {
  id: string;
  type: string;
  text: string;
}

export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiRequest {
  mode: AiMode;
  instruction: string;
  /** Earlier turns, oldest first. Excludes the current instruction. */
  history: AiChatTurn[];
  context: { scope: AiContextScope; blocks: AiContextBlock[] };
}

export type AiEdit =
  /** Replace the block's text. "\n\n" splits it into several paragraphs. */
  | { op: 'replace'; blockId: string; text: string }
  /** Insert a new block after `blockId`. */
  | { op: 'insert_after'; blockId: string; blockType: 'paragraph' | 'heading'; text: string }
  /** Remove the block. */
  | { op: 'delete'; blockId: string };

export type AiResponse =
  | { kind: 'answer'; text: string }
  /** `summary` is shown in chat; edits become pending suggestions. */
  | { kind: 'edit'; summary: string; edits: AiEdit[] };

export type AiErrorCode =
  | 'not_configured'
  | 'auth'
  | 'rate_limited'
  | 'too_large'
  | 'refused'
  | 'invalid_response'
  | 'network'
  | 'provider';

/** Adapters throw this so the UI can show a specific, actionable message. */
export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AiStatus {
  configured: boolean;
  /** Display name, e.g. "Anthropic Claude". */
  provider: string | null;
  model: string | null;
  /** True for the development mock. The UI labels all of its output. */
  mock: boolean;
  /** Shown to the user when `configured` is false. */
  message?: string;
}

export interface AiRunOptions {
  signal?: AbortSignal;
  /** Receives answer text as it streams. Only called in `ask` mode. */
  onDelta?: (text: string) => void;
}

/** Browser-side boundary to AI. It must never hold provider credentials. */
export interface AiAdapter {
  getStatus(): Promise<AiStatus>;
  run(request: AiRequest, options?: AiRunOptions): Promise<AiResponse>;
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

export type SuggestionKind = 'replace' | 'insert' | 'delete';

/**
 * A pending change. The document JSON never contains suggested text: `from`
 * and `to` are ProseMirror positions in the document of the same snapshot.
 */
export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  from: number;
  to: number;
  /** Content between `from` and `to` when the suggestion was made. */
  original: JSONContent[];
  /** Content that replaces the range on acceptance. */
  replacement: JSONContent[];
  /** The user's instruction that produced the suggestion. */
  instruction: string;
  /** Suggestions from one AI response share a group. */
  groupId: string;
  /** Provider display name, or "Mock AI". */
  author: string;
  mock: boolean;
  createdAt: string;
}

export type SuggestionEvent =
  | { type: 'added'; suggestions: Suggestion[] }
  | { type: 'accepted'; suggestions: Suggestion[]; user: EditorUser | null }
  | { type: 'rejected'; suggestions: Suggestion[]; user: EditorUser | null }
  /** The target text was removed, or a newer suggestion replaced this one. */
  | { type: 'discarded'; suggestions: Suggestion[] }
  /** Undo or redo brought the suggestion back. */
  | { type: 'restored'; suggestions: Suggestion[] };

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type ExportFormat = 'docx' | 'pdf';

export interface ExportRequest {
  format: ExportFormat;
  title: string;
  /** Accepted document state. Pending suggestions are never included. */
  doc: JSONContent;
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  /** Human-readable notes on content that could not be fully represented. */
  warnings: string[];
}

export type ExportService = (request: ExportRequest) => Promise<ExportResult>;

// ---------------------------------------------------------------------------
// Host integration
// ---------------------------------------------------------------------------

export interface EditorUser {
  id: string;
  name: string;
}

export interface EditorSnapshot {
  doc: JSONContent;
  suggestions: Suggestion[];
}

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface ImageUploadResult {
  src: string;
  alt?: string;
}

export interface EditorFeatures {
  headings: boolean;
  lists: boolean;
  customNumbering: boolean;
  alignment: boolean;
  /** Font, size and document font controls. */
  fonts: boolean;
  links: boolean;
  quotes: boolean;
  code: boolean;
  tables: boolean;
  images: boolean;
  math: boolean;
  symbols: boolean;
  pageBreaks: boolean;
  horizontalRules: boolean;
  ai: boolean;
  /** Show accept-all / reject-all. */
  bulkReview: boolean;
  /** Offer File > Import Word document. */
  importDocx: boolean;
  exportDocx: boolean;
  exportPdf: boolean;
}

/** Host-provided entry in the Insert menu. */
export interface InsertAction {
  id: string;
  label: string;
  run: (editor: Editor) => void;
}
