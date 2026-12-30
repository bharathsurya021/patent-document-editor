'use client';

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { useEditorState } from '@tiptap/react';
import { useRef, useState } from 'react';
import { contentOf, isApplicable } from '../../suggestions/apply';
import { hunksOf } from '../../suggestions/decorations';
import { suggestionKey } from '../../suggestions/extension';
import type { Suggestion } from '../../types';
import { Button } from '../ui';

const KIND_LABEL = { replace: 'Change', insert: 'Addition', delete: 'Removal' } as const;
const CONTEXT_CHARS = 28;

export function ReviewPanel({ editor, canReview, bulk }: { editor: Editor; canReview: boolean; bulk: boolean }) {
  const { suggestions, activeId, doc } = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const state = suggestionKey.getState(current.state);
      return {
        suggestions: state?.suggestions ?? [],
        activeId: state?.activeId ?? null,
        doc: current.state.doc,
      };
    },
    equalityFn: (a, b) => a.suggestions === b?.suggestions && a.activeId === b?.activeId && a.doc === b?.doc,
  });
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const sorted = [...suggestions].sort((a, b) => a.from - b.from);
  const applicable = new Set(sorted.filter((s) => isApplicable(doc, s)).map((s) => s.id));

  const resolve = (action: 'accept' | 'reject', id: string | 'all') => {
    const index = sorted.findIndex((s) => s.id === id);
    const ids = id === 'all' ? 'all' : [id];
    if (action === 'accept') editor.commands.acceptSuggestions(ids);
    else editor.commands.rejectSuggestions(ids);

    const left = suggestionKey.getState(editor.state)?.suggestions.length ?? 0;
    setAnnouncement(`${action === 'accept' ? 'Accepted' : 'Rejected'}. ${left} pending.`);
    // The pressed button is gone; keep keyboard users in the list.
    requestAnimationFrame(() => {
      const items = listRef.current?.querySelectorAll<HTMLElement>('[data-focus]');
      (items?.[Math.min(Math.max(index, 0), items.length - 1)] ?? headingRef.current)?.focus();
    });
  };

  return (
    <section className="aie-review" aria-label="Review suggestions">
      <header className="aie-review__header">
        <h2 ref={headingRef} tabIndex={-1}>
          {sorted.length ? `${sorted.length} pending` : 'No pending suggestions'}
        </h2>
        {bulk && canReview && sorted.length > 1 && (
          <div className="aie-review__bulk">
            <Button size="sm" disabled={!applicable.size} onClick={() => resolve('accept', 'all')}>
              Accept all
            </Button>
            <Button size="sm" onClick={() => resolve('reject', 'all')}>
              Reject all
            </Button>
          </div>
        )}
      </header>
      <p className="aie-sr-only" role="status">
        {announcement}
      </p>
      {sorted.length === 0 && (
        <div className="aie-empty">
          <p>When you ask the assistant for edits, each proposed change is listed here for you to accept or reject.</p>
        </div>
      )}
      <ol ref={listRef} className="aie-review__list">
        {sorted.map((suggestion) => (
          <li
            key={suggestion.id}
            className={`aie-suggestion${suggestion.id === activeId ? ' is-active' : ''}`}
            aria-current={suggestion.id === activeId || undefined}
          >
            <button
              type="button"
              data-focus
              className="aie-suggestion__jump"
              onClick={() => editor.commands.activateSuggestion(suggestion.id, true)}
            >
              <span className="aie-suggestion__kind">
                {KIND_LABEL[suggestion.kind]}
                {suggestion.mock && <span className="aie-tag">Mock</span>}
                {!applicable.has(suggestion.id) && <span className="aie-tag aie-tag--warn">Outdated</span>}
              </span>
              <Preview doc={doc} suggestion={suggestion} />
            </button>
            {!applicable.has(suggestion.id) && (
              <p className="aie-suggestion__note">
                This text was edited after the suggestion was made. Undo your edit to accept it, or dismiss it.
              </p>
            )}
            {canReview && (
              <div className="aie-suggestion__actions">
                {applicable.has(suggestion.id) && (
                  <Button size="sm" variant="primary" onClick={() => resolve('accept', suggestion.id)}>
                    Accept
                  </Button>
                )}
                <Button size="sm" onClick={() => resolve('reject', suggestion.id)}>
                  {applicable.has(suggestion.id) ? 'Reject' : 'Dismiss'}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Preview({ doc, suggestion }: { doc: PMNode; suggestion: Suggestion }) {
  const original = contentOf(doc, suggestion.original);
  const plain = (fragment: typeof original, from = 0, to = fragment.size) =>
    fragment.textBetween(from, to, ' ', (leaf) => (leaf.type.name === 'inlineMath' ? leaf.attrs.latex : ' '));

  if (suggestion.kind !== 'replace') {
    const Tag = suggestion.kind === 'insert' ? 'ins' : 'del';
    return (
      <span className="aie-suggestion__preview">
        <Tag>{plain(suggestion.kind === 'insert' ? contentOf(doc, suggestion.replacement) : original)}</Tag>
      </span>
    );
  }
  const hunks = hunksOf(doc, suggestion);
  return (
    <span className="aie-suggestion__preview">
      {hunks.map((hunk, i) => {
        const before = plain(original, hunks[i - 1]?.to ?? 0, hunk.from);
        const isLast = i === hunks.length - 1;
        return (
          <span key={i}>
            {before.length > CONTEXT_CHARS ? `…${before.slice(-CONTEXT_CHARS)}` : before}
            {hunk.to > hunk.from && <del>{plain(original, hunk.from, hunk.to)}</del>}
            {hunk.insert.size > 0 && <ins>{plain(hunk.insert)}</ins>}
            {isLast && plain(original, hunk.to).slice(0, CONTEXT_CHARS)}
            {isLast && original.size - hunk.to > CONTEXT_CHARS && '…'}
          </span>
        );
      })}
    </span>
  );
}
