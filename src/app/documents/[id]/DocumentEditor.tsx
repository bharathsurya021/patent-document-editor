'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  AiEditor,
  createHttpAiAdapter,
  exportDocument,
  type AiEditorHandle,
  type EditorSnapshot,
  type InsertAction,
} from '@/editor';
import type { StoredDocument } from '@/server/documents/types';
import { messageOf, renameDocument, saveDocument, saveVersion, saveVersionCopy, uploadImage } from '../api';
import { useFreshPage } from '../useFreshPage';

const ai = createHttpAiAdapter({ endpoint: '/api/ai' });
const AUTOSAVE_DELAY_MS = 1500;
const INSERT_ACTIONS: InsertAction[] = [
  {
    id: 'date',
    label: "Today's date",
    run: (editor) =>
      editor.chain().focus().insertContent(new Date().toLocaleDateString(undefined, { dateStyle: 'long' })).run(),
  },
];

interface Props {
  stored: StoredDocument;
  /** Also store a Word file of every named version. */
  copyVersions: boolean;
}

/** Example host: loads and saves one document, stores its pictures and connects the AI endpoint. */
export function DocumentEditor({ stored, copyVersions }: Props) {
  const editor = useRef<AiEditorHandle>(null);
  /** What the next save is based on. The server refuses it if another tab saved since. */
  const revision = useRef(stored.revision);
  const [tab] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(stored.title);
  const [problem, setProblem] = useState<string | null>(null);
  useFreshPage();

  useEffect(() => {
    document.title = title;
  }, [title]);

  useEffect(() => {
    const saveWhenHidden = () => {
      if (document.visibilityState === 'hidden' && editor.current?.hasUnsavedChanges()) void editor.current.save();
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (editor.current?.hasUnsavedChanges()) event.preventDefault();
    };
    document.addEventListener('visibilitychange', saveWhenHidden);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', saveWhenHidden);
      window.removeEventListener('beforeunload', warn);
    };
  }, []);

  const save = async (snapshot: EditorSnapshot) => {
    revision.current = await saveDocument(stored.id, { snapshot, revision: revision.current, tab });
  };

  const rename = async (next: string) => {
    setTitle(next);
    try {
      await renameDocument(stored.id, next);
      setProblem(null);
    } catch (cause) {
      setProblem(`The new name was not saved. ${messageOf(cause)}`);
    }
  };

  const keepVersion = async (name: string, snapshot: EditorSnapshot) => {
    const version = await saveVersion(stored.id, name, snapshot);
    if (!copyVersions) return;
    try {
      const { blob } = await exportDocument({ format: 'docx', title, doc: snapshot.doc });
      await saveVersionCopy(stored.id, version, blob);
      setProblem(null);
    } catch (cause) {
      // Not a failure of the version: saving it again would add a second one.
      setProblem(`“${name}” is in Version history, but its Word copy was not stored. ${messageOf(cause)}`);
    }
  };

  /** Saves first. If that fails, the browser asks before it leaves the page. */
  const leave = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const { href } = event.currentTarget;
    if (editor.current?.hasUnsavedChanges()) await editor.current.save();
    window.location.assign(href);
  };

  return (
    <div className="app-page">
      <nav className="app-bar" aria-label="Document">
        <a href="/" onClick={(event) => void leave(event)}>
          All documents
        </a>
        <a href={`/documents/${stored.id}/history`} onClick={(event) => void leave(event)}>
          Version history
        </a>
        {problem && <span role="alert">{problem}</span>}
      </nav>
      <main className="app-page__editor">
        <AiEditor
          ref={editor}
          title={title}
          onTitleChange={(next) => void rename(next)}
          initialContent={stored.snapshot.doc}
          initialSuggestions={stored.snapshot.suggestions}
          onSave={save}
          autosaveDelay={AUTOSAVE_DELAY_MS}
          onSaveVersion={keepVersion}
          onImageUpload={uploadImage}
          ai={ai}
          allowDocumentContext
          insertActions={INSERT_ACTIONS}
        />
      </main>
    </div>
  );
}
