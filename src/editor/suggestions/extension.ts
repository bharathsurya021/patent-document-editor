import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import type { Suggestion, SuggestionEvent } from '../types';
import type { Anchor } from './context';
import { applySuggestions, isApplicable } from './apply';
import { buildDecorations } from './decorations';

/** Suggestion events as the engine knows them; the host layer adds the user. */
export interface EngineEvent {
  type: SuggestionEvent['type'];
  suggestions: Suggestion[];
}

interface Snapshot {
  doc: PMNode;
  suggestions: Suggestion[];
}

export interface SuggestionState {
  suggestions: Suggestion[];
  /** Context ranges of AI requests that are still running. */
  anchors: Record<string, Anchor[]>;
  activeId: string | null;
  /** Keeps the selection visible while focus is in the chat. */
  showContext: boolean;
  events: Array<{ seq: number; event: EngineEvent }>;
  /** Suggestion sets around document changes that resolved some, for undo. */
  history: Snapshot[];
  rejectedIds: ReadonlySet<string>;
  decorations: DecorationSet;
}

type Action =
  | { type: 'add'; suggestions: Suggestion[]; closes?: string }
  | { type: 'load'; suggestions: Suggestion[] }
  | { type: 'accept' | 'reject'; ids: string[] }
  | { type: 'open'; requestId: string; anchors: Anchor[] }
  | { type: 'close'; requestId: string }
  | { type: 'activate'; id: string | null }
  | { type: 'showContext'; value: boolean };

export const suggestionKey = new PluginKey<SuggestionState>('aiSuggestions');

const MAX_EVENTS = 50;
const MAX_HISTORY = 60;
const NO_SUGGESTIONS: Suggestion[] = [];

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    aiSuggestions: {
      addSuggestions: (suggestions: Suggestion[], requestId?: string) => ReturnType;
      /** Replaces all pending suggestions, e.g. when the host loads a document. */
      loadSuggestions: (suggestions: Suggestion[]) => ReturnType;
      /** Applies suggestions. Outdated ones are left pending. */
      acceptSuggestions: (ids: string[] | 'all') => ReturnType;
      rejectSuggestions: (ids: string[] | 'all') => ReturnType;
      /** Highlights a suggestion and optionally scrolls to it. */
      activateSuggestion: (id: string | null, scroll?: boolean) => ReturnType;
      openAiRequest: (requestId: string, anchors: Anchor[]) => ReturnType;
      closeAiRequest: (requestId: string) => ReturnType;
      showAiContext: (value: boolean) => ReturnType;
    };
  }
}

export interface SuggestionOptions {
  onEvent?: (event: EngineEvent) => void;
}

export const SuggestionExtension = Extension.create<SuggestionOptions, { lastSeq: number }>({
  name: 'aiSuggestions',

  addOptions: () => ({ onEvent: undefined }),
  addStorage: () => ({ lastSeq: 0 }),

  addCommands() {
    const dispatchAction =
      (action: Action) =>
      ({ tr, dispatch }: { tr: Transaction; dispatch?: unknown }) => {
        if (dispatch) tr.setMeta(suggestionKey, action).setMeta('addToHistory', false);
        return true;
      };
    const pending = (state: EditorState, ids: string[] | 'all') =>
      getSuggestions(state).filter((s) => ids === 'all' || ids.includes(s.id));

    return {
      addSuggestions: (suggestions, closes) => dispatchAction({ type: 'add', suggestions, closes }),
      loadSuggestions: (suggestions) => dispatchAction({ type: 'load', suggestions }),
      openAiRequest: (requestId, anchors) => dispatchAction({ type: 'open', requestId, anchors }),
      closeAiRequest: (requestId) => dispatchAction({ type: 'close', requestId }),
      showAiContext: (value) => dispatchAction({ type: 'showContext', value }),

      acceptSuggestions:
        (ids) =>
        ({ state, tr, dispatch }) => {
          const targets = pending(state, ids).filter((s) => isApplicable(state.doc, s));
          if (!targets.length) return false;
          if (dispatch) {
            applySuggestions(tr, targets);
            tr.setMeta(suggestionKey, { type: 'accept', ids: targets.map((s) => s.id) } satisfies Action);
          }
          return true;
        },

      rejectSuggestions:
        (ids) =>
        ({ state, tr, dispatch }) => {
          const targets = pending(state, ids).map((s) => s.id);
          if (!targets.length) return false;
          return dispatchAction({ type: 'reject', ids: targets })({ tr, dispatch });
        },

      activateSuggestion:
        (id, scroll = false) =>
        ({ state, tr, dispatch }) => {
          const target = getSuggestions(state).find((s) => s.id === id);
          if (id && !target) return false;
          if (dispatch) {
            dispatchAction({ type: 'activate', id })({ tr, dispatch });
            if (target && scroll) {
              tr.setSelection(TextSelection.near(tr.doc.resolve(target.from))).scrollIntoView();
            }
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin<SuggestionState>({
        key: suggestionKey,
        state: {
          init: () => ({
            suggestions: NO_SUGGESTIONS,
            anchors: {},
            activeId: null,
            showContext: false,
            events: [],
            history: [],
            rejectedIds: new Set(),
            decorations: DecorationSet.empty,
          }),
          apply: (tr, previous) => {
            const next = reduce(previous, tr);
            if (next === previous && !(tr.selectionSet && previous.showContext)) return previous;
            return {
              ...next,
              decorations: buildDecorations(tr.doc, tr.selection, next, {
                canReview: () => editor.isEditable,
                accept: (id) => editor.commands.acceptSuggestions([id]),
                reject: (id) => editor.commands.rejectSuggestions([id]),
              }),
            };
          },
        },
        props: { decorations: (state) => suggestionKey.getState(state)?.decorations },
      }),
    ];
  },

  onTransaction() {
    const state = suggestionKey.getState(this.editor.state);
    if (!state) return;
    const fresh = state.events.filter(({ seq }) => seq > this.storage.lastSeq);
    if (!fresh.length) return;
    this.storage.lastSeq = fresh[fresh.length - 1].seq;
    for (const { event } of fresh) this.options.onEvent?.(event);
  },
});

export function getSuggestions(state: EditorState): Suggestion[] {
  return suggestionKey.getState(state)?.suggestions ?? NO_SUGGESTIONS;
}

export function getAnchors(state: EditorState, requestId: string): Anchor[] {
  return suggestionKey.getState(state)?.anchors[requestId] ?? [];
}

function reduce(previous: SuggestionState, tr: Transaction): SuggestionState {
  const action = tr.getMeta(suggestionKey) as Action | undefined;
  if (!action && !tr.docChanged) return previous;

  const events: EngineEvent[] = [];
  const emit = (type: EngineEvent['type'], suggestions: Suggestion[]) => {
    if (suggestions.length) events.push({ type, suggestions });
  };
  let state = previous;

  if (tr.docChanged) {
    const accepted = action?.type === 'accept' ? new Set(action.ids) : new Set<string>();
    const mapped = mapSuggestions(previous.suggestions, tr, accepted);
    emit('discarded', mapped.discarded);
    let { suggestions } = mapped;

    // Undo and redo rebuild a document we have seen; bring its suggestions back.
    const isUndoOrRedo = Boolean(tr.getMeta('history$'));
    const seen = isUndoOrRedo ? previous.history.findLast(({ doc }) => doc.eq(tr.doc)) : undefined;
    if (seen) {
      const known = new Set(suggestions.map((s) => s.id));
      const wanted = new Set(seen.suggestions.map((s) => s.id));
      const restored = seen.suggestions.filter((s) => !known.has(s.id) && !previous.rejectedIds.has(s.id));
      const alreadyResolved = new Set(
        previous.history.flatMap((entry) => entry.suggestions.map((s) => s.id)),
      );
      // Redoing an acceptance: known before, absent from the document we return to.
      const redone = suggestions.filter((s) => !wanted.has(s.id) && alreadyResolved.has(s.id));
      emit('restored', restored);
      emit('accepted', redone);
      suggestions = [...suggestions.filter((s) => !redone.includes(s)), ...restored].sort(
        (a, b) => a.from - b.from,
      );
    }

    const resolvedSome = accepted.size > 0 || mapped.discarded.length > 0;
    state = {
      ...state,
      suggestions,
      anchors: mapAnchors(previous.anchors, tr),
      history: resolvedSome
        ? [
            ...previous.history,
            { doc: tr.before, suggestions: previous.suggestions },
            { doc: tr.doc, suggestions },
          ].slice(-MAX_HISTORY)
        : previous.history,
    };
  }

  switch (action?.type) {
    case 'add': {
      const superseded = state.suggestions.filter((old) => action.suggestions.some((s) => overlaps(old, s)));
      emit('discarded', superseded);
      emit('added', action.suggestions);
      state = {
        ...state,
        suggestions: [...state.suggestions.filter((s) => !superseded.includes(s)), ...action.suggestions],
        anchors: action.closes ? omit(state.anchors, action.closes) : state.anchors,
      };
      break;
    }
    case 'load':
      state = { ...state, suggestions: action.suggestions, anchors: {}, history: [], activeId: null };
      break;
    case 'accept':
      emit('accepted', previous.suggestions.filter((s) => action.ids.includes(s.id)));
      break;
    case 'reject':
      emit('rejected', state.suggestions.filter((s) => action.ids.includes(s.id)));
      state = {
        ...state,
        suggestions: state.suggestions.filter((s) => !action.ids.includes(s.id)),
        rejectedIds: new Set([...state.rejectedIds, ...action.ids]),
      };
      break;
    case 'open':
      state = { ...state, anchors: { ...state.anchors, [action.requestId]: action.anchors } };
      break;
    case 'close':
      state = { ...state, anchors: omit(state.anchors, action.requestId) };
      break;
    case 'activate':
      state = { ...state, activeId: action.id };
      break;
    case 'showContext':
      state = { ...state, showContext: action.value };
      break;
  }

  let seq = state.events[state.events.length - 1]?.seq ?? 0;
  return {
    ...state,
    activeId: state.suggestions.some((s) => s.id === state.activeId) ? state.activeId : null,
    events: events.length
      ? [...state.events, ...events.map((event) => ({ seq: (seq += 1), event }))].slice(-MAX_EVENTS)
      : state.events,
  };
}

function mapSuggestions(suggestions: Suggestion[], tr: Transaction, accepted: ReadonlySet<string>) {
  const kept: Suggestion[] = [];
  const discarded: Suggestion[] = [];
  suggestions.forEach((suggestion, index) => {
    if (accepted.has(suggestion.id)) return;
    if (suggestion.from === suggestion.to) {
      // Insertions at one point keep their order when a later one is accepted.
      const before = suggestions.some(
        (other, i) => i > index && accepted.has(other.id) && other.from === suggestion.from,
      );
      const result = tr.mapping.mapResult(suggestion.from, before ? -1 : 1);
      if (result.deletedAcross) discarded.push(suggestion);
      else kept.push({ ...suggestion, from: result.pos, to: result.pos });
      return;
    }
    const from = tr.mapping.map(suggestion.from, 1);
    const to = tr.mapping.map(suggestion.to, -1);
    if (from >= to) discarded.push(suggestion);
    else kept.push({ ...suggestion, from, to });
  });
  return { suggestions: kept, discarded };
}

function mapAnchors(anchors: Record<string, Anchor[]>, tr: Transaction): Record<string, Anchor[]> {
  return Object.fromEntries(
    Object.entries(anchors).map(([id, list]) => [
      id,
      list.map((anchor) => ({
        ...anchor,
        from: tr.mapping.map(anchor.from, 1),
        to: tr.mapping.map(anchor.to, -1),
      })),
    ]),
  );
}

function overlaps(a: Suggestion, b: Suggestion): boolean {
  if (a.from === a.to && b.from === b.to) return false;
  return a.from < b.to && b.from < a.to;
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  void _removed;
  return rest;
}
