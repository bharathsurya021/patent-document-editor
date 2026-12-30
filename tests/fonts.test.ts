// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createExtensions } from '@/editor/extensions';
import { selectedFont } from '@/editor/extensions/fontStyle';
import { documentFont, headingSize, normalizeFontFamily, normalizeFontSize } from '@/editor/fonts';
import { buildSuggestions, collectContext } from '@/editor/suggestions/context';

let editor: Editor;
afterEach(() => editor?.destroy());

const font = (fontFamily: string | null, fontSize: number | null = null) => ({ type: 'textStyle', attrs: { fontFamily, fontSize } });
const t = (text: string, ...marks: object[]): JSONContent => ({ type: 'text', text, ...(marks.length && { marks }) }) as JSONContent;
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const h = (level: number, ...content: JSONContent[]): JSONContent => ({ type: 'heading', attrs: { level }, content });
const create = (...content: JSONContent[]) => {
  editor = new Editor({ extensions: createExtensions(), content: { type: 'doc', content } });
};
const fonts = () => {
  const out: Array<[string, unknown, unknown]> = [];
  editor.state.doc.descendants((node) => {
    const attrs = node.marks.find((mark) => mark.type.name === 'textStyle')?.attrs;
    if (node.isText) out.push([node.text ?? '', attrs?.fontFamily ?? null, attrs?.fontSize ?? null]);
  });
  return out;
};

describe('font values', () => {
  it('accepts plain names and sizes only', () => {
    expect(normalizeFontFamily('"times new roman", serif')).toBe('Times New Roman');
    expect(normalizeFontFamily('Noto Sans')).toBe('Noto Sans');
    for (const bad of ['x; background: url(//evil)', 'url(x)', 'sans-serif', '-apple-system', 'a"b', '', null, 4]) {
      expect(normalizeFontFamily(bad), String(bad)).toBeNull();
    }
    expect([normalizeFontSize('10.74'), normalizeFontSize(0), normalizeFontSize('x'), normalizeFontSize(1e9)]).toEqual([10.5, null, null, null]);
  });
  it('defaults to Times New Roman 12 with heading sizes in proportion', () => {
    expect(documentFont({})).toEqual({ family: 'Times New Roman', size: 12 });
    expect([1, 2, 3, 4].map((level) => headingSize(level, 12))).toEqual([20, 16, 14, 13]);
  });
});

describe('fonts in the editor', () => {
  it('stores only what differs from the block', () => {
    create(h(1, t('Head')), p(t('body')));
    editor.commands.selectAll();
    editor.commands.setFontSize(12);
    expect(fonts()).toEqual([['Head', null, 12], ['body', null, null]]);
    editor.commands.setFontFamily('Arial');
    expect(fonts()).toEqual([['Head', 'Arial', 12], ['body', 'Arial', null]]);
    editor.commands.setFontFamily('Times New Roman');
    editor.commands.setFontSize(20);
    expect(fonts()).toEqual([['Head', null, null], ['body', null, 20]]);
    editor.commands.unsetFont();
    expect(fonts()).toEqual([['Head', null, null], ['body', null, null]]);
  });

  it('reports the font at the cursor, of a selection, and when mixed', () => {
    create(h(2, t('Head')), p(t('a', font('Arial', 10)), t('b')));
    editor.commands.setTextSelection(2);
    expect(selectedFont(editor.state)).toEqual({ family: 'Times New Roman', size: 16 });
    editor.commands.setTextSelection({ from: 7, to: 9 });
    expect(selectedFont(editor.state)).toEqual({ family: null, size: null });
    editor.commands.setTextSelection({ from: 7, to: 8 });
    expect(selectedFont(editor.state)).toEqual({ family: 'Arial', size: 10 });
  });

  it('applies to text typed next, steps sizes, and undoes', () => {
    create(p(t('x')));
    editor.commands.setTextSelection(2);
    editor.commands.setFontFamily('Georgia');
    editor.commands.setFontSize(14);
    editor.view.dispatch(editor.state.tr.insertText('y'));
    expect(fonts()).toEqual([['x', null, null], ['y', 'Georgia', 14]]);
    editor.commands.selectAll();
    editor.commands.stepFontSize(1);
    expect(fonts()).toEqual([['x', null, 14], ['y', 'Georgia', 16]]);
    editor.commands.stepFontSize(-1);
    expect(fonts()).toEqual([['x', null, null], ['y', 'Georgia', 14]]);
  });

  it('sets the document font, optionally everywhere, in one undo step', () => {
    create(p(t('a'), t('b', font('Arial', 9))));
    const before = editor.getJSON();
    editor.commands.setDocumentFont({ family: 'Calibri' });
    expect(editor.getJSON().attrs).toEqual({ fontFamily: 'Calibri', fontSize: 12 });
    expect(fonts()[1]).toEqual(['b', 'Arial', 9]);
    expect(editor.view.dom.style.fontFamily).toContain('Calibri');
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.commands.setDocumentFont({ size: 10 }, { everywhere: true });
    expect(fonts()).toEqual([['ab', null, null]]);
  });

  it('survives HTML, and ignores spans without a usable font', () => {
    create(p(t('a', font('Arial', 9))));
    const html = editor.getHTML();
    editor.commands.setContent(html);
    expect(fonts()).toEqual([['a', 'Arial', 9]]);
    editor.commands.setContent(
      '<p><span style="color:red">a</span><span style="font-family:Arial"><span style="font-size:16px">b</span></span><span style="font-family:-apple-system,Arial">c</span></p>',
    );
    // 16px is 12pt; it is kept as pasted.
    expect(fonts()).toEqual([['a', null, null], ['b', 'Arial', 12], ['c', null, null]]);
  });

  it('gives a number the font of its paragraph', () => {
    create({ type: 'orderedList', attrs: { prefix: '[', suffix: ']', pad: 4 }, content: [
      { type: 'listItem', content: [p(t('a', font('Arial', 9)))] }, { type: 'listItem', content: [p(t('b'))] },
    ] });
    const styles = [...editor.view.dom.querySelectorAll<HTMLElement>('li')].map((li) => li.getAttribute('style'));
    expect(styles[0]).toMatch(/--label-font: "Arial".*--label-size: 9pt/);
    expect(styles[1]).toMatch(/--label-font: "Times New Roman".*--label-size: 12pt/);
  });
});

describe('AI edits', () => {
  const suggest = (text: string, op: 'replace' | 'insert_after' = 'replace') => {
    const { blocks, anchors } = collectContext(editor.state, 'document');
    const edit = op === 'replace' ? { op, blockId: 'b1', text } : { op, blockId: 'b1', blockType: 'paragraph' as const, text };
    const meta = { instruction: '', groupId: 'g', author: null, mock: true, createdAt: '' } as never;
    return { blocks, ...buildSuggestions(editor.state.doc, anchors, [edit], meta) };
  };

  it('keeps fonts, and changes only the words that changed', () => {
    create(p(t('The quick ', font('Arial', 10)), t('brown fox', font('Georgia'))));
    const { blocks, suggestions } = suggest('The slow brown **fox** jumps');
    expect(blocks[0].text).toBe('The quick brown fox');
    expect(suggestions[0].replacement).toEqual([
      t('The slow ', font('Arial', 10)), t('brown ', font('Georgia')),
      expect.objectContaining({ text: 'fox', marks: expect.arrayContaining([font('Georgia'), { type: 'bold' }]) }),
      t(' jumps', font('Georgia')),
    ]);
  });

  it('suggests nothing when only fonts would differ', () => {
    create(p(t('Same', font('Arial')), t(' text')));
    expect(suggest('Same text').suggestions).toEqual([]);
  });

  it('lets a new paragraph follow the font of the one before', () => {
    create(p(t('One.', font('Arial', 10))));
    expect(suggest('Two.', 'insert_after').suggestions[0].replacement).toMatchObject([{ content: [t('Two.', font('Arial', 10))] }]);
  });
});
