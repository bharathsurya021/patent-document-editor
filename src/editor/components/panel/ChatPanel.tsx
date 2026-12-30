'use client';

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { ArrowUp, Check, FileText, MessageSquareOff, Square, TextSelect } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { Assistant, ChatMessage } from '../../hooks/useAssistant';
import { getSuggestions } from '../../suggestions/extension';
import type { AiContextScope, AiMode } from '../../types';
import { Button, IconButton, Menu } from '../ui';
import { MessageText } from './MessageText';

const QUICK_EDITS = [
  { label: 'Rewrite', instruction: 'Rewrite this so it reads better, keeping the meaning.' },
  { label: 'Shorten', instruction: 'Shorten this without losing key information.' },
  { label: 'Expand', instruction: 'Expand this with more detail, without inventing facts.' },
  { label: 'Clarify', instruction: 'Make this clearer and easier to understand.' },
];

const SCOPE_LABEL: Record<AiContextScope, string> = {
  selection: 'Selected text',
  document: 'Whole document',
  none: 'No document content',
};
const SCOPE_ICON = { selection: <TextSelect />, document: <FileText />, none: <MessageSquareOff /> };

export interface ChatPanelProps {
  editor: Editor;
  assistant: Assistant;
  allowDocumentContext: boolean;
  canEdit: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onReview: () => void;
}

export function ChatPanel({ editor, assistant, allowDocumentContext, canEdit, inputRef, onReview }: ChatPanelProps) {
  const { status, messages, busy, send, stop, clear, refreshStatus } = assistant;
  const [mode, setMode] = useState<AiMode>('ask');
  const [draft, setDraft] = useState('');
  const [choice, setChoice] = useState<AiContextScope | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const ids = { input: useId(), context: useId() };

  const selected = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { selection, doc } = current.state;
      if (selection.empty) return '';
      return selection.ranges
        .map(({ $from, $to }) => doc.textBetween($from.pos, $to.pos, ' ', ' '))
        .join(' ')
        .trim();
    },
  });

  // Follows accept, reject and undo wherever they happen: page, Review tab or host.
  const pendingByRequest = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const counts: Record<string, number> = {};
      for (const { groupId } of getSuggestions(current.state)) counts[groupId] = (counts[groupId] ?? 0) + 1;
      return counts;
    },
  });

  const available: AiContextScope[] = [
    ...(selected ? (['selection'] as const) : []),
    ...(allowDocumentContext ? (['document'] as const) : []),
    'none',
  ];
  // A selection wins unless the user chose otherwise for this message.
  const scope = choice && available.includes(choice) ? choice : available[0];
  const activeMode: AiMode = canEdit ? mode : 'ask';
  const ready = Boolean(status?.configured);
  const needsContext = activeMode === 'edit' && scope === 'none';

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  const submit = (nextMode: AiMode, instruction: string) => {
    if (!instruction.trim() || busy || !ready || (nextMode === 'edit' && scope === 'none')) return;
    void send(nextMode, instruction.trim(), scope);
    setChoice(null);
  };

  return (
    <section
      className="aie-chat"
      aria-label="AI assistant"
      onFocus={() => editor.commands.showAiContext(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) editor.commands.showAiContext(false);
      }}
    >
      <ProviderNotice assistant={assistant} onRetry={() => void refreshStatus()} />

      <div ref={logRef} className="aie-chat__log" role="log" aria-label="Conversation" tabIndex={0}>
        {messages.length === 0 && ready && (
          <div className="aie-empty">
            <p className="aie-empty__title">Ask about this document</p>
            <p>
              Select a passage to ask what it means or to request a change. Changes arrive as suggestions that you accept
              or reject.
            </p>
          </div>
        )}
        {messages.map((message) => (
          <Message
            key={message.id}
            message={message}
            pending={pendingByRequest[message.id] ?? 0}
            onReview={onReview}
          />
        ))}
      </div>

      {messages.length > 0 && !busy && (
        <div className="aie-chat__tools">
          <Button variant="ghost" size="sm" onClick={clear}>
            New conversation
          </Button>
        </div>
      )}

      <form
        className="aie-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit(activeMode, draft);
          if (ready && !busy && !needsContext) setDraft('');
        }}
      >
        <div className="aie-composer__context" id={ids.context}>
          <Menu
            label={`Context: ${SCOPE_LABEL[scope]}`}
            icon={SCOPE_ICON[scope]}
            disabled={available.length < 2}
            items={available.map((item) => ({
              id: item,
              label: SCOPE_LABEL[item],
              icon: SCOPE_ICON[item],
              checked: item === scope,
              onSelect: () => setChoice(item),
            }))}
          />
          {scope === 'selection' && (
            <p className="aie-composer__excerpt">
              {selected.length > 120 ? `${selected.slice(0, 120).trimEnd()}…` : selected}
            </p>
          )}
        </div>

        {canEdit && scope !== 'none' && (
          <div className="aie-composer__quick" role="group" aria-label="Quick edits">
            {QUICK_EDITS.map(({ label, instruction }) => (
              <Button key={label} size="sm" disabled={!ready || busy} onClick={() => submit('edit', instruction)}>
                {label}
              </Button>
            ))}
          </div>
        )}

        <label className="aie-sr-only" htmlFor={ids.input}>
          Message to the assistant
        </label>
        <textarea
          id={ids.input}
          ref={inputRef}
          className="aie-input aie-composer__input"
          rows={3}
          value={draft}
          disabled={!ready}
          aria-describedby={ids.context}
          placeholder={activeMode === 'ask' ? 'Ask a question' : 'Describe the change you want'}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />

        <div className="aie-composer__bar">
          <fieldset className="aie-segmented" disabled={!canEdit}>
            <legend className="aie-sr-only">What the assistant should do</legend>
            {(['ask', 'edit'] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${ids.input}-mode`}
                  checked={activeMode === value}
                  onChange={() => setMode(value)}
                />
                <span>{value === 'ask' ? 'Ask' : 'Suggest edits'}</span>
              </label>
            ))}
          </fieldset>
          {busy ? (
            <IconButton label="Stop" icon={<Square />} onClick={stop} />
          ) : (
            <IconButton
              type="submit"
              label="Send"
              className="aie-send"
              icon={<ArrowUp />}
              disabled={!ready || !draft.trim() || needsContext}
            />
          )}
        </div>
        {needsContext && <p className="aie-composer__hint">Select the text you want changed first.</p>}
      </form>
    </section>
  );
}

function ProviderNotice({ assistant, onRetry }: { assistant: Assistant; onRetry: () => void }) {
  const { status } = assistant;
  if (!status) return <p className="aie-provider">Checking AI availability…</p>;
  if (!status.configured) {
    return (
      <div className="aie-callout" role="status">
        <p className="aie-callout__title">AI is not configured</p>
        <p>{(status.message ?? 'No AI provider is available.').replace(/^AI is not configured\.\s*/, '')} Everything else in the editor still works.</p>
        <Button size="sm" onClick={onRetry}>
          Check again
        </Button>
      </div>
    );
  }
  if (status.mock) {
    return (
      <p className="aie-callout" role="status">
        <strong>Mock AI.</strong> Replies are canned development output, not from a real model.
      </p>
    );
  }
  return (
    <p className="aie-provider">
      {status.provider}
      {status.model ? ` · ${status.model}` : ''}
    </p>
  );
}

interface MessageProps {
  message: ChatMessage;
  /** Suggestions from this reply that still await a decision. */
  pending: number;
  onReview: () => void;
}

function Message({ message, pending, onReview }: MessageProps) {
  if (message.role === 'user') {
    return (
      <article className="aie-msg aie-msg--user" aria-label="You">
        <p>{message.text}</p>
        <p className="aie-msg__meta">
          {SCOPE_LABEL[message.scope ?? 'none']}
          {message.scope === 'selection' && message.excerpt ? `: “${message.excerpt}”` : ''}
        </p>
      </article>
    );
  }
  const count = message.suggestionCount;
  return (
    <article className={`aie-msg aie-msg--${message.state}`} aria-label="Assistant" aria-busy={message.state === 'pending'}>
      {message.mock && <span className="aie-tag">Mock</span>}
      {message.text && <MessageText text={message.text} />}
      {message.state === 'pending' && !message.text && (
        <p className="aie-msg__pending">{message.mode === 'edit' ? 'Preparing suggestions…' : 'Thinking…'}</p>
      )}
      {message.state === 'stopped' && <p className="aie-msg__meta">Stopped. The document was not changed.</p>}
      {pending > 0 && (
        <Button size="sm" onClick={onReview}>
          Review {pending} {pending === 1 ? 'suggestion' : 'suggestions'}
        </Button>
      )}
      {Boolean(count) && pending === 0 && (
        <p className="aie-msg__reviewed">
          <Check aria-hidden="true" /> Reviewed
        </p>
      )}
      {count === 0 && <p className="aie-msg__meta">No changes suggested.</p>}
      {Boolean(message.skippedCount) && (
        <p className="aie-msg__meta">
          {message.skippedCount} skipped because the text changed while the assistant was working.
        </p>
      )}
    </article>
  );
}
