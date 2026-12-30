// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { afterEach, describe, expect, it } from 'vitest';
import { createExtensions } from '@/editor/extensions';
import { formatLabel, formatNumber, jsonReader, normalizeNumbering, resolveLists } from '@/editor/numbering/numbering';

const li = (text: string, ...more: JSONContent[]): JSONContent => ({
  type: 'listItem',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...more],
});
const ol = (attrs: object, ...content: JSONContent[]): JSONContent => ({ type: 'orderedList', attrs, content });
const bracket = { numStyle: 'decimal', prefix: '[', suffix: ']', pad: 4 };

let editor: Editor;
afterEach(() => editor?.destroy());
const create = (...content: JSONContent[]) => {
  editor = new Editor({ extensions: createExtensions(), content: { type: 'doc', content } });
};
const labels = () => [...editor.view.dom.querySelectorAll('ol li')].map((el) => el.getAttribute('data-label'));
const cursorIn = (text: string) =>
  editor.state.doc.descendants((node, pos) => {
    if (node.text === text) editor.commands.setTextSelection(pos + text.length);
  });

describe('number formats', () => {
  it('formats every style', () => {
    expect(formatNumber(7, 'decimal', 4)).toBe('0007');
    expect(formatNumber(28, 'lower-alpha')).toBe('bb');
    expect(formatNumber(1994, 'upper-roman')).toBe('MCMXCIV');
    expect(formatLabel(2, normalizeNumbering({ prefix: '(', suffix: ')' }), 1)).toBe('(b)');
  });
  it('coerces invalid attributes', () => {
    expect(normalizeNumbering({ start: 'x', pad: 99, numStyle: 'evil', continued: 'yes' })).toMatchObject({
      start: 1, pad: 10, numStyle: 'auto', continued: false,
    });
  });
});

describe('sequences', () => {
  it('continues, restarts and nests', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        ol(bracket, li('a', ol({}, li('x'), li('y'))), li('b')),
        ol({ ...bracket, continued: true }, li('c')),
        ol({ ...bracket, start: 10 }, li('d')),
      ],
    };
    expect(resolveLists(doc, jsonReader).map((l) => l.labels)).toEqual([
      ['[0001]', '[0002]'], ['a.', 'b.'], ['[0003]'], ['[0010]'],
    ]);
  });
});

it('keeps patent paragraphs, claims and abstract independent', () => {
  create(
    ol(bracket, li('a'), li('b')),
    { type: 'pageBreak' },
    ol({ numStyle: 'decimal' }, li('claim 1'), li('claim 2'), li('claim 3')),
    { type: 'pageBreak' },
    { type: 'paragraph', content: [{ type: 'text', text: 'Abstract text' }] },
    ol(bracket, li('later')),
  );
  expect(labels()).toEqual(['[0001]', '[0002]', '1.', '2.', '3.', '[0001]']);
  cursorIn('later');
  editor.commands.continueNumbering();
  expect(labels()).toEqual(['[0001]', '[0002]', '1.', '2.', '3.', '[0003]']);
});

describe('editing', () => {
  it('renumbers when items are added and removed', () => {
    create(ol(bracket, li('a'), li('b'), li('c')));
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]']);
    cursorIn('a');
    editor.chain().splitListItem('listItem').insertContent('new').run();
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]', '[0004]']);
    const first = editor.state.doc.firstChild!.firstChild!;
    editor.commands.deleteRange({ from: 1, to: 1 + first.nodeSize });
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]']);
    expect(editor.getText()).not.toContain('[0001]');
  });

  it('formats, restarts mid-list, and continues', () => {
    create(ol({}, li('a'), li('b'), li('c')));
    cursorIn('b');
    editor.commands.setNumbering(bracket as never);
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]']);
    editor.commands.restartNumbering(5);
    expect(labels()).toEqual(['[0001]', '[0005]', '[0006]']);
    // Quick successive edits share one undo step; separate them as a user would.
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.commands.continueNumbering();
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]']);
    editor.commands.undo();
    expect(labels()).toEqual(['[0001]', '[0005]', '[0006]']);
  });

  it('keeps counting when an item is taken out of the middle', () => {
    create(ol(bracket, li('a'), li('b'), li('c'), li('d')));
    cursorIn('c');
    editor.commands.liftListItem('listItem');
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]']);
    editor.view.dispatch(closeHistory(editor.state.tr));
    // More items before the gap push the rest along.
    cursorIn('b');
    editor.chain().splitListItem('listItem').insertContent('b2').run();
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]', '[0004]']);
    editor.commands.undo();
    editor.commands.undo();
    expect(labels()).toEqual(['[0001]', '[0002]', '[0003]', '[0004]']);
    expect(editor.state.doc.firstChild!.childCount).toBe(4);
  });

  it('starts from the top when the first item is taken out, and honours an explicit restart at 1', () => {
    create(ol(bracket, li('x')), { type: 'paragraph' }, ol(bracket, li('a'), li('b'), li('c')));
    cursorIn('a');
    editor.commands.liftListItem('listItem');
    expect(labels()).toEqual(['[0001]', '[0001]', '[0002]']);
    cursorIn('c');
    editor.commands.restartNumbering(1);
    expect(labels()).toEqual(['[0001]', '[0001]', '[0001]']);
  });

  it('creates a list from a paragraph', () => {
    create({ type: 'paragraph', content: [{ type: 'text', text: 'p' }] });
    editor.commands.setNumbering(bracket as never);
    expect(labels()).toEqual(['[0001]']);
  });

  it('keeps its format through HTML', () => {
    create(ol({ ...bracket, start: 3 }, li('a')), ol({ ...bracket, continued: true }, li('b')));
    const html = editor.getHTML();
    editor.commands.setContent(html);
    expect(labels()).toEqual(['[0003]', '[0004]']);
  });
});

describe('numbering many paragraphs', () => {
  const p = (text: string): JSONContent => ({ type: 'paragraph', ...(text && { content: [{ type: 'text', text }] }) });
  const h = (text: string): JSONContent => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
  const numbered = () =>
    [...editor.view.dom.querySelectorAll('ol li')].map((el) => `${el.getAttribute('data-label')} ${el.textContent}`);
  const headings = () => [...editor.view.dom.querySelectorAll('h1')].map((el) => el.textContent);

  const caretIn = (text: string) =>
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === text) editor.commands.setTextSelection(pos + 1);
    });

  it('applies the style to a selection, skipping headings, blanks and equation lines', () => {
    create(h('FIELD'), p('[0001] a'), h('MORE'), p('b'), p(''), p('y = f(x)     Equation (1)'), p('c uses Equation (1).'));
    const before = editor.getJSON();
    editor.commands.selectAll();
    editor.commands.setNumberedParagraph();
    expect(numbered()).toEqual(['[0001] a', '[0002] b', '[0003] c uses Equation (1).']);
    expect(headings()).toEqual(['FIELD', 'MORE']);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });

  it('carries the sequence on, in either direction, whatever lies between', () => {
    create(h('ONE'), p('a'), h('TWO'), p('b'), ol({ numStyle: 'decimal' }, li('step')), h('THREE'), p(''));
    caretIn('b');
    editor.commands.setNumberedParagraph();
    caretIn('');
    editor.commands.setNumberedParagraph();
    expect(numbered()).toEqual(['[0001] b', '1. step', '[0002] ']);
    caretIn('a');
    editor.commands.setNumberedParagraph();
    expect(numbered()).toEqual(['[0001] a', '[0002] b', '1. step', '[0003] ']);
  });

  it('replaces headings and other lists when a single block is styled', () => {
    create(h('was heading'), ol({ numStyle: 'decimal' }, li('x'), li('y'), li('z')));
    caretIn('was heading');
    editor.commands.setNumberedParagraph();
    caretIn('y');
    editor.commands.setNumberedParagraph();
    expect(numbered()).toEqual(['[0001] was heading', '1. x', '[0002] y', '2. z']);
  });

  it('returns to normal text and renumbers the rest', () => {
    create(ol(bracket, li('a'), li('b'), li('c')), h('MORE'), ol({ ...bracket, continued: true }, li('d')), ol({ numStyle: 'decimal' }, li('claim')));
    caretIn('b');
    editor.commands.unsetNumberedParagraph();
    expect(numbered()).toEqual(['[0001] a', '[0002] c', '[0003] d', '1. claim']);
    expect(editor.state.doc.child(1).toJSON()).toMatchObject({ type: 'paragraph', content: [{ text: 'b' }] });
    editor.commands.selectAll();
    editor.commands.unsetNumberedParagraph();
    expect(numbered()).toEqual(['1. claim']);
    expect(headings()).toEqual(['MORE']);
  });

  it.each(['all', 'text'])('keeps headings when a preset is applied to a selection (%s)', (kind) => {
    create(h('FIELD'), p('a'), h('MORE'), p('b'));
    if (kind === 'all') editor.commands.selectAll();
    else editor.commands.setTextSelection({ from: 2, to: editor.state.doc.content.size - 1 });
    editor.commands.setNumbering(bracket as object);
    expect(numbered()).toEqual(['[0001] a', '[0002] b']);
    expect(headings()).toEqual(['FIELD', 'MORE']);
  });

  it('offers the styles on the keyboard', () => {
    create(h('ONE'), p('a'));
    const press = (key: string, keyCode: number, more: KeyboardEventInit = { altKey: true }) =>
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, ctrlKey: true, bubbles: true, cancelable: true, ...more }));
    caretIn('a');
    press('7', 55);
    expect(numbered()).toEqual(['[0001] a']);
    press('2', 50);
    expect(editor.state.doc.child(1).toJSON()).toMatchObject({ type: 'heading', attrs: { level: 2 } });
    press('7', 55);
    press('0', 48);
    expect(editor.state.doc.child(1).type.name).toBe('paragraph');
    press('B', 66, { shiftKey: true });
    expect(editor.state.doc.child(1).type.name).toBe('blockquote');
    editor.commands.selectAll();
    editor.commands.toggleBold();
    press('\\', 220, {});
    expect(JSON.stringify(editor.getJSON())).not.toContain('bold');
  });

  it('leaves tables alone', () => {
    create({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [h('cell')] }] }] });
    caretIn('cell');
    const before = editor.getJSON();
    expect(editor.commands.setNumberedParagraph()).toBe(false);
    expect(editor.getJSON()).toEqual(before);
  });
});
