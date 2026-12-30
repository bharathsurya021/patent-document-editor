// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { afterEach, expect, it } from 'vitest';
import { createExtensions } from '@/editor/extensions';
import { insertAfterSelection } from '@/editor/extensions/insertion';

let editor: Editor;
afterEach(() => editor?.destroy());

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const li = (text: string, ...more: JSONContent[]): JSONContent => ({ type: 'listItem', content: [p(text), ...more] });
const ol = (...content: JSONContent[]): JSONContent => ({
  type: 'orderedList',
  attrs: { numStyle: 'decimal', prefix: '[', suffix: ']', pad: 4 },
  content,
});

function pressAt(content: JSONContent[], text: string, at: 'start' | 'end') {
  editor = new Editor({ extensions: createExtensions(), content: { type: 'doc', content } });
  editor.state.doc.descendants((node, pos) => {
    if (node.text === text) editor.commands.setTextSelection(at === 'end' ? pos + text.length : pos);
  });
  // Not `keyboardShortcut()`: it replays steps with wrong positions. Chrome covers the key itself.
  insertAfterSelection(editor, 'block').insertPageBreak().run();
  editor.state.doc.check();
}
const outline = () =>
  editor.state.doc.children.map((node: PMNode) => `${node.type.name}:${node.textContent}`).join(' | ');
const labels = () => [...editor.view.dom.querySelectorAll('ol li')].map((el) => el.getAttribute('data-label'));

it('leaves the list when pressed at the end of its last item', () => {
  pressAt([ol(li('a'), li('b'))], 'b', 'end');
  expect(outline()).toMatch(/^orderedList:ab \| pageBreak: \| paragraph:/);
  editor.commands.insertContent('Claims');
  expect(outline()).toContain('paragraph:Claims');
});

it('moves the rest of a list to the next page without changing its numbers', () => {
  pressAt([ol(li('a'), li('b'), li('c'))], 'a', 'end');
  expect(outline()).toMatch(/^orderedList:a \| pageBreak: \| orderedList:bc/);
  expect(labels()).toEqual(['[0001]', '[0002]', '[0003]']);
  expect(editor.state.selection.$from.parent.textContent).toBe('b');
});

it('moves the item itself when pressed at its start', () => {
  pressAt([ol(li('a'), li('b'))], 'b', 'start');
  expect(outline()).toMatch(/^orderedList:a \| pageBreak: \| orderedList:b/);
  expect(editor.state.selection.$from.parent.textContent).toBe('b');
});

it('never lands inside nested lists or table cells', () => {
  pressAt([ol(li('a', ol(li('x'))), li('b'))], 'x', 'end');
  expect(outline()).toMatch(/^orderedList:ax \| pageBreak: \| orderedList:b/);
  editor.destroy();
  pressAt([{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('q')] }] }] }], 'q', 'end');
  expect(outline()).toMatch(/^table:q \| pageBreak: \| paragraph:/);
});

it('splits an ordinary paragraph at the cursor', () => {
  pressAt([p('one')], 'one', 'end');
  expect(outline()).toMatch(/^paragraph:one \| pageBreak: \| paragraph:/);
});
