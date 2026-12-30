// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';
import { createExtensions } from '@/editor/extensions';
import { insertAfterSelection } from '@/editor/extensions/insertion';

let editor: Editor;
afterEach(() => editor?.destroy());

it('never replaces a figure when inserting from its empty caption', () => {
  editor = new Editor({
    extensions: createExtensions(),
    content: { type: 'doc', content: [{ type: 'figure', attrs: { src: 'https://e.com/a.png' } }] },
  });
  editor.commands.setTextSelection(1);
  editor.commands.keyboardShortcut('Mod-Enter');
  editor.commands.setTextSelection(1);
  insertAfterSelection(editor, 'block').insertFigure({ src: 'https://e.com/b.png' }).run();
  const types = editor.state.doc.children.map((n) => n.attrs.src ?? n.type.name);
  expect(types.slice(0, 2)).toEqual(['https://e.com/a.png', 'https://e.com/b.png']);
  expect(types).toContain('pageBreak');
});
