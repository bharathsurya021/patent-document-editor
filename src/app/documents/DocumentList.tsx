'use client';

import { FileText, FileUp, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { importDocx, ImportError, type JSONContent } from '@/editor';
import type { DocumentSummary } from '@/server/documents/types';
import { sampleDocument } from '../sampleDocument';
import { createDocument, destroyDocument, messageOf, setDeleted, uploadImage } from './api';
import { LocalTime } from './LocalTime';
import { moveBrowserDocument } from './moveBrowserDocument';
import { useFreshPage } from './useFreshPage';

interface Props {
  documents: DocumentSummary[];
  deleted: DocumentSummary[];
  /** Number of stored documents whose file is damaged. */
  unreadable: number;
}

interface Notice {
  tone: 'info' | 'error';
  content: ReactNode;
}

const BLANK: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };
const open = (id: string) => window.location.assign(`/documents/${id}`);

export function DocumentList({ documents, deleted, unreadable }: Props) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  useFreshPage();

  useEffect(() => {
    moveBrowserDocument().then(
      (title) => {
        if (!title) return;
        setNotice({ tone: 'info', content: <p>“{title}” was kept in this browser only. It is now stored with your documents.</p> });
        router.refresh();
      },
      (cause) =>
        setNotice({
          tone: 'error',
          content: <p>The document kept in this browser could not be stored. It is still in the browser. {messageOf(cause)}</p>,
        }),
    );
  }, [router]);

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setNotice(null);
    try {
      await task();
    } catch (cause) {
      setNotice({ tone: 'error', content: <p>{messageOf(cause)}</p> });
    } finally {
      setBusy(false);
    }
  };
  const create = (title: string, doc: JSONContent) =>
    run(async () => open(await createDocument(title, { doc, suggestions: [] })));
  const change = (task: () => Promise<unknown>) =>
    run(async () => {
      await task();
      router.refresh();
    });

  const importFile = (file: File) =>
    run(async () => {
      setNotice({ tone: 'info', content: <p>Importing {file.name}…</p> });
      const { doc, warnings } = await importDocx(file, { onImageUpload: uploadImage }).catch((cause: unknown) => {
        if (cause instanceof ImportError) throw cause;
        console.error('Import failed', cause);
        throw new Error('This Word file could not be imported.');
      });
      const id = await createDocument(file.name.replace(/\.docx$/i, '').trim() || 'Imported document', { doc, suggestions: [] });
      if (!warnings.length) return open(id);
      setNotice({
        tone: 'info',
        content: (
          <>
            <p>
              Imported {file.name} with notes. <a href={`/documents/${id}`}>Open the document</a>
            </p>
            <ul>
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </>
        ),
      });
      router.refresh();
    });

  return (
    <div className="app-list">
      <header className="app-list__header">
        <h1>Documents</h1>
        <button type="button" className="app-button" disabled={busy} onClick={() => fileInput.current?.click()}>
          <FileUp aria-hidden="true" /> Import Word document
        </button>
        <button
          type="button"
          className="app-button app-button--primary"
          disabled={busy}
          onClick={() => void create('Untitled document', BLANK)}
        >
          <Plus aria-hidden="true" /> New document
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Lets the same file be chosen again.
            event.target.value = '';
            if (file) void importFile(file);
          }}
        />
      </header>
      <main>
        {notice && (
          <div className={`app-notice app-notice--${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
            {notice.content}
          </div>
        )}
        {unreadable > 0 && (
          <div className="app-notice app-notice--error" role="alert">
            <p>
              {unreadable === 1 ? 'One document' : `${unreadable} documents`} could not be read. The files were left as
              they are, in the documents folder.
            </p>
          </div>
        )}
        {documents.length ? (
          <ul className="app-documents" aria-label="Documents">
            {documents.map(({ id, title, updatedAt }) => (
              <li key={id}>
                <FileText aria-hidden="true" />
                <a href={`/documents/${id}`}>{title}</a>
                <span className="app-documents__date">
                  Edited <LocalTime value={updatedAt} />
                </span>
                <button
                  type="button"
                  className="app-icon-button"
                  aria-label={`Delete ${title}`}
                  title="Delete"
                  disabled={busy}
                  onClick={() => void change(() => setDeleted(id, true))}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="app-empty">
            <h2>No documents yet</h2>
            <p>Start with a new document, import a Word file, or look around in a sample patent draft.</p>
            <button
              type="button"
              className="app-button"
              disabled={busy}
              onClick={() => void create('Self-regulating irrigation valve', sampleDocument)}
            >
              Open the sample
            </button>
          </div>
        )}
        {deleted.length > 0 && (
          <details className="app-deleted">
            <summary>Recently deleted ({deleted.length})</summary>
            <ul className="app-documents" aria-label="Recently deleted">
              {deleted.map(({ id, title, deletedAt }) => (
                <li key={id}>
                  <FileText aria-hidden="true" />
                  <span className="app-documents__name">{title}</span>
                  <span className="app-documents__date">Deleted {deletedAt && <LocalTime value={deletedAt} />}</span>
                  <button
                    type="button"
                    className="app-button"
                    aria-label={`Restore ${title}`}
                    disabled={busy}
                    onClick={() => void change(() => setDeleted(id, false))}
                  >
                    <RotateCcw aria-hidden="true" /> Restore
                  </button>
                  <button
                    type="button"
                    className="app-button app-button--danger"
                    aria-label={`Delete ${title} permanently`}
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`Delete “${title}” and its version history permanently? This cannot be undone.`)) return;
                      void change(() => destroyDocument(id));
                    }}
                  >
                    Delete permanently
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </div>
  );
}
