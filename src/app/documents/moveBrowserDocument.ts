import type { EditorSnapshot } from '@/editor';
import { createDocument } from './api';

/** Earlier builds kept one document in the browser under these keys. */
const KEY = 'ai-editor-demo';
const TITLE_KEY = 'ai-editor-demo-title';
const MOVED_KEY = 'ai-editor-demo-moved';

let running: Promise<string | null> | undefined;

/**
 * Copies that document to the stored ones, once, and returns its name.
 * The original stays in the browser.
 */
export function moveBrowserDocument(): Promise<string | null> {
  // React runs effects twice in development; both must share one copy.
  return (running ??= move());
}

async function move(): Promise<string | null> {
  const stored = localStorage.getItem(KEY);
  if (!stored || localStorage.getItem(MOVED_KEY)) return null;
  const title = localStorage.getItem(TITLE_KEY)?.trim() || 'Self-regulating irrigation valve';
  const id = await createDocument(title, JSON.parse(stored) as EditorSnapshot);
  localStorage.setItem(MOVED_KEY, id);
  return title;
}
