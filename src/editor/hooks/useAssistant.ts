import type { Editor } from '@tiptap/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildSuggestions, collectContext } from '../suggestions/context';
import { getAnchors } from '../suggestions/extension';
import { AiError, type AiAdapter, type AiChatTurn, type AiContextScope, type AiMode, type AiStatus } from '../types';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** What the request included. Kept on the message so it stays auditable. */
  scope?: AiContextScope;
  excerpt?: string;
  mode?: AiMode;
  state: 'pending' | 'done' | 'error' | 'stopped';
  mock?: boolean;
  suggestionCount?: number;
  skippedCount?: number;
}

const HISTORY_TURNS = 12;
const EXCERPT_LENGTH = 90;
const LOADING: AiStatus = { configured: false, provider: null, model: null, mock: false };

export function useAssistant(editor: Editor | null, adapter: AiAdapter | undefined) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const refreshStatus = useCallback(async () => {
    if (!adapter) return;
    setStatus(null);
    try {
      setStatus(await adapter.getStatus());
    } catch (cause) {
      setStatus({ ...LOADING, message: messageOf(cause) });
    }
  }, [adapter]);

  useEffect(() => {
    if (!adapter) return undefined;
    let current = true;
    adapter.getStatus().then(
      (next) => current && setStatus(next),
      (cause) => current && setStatus({ ...LOADING, message: messageOf(cause) }),
    );
    return () => {
      current = false;
      controller.current?.abort();
    };
  }, [adapter]);

  const send = useCallback(
    async (mode: AiMode, instruction: string, scope: AiContextScope) => {
      if (!editor || !adapter || !status?.configured || controller.current) return;
      const requestId = crypto.randomUUID();
      const { blocks, anchors } = collectContext(editor.state, scope);
      const abort = new AbortController();
      controller.current = abort;
      setBusy(true);

      const plain = blocks.map((block) => block.text).join(' ');
      const reply: ChatMessage = { id: requestId, role: 'assistant', text: '', mode, state: 'pending', mock: status.mock };
      const update = (patch: Partial<ChatMessage> | ((m: ChatMessage) => Partial<ChatMessage>)) =>
        setMessages((all) =>
          all.map((m) => (m.id === requestId ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)),
        );
      const history: AiChatTurn[] = messages
        .filter((m) => m.state === 'done' && m.text)
        .slice(-HISTORY_TURNS)
        .map((m) => ({ role: m.role, content: m.text }));
      setMessages((all) => [
        ...all,
        {
          id: `${requestId}-user`,
          role: 'user',
          text: instruction,
          scope,
          mode,
          excerpt: plain.length > EXCERPT_LENGTH ? `${plain.slice(0, EXCERPT_LENGTH).trimEnd()}…` : plain,
          state: 'done',
        },
        reply,
      ]);

      editor.commands.openAiRequest(requestId, anchors);
      try {
        const response = await adapter.run(
          { mode, instruction, history, context: { scope, blocks } },
          { signal: abort.signal, onDelta: (text) => update((m) => ({ text: m.text + text })) },
        );
        if (editor.isDestroyed) return;
        if (response.kind === 'answer') {
          update({ text: response.text, state: 'done' });
          return;
        }
        const { suggestions, skipped } = buildSuggestions(
          editor.state.doc,
          getAnchors(editor.state, requestId),
          response.edits,
          {
            instruction,
            groupId: requestId,
            author: status.mock ? 'Mock AI' : (status.provider ?? 'AI'),
            mock: status.mock,
            createdAt: new Date().toISOString(),
          },
        );
        if (suggestions.length) {
          editor.commands.addSuggestions(suggestions, requestId);
          const first = suggestions.reduce((a, b) => (b.from < a.from ? b : a));
          editor.commands.activateSuggestion(first.id);
          editor.view.dom.querySelector('.is-active')?.scrollIntoView({ block: 'center' });
        }
        update({
          text: response.summary,
          state: 'done',
          suggestionCount: suggestions.length,
          skippedCount: skipped,
        });
      } catch (cause) {
        if (abort.signal.aborted) update({ state: 'stopped' });
        else update({ state: 'error', text: messageOf(cause) });
      } finally {
        if (!editor.isDestroyed) editor.commands.closeAiRequest(requestId);
        controller.current = null;
        setBusy(false);
      }
    },
    [adapter, editor, messages, status],
  );

  const stop = useCallback(() => controller.current?.abort(), []);
  const clear = useCallback(() => setMessages([]), []);

  return { status, messages, busy, send, stop, clear, refreshStatus };
}

export type Assistant = ReturnType<typeof useAssistant>;

function messageOf(cause: unknown): string {
  return cause instanceof AiError ? cause.message : 'The AI request failed. Your document was not changed.';
}
