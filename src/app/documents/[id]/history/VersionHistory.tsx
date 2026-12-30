'use client';

import { useState } from 'react';
import { AiEditor, type JSONContent } from '@/editor';
import type { VersionKind, VersionSummary } from '@/server/documents/types';
import { messageOf, restoreVersion } from '../../api';
import { LocalTime } from '../../LocalTime';
import { useFreshPage } from '../../useFreshPage';

const NOTES: Record<Exclude<VersionKind, 'named'>, string | null> = {
  auto: null,
  restored: 'Before an earlier version was restored',
  conflict: 'Not saved: changed in another tab',
};

interface Props {
  id: string;
  title: string;
  updatedAt: string;
  versions: VersionSummary[];
  /** Null for the current text. */
  selected: string | null;
  doc: JSONContent;
}

export function VersionHistory({ id, title, updatedAt, versions, selected, doc }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const page = `/documents/${id}/history`;
  useFreshPage();

  const restore = async (version: string) => {
    setBusy(true);
    setError(null);
    try {
      await restoreVersion(id, version);
      window.location.assign(`/documents/${id}`);
    } catch (cause) {
      setError(messageOf(cause));
      setBusy(false);
    }
  };

  return (
    <div className="app-page">
      <nav className="app-bar" aria-label="Document">
        <a href={`/documents/${id}`}>Back to the document</a>
        {error && <span role="alert">{error}</span>}
        {selected && (
          <button
            type="button"
            className="app-button app-button--primary"
            disabled={busy}
            onClick={() => void restore(selected)}
          >
            Restore this version
          </button>
        )}
      </nav>
      <div className="app-history">
        <aside className="app-history__list">
          <h2>Version history</h2>
          <ul>
            <li>
              <a href={page} aria-current={selected ? undefined : 'page'}>
                Current version
                <small>
                  <LocalTime value={updatedAt} />
                </small>
              </a>
            </li>
            {versions.map((version) => (
              <li key={version.id}>
                <a href={`${page}?version=${version.id}`} aria-current={selected === version.id ? 'page' : undefined}>
                  <VersionLabel version={version} />
                </a>
              </li>
            ))}
          </ul>
          <p>Earlier versions are kept about every ten minutes while you edit, and thinned out as they get older. To keep one for good, choose File, Save version in the document.</p>
        </aside>
        <main className="app-history__preview">
          <AiEditor title={title} initialContent={doc} readOnly />
        </main>
      </div>
    </div>
  );
}

function VersionLabel({ version: { kind, name, savedAt } }: { version: VersionSummary }) {
  const time = <LocalTime value={savedAt} />;
  if (kind === 'named') {
    return (
      <>
        <strong>{name ?? 'Named version'}</strong>
        <small>{time}</small>
      </>
    );
  }
  return (
    <>
      {time}
      {NOTES[kind] && <small>{NOTES[kind]}</small>}
    </>
  );
}
