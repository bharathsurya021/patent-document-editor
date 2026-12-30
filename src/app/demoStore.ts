import type { EditorSnapshot, ImageUploadResult } from '@/editor';

/**
 * Stand-in for a host's backend. Local storage keeps the demo working across
 * reloads on one machine. It is NOT production persistence: a real host sends
 * the snapshot to its own API.
 */
const KEY = 'ai-editor-demo';
const TITLE_KEY = 'ai-editor-demo-title';

export function loadDemoDocument(): EditorSnapshot | null {
  try {
    const stored = localStorage.getItem(KEY);
    return stored ? (JSON.parse(stored) as EditorSnapshot) : null;
  } catch {
    return null;
  }
}

export async function saveDemoDocument(snapshot: EditorSnapshot): Promise<void> {
  try {
    localStorage.setItem(KEY, JSON.stringify(snapshot));
  } catch {
    throw new Error('Demo storage is full. Export the document to keep your work.');
  }
}

export function clearDemoDocument(): void {
  localStorage.removeItem(KEY);
  localStorage.removeItem(TITLE_KEY);
}

export function loadDemoTitle(): string | null {
  try {
    return localStorage.getItem(TITLE_KEY);
  } catch {
    return null;
  }
}

export function saveDemoTitle(title: string): void {
  try {
    localStorage.setItem(TITLE_KEY, title);
  } catch {
    // The name still applies until the page is closed.
  }
}

/** Embeds the image in the document. A real host uploads it and returns a URL. */
export function embedDemoImage(file: File): Promise<ImageUploadResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ src: String(reader.result), alt: '' });
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}
