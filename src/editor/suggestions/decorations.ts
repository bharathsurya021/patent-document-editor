import { DOMSerializer, type Fragment, type Node as PMNode } from '@tiptap/pm/model';
import type { Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import katex from 'katex';
import type { Suggestion } from '../types';
import { contentOf, isApplicable } from './apply';
import { diffInline, type Hunk } from './diff';

interface ReviewActions {
  canReview: () => boolean;
  accept: (id: string) => void;
  reject: (id: string) => void;
}

interface View {
  suggestions: Suggestion[];
  activeId: string | null;
  showContext: boolean;
}

// Keyed by the replacement array, which survives position mapping.
const hunkCache = new WeakMap<object, Hunk[]>();

export function buildDecorations(
  doc: PMNode,
  selection: Selection,
  view: View,
  actions: ReviewActions,
): DecorationSet {
  const decorations: Decoration[] = [];

  view.suggestions.forEach((suggestion, index) => {
    const applicable = isApplicable(doc, suggestion);
    const active = suggestion.id === view.activeId;
    const state = `${active ? ' is-active' : ''}${applicable ? '' : ' is-outdated'}`;
    // Later insertions at one position are drawn after earlier ones.
    const side = 1 + index / 1000;
    const $from = doc.resolve(Math.min(suggestion.from, doc.content.size));
    const inline = $from.parent.isTextblock;

    if (!inline && suggestion.from < suggestion.to) {
      doc.nodesBetween(suggestion.from, suggestion.to, (node, pos) => {
        if (pos < suggestion.from) return true;
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, { class: `aie-del aie-del-block${state}` }),
        );
        return false;
      });
      // Put the buttons on the last removed line, not between two blocks.
      const $end = doc.resolve(suggestion.to);
      const last = $end.nodeBefore;
      const at = last?.isTextblock ? suggestion.to - 1 : suggestion.to;
      decorations.push(controls(at, side, suggestion, applicable, active, actions));
      return;
    }

    if (!inline) {
      const content = contentOf(doc, suggestion.replacement);
      decorations.push(
        Decoration.widget(
          suggestion.from,
          () => {
            const element = insertedElement(content, content.firstChild?.type.name === 'listItem' ? 'li' : 'div');
            element.className = `aie-ins aie-ins-block${state}`;
            const host = element.querySelector(':scope > :last-child') ?? element;
            host.append(controlElement(suggestion, true, actions));
            return element;
          },
          { side, key: `${suggestion.id}:block:${active}`, ignoreSelection: true, stopEvent: () => true },
        ),
      );
      return;
    }

    if (!applicable) {
      decorations.push(
        Decoration.inline(suggestion.from, suggestion.to, { class: `aie-outdated${active ? ' is-active' : ''}` }),
        controls(suggestion.to, side, suggestion, false, active, actions),
      );
      return;
    }

    const hunks = hunksOf(doc, suggestion);
    hunks.forEach((hunk, i) => {
      const from = suggestion.from + hunk.from;
      const to = suggestion.from + hunk.to;
      if (to > from) {
        decorations.push(Decoration.inline(from, to, { class: `aie-del${state}`, role: 'deletion' }));
      }
      if (hunk.insert.size) {
        decorations.push(
          Decoration.widget(
            to,
            () => {
              const element = insertedElement(hunk.insert, 'span');
              element.className = `aie-ins${state}`;
              return element;
            },
            { side, key: `${suggestion.id}:${i}:${active}`, ignoreSelection: true },
          ),
        );
      }
    });
    const last = hunks[hunks.length - 1];
    const end = suggestion.from + (last ? last.to : 0);
    decorations.push(controls(end, side + 0.0005, suggestion, true, active, actions));
  });

  if (view.showContext && !selection.empty) {
    for (const { $from, $to } of selection.ranges) {
      decorations.push(Decoration.inline($from.pos, $to.pos, { class: 'aie-context' }));
    }
  }
  return DecorationSet.create(doc, decorations);
}

export function hunksOf(doc: PMNode, suggestion: Suggestion): Hunk[] {
  let hunks = hunkCache.get(suggestion.replacement);
  if (!hunks) {
    hunks = diffInline(contentOf(doc, suggestion.original), contentOf(doc, suggestion.replacement));
    hunkCache.set(suggestion.replacement, hunks);
  }
  return hunks;
}

function insertedElement(content: Fragment, tag: string): HTMLElement {
  const element = document.createElement(tag);
  element.contentEditable = 'false';
  element.setAttribute('role', 'insertion');
  const schema = content.firstChild?.type.schema;
  if (schema) {
    const serializer = DOMSerializer.fromSchema(schema);
    // The element already is the list item.
    const source = tag === 'li' ? content.firstChild!.content : content;
    element.append(serializer.serializeFragment(source));
  }
  element.querySelectorAll<HTMLElement>('[data-type="inline-math"]').forEach((math) => {
    katex.render(math.dataset.latex ?? '', math, { throwOnError: false, strict: 'ignore', trust: false });
  });
  return element;
}

function controls(
  pos: number,
  side: number,
  suggestion: Suggestion,
  applicable: boolean,
  active: boolean,
  actions: ReviewActions,
): Decoration {
  return Decoration.widget(pos, () => controlElement(suggestion, applicable, actions), {
    side,
    key: `${suggestion.id}:controls:${applicable}:${active}`,
    ignoreSelection: true,
    stopEvent: () => true,
  });
}

const ICONS = { accept: 'M3 8.5l3.2 3L13 4.5', reject: 'M4 4l8 8M12 4l-8 8' };

function controlElement(suggestion: Suggestion, applicable: boolean, actions: ReviewActions): HTMLElement {
  const group = document.createElement('span');
  group.className = 'aie-review-controls';
  group.contentEditable = 'false';
  if (!actions.canReview()) return group;
  if (applicable) {
    group.append(controlButton('accept', 'Accept suggestion', () => actions.accept(suggestion.id)));
  }
  group.append(
    controlButton(
      'reject',
      applicable ? 'Reject suggestion' : 'Dismiss outdated suggestion',
      () => actions.reject(suggestion.id),
    ),
  );
  return group;
}

function controlButton(kind: keyof typeof ICONS, label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `aie-review-button is-${kind}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="${ICONS[kind]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // Keep the editor's selection when clicking.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', run);
  return button;
}
