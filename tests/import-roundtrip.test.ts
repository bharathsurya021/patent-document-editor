// @vitest-environment jsdom
/** Exports with our own Word writer and imports the result again. */
import { getSchema, type JSONContent } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import { describe, expect, it, vi } from 'vitest';
import { exportDocument } from '@/editor/export';
import { createExtensions } from '@/editor/extensions';
import { importDocx } from '@/editor/import';
import { jsonReader, resolveLists } from '@/editor/numbering/numbering';

// jsdom cannot decode pictures; without a canvas the exporter reads them itself.
vi.hoisted(() => Reflect.deleteProperty(globalThis, 'HTMLCanvasElement'));

const schema = getSchema(createExtensions());
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

type Content = JSONContent | string;
const inline = (parts: Content[]) => parts.map((part) => (typeof part === 'string' ? { type: 'text', text: part } : part));
const marked = (text: string, ...marks: string[]): JSONContent => ({ type: 'text', text, marks: marks.map((type) => ({ type })) });
const p = (...parts: Content[]): JSONContent => ({ type: 'paragraph', content: inline(parts) });
const h = (level: number, text: string): JSONContent => ({ type: 'heading', attrs: { level }, content: inline([text]) });
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const ol = (attrs: object, ...content: JSONContent[]): JSONContent => ({ type: 'orderedList', attrs: { numStyle: 'decimal', ...attrs }, content });
const ul = (...content: JSONContent[]): JSONContent => ({ type: 'bulletList', content });
const quote = (...content: JSONContent[]): JSONContent => ({ type: 'blockquote', content });
const math = (latex: string, type = 'inlineMath'): JSONContent => ({ type, attrs: { latex } });
const pageBreak: JSONContent = { type: 'pageBreak' };

const complete = (content: JSONContent[]): JSONContent => Node.fromJSON(schema, { type: 'doc', content }).toJSON();
const labelsOf = (doc: JSONContent) => resolveLists(doc, jsonReader).map((list) => list.labels);

async function roundTrip(...content: JSONContent[]) {
  const doc = complete(content);
  const { blob } = await exportDocument({ format: 'docx', title: 'Round trip', doc });
  return { before: doc, ...(await importDocx(blob)) };
}

async function expectSame(...content: JSONContent[]) {
  const { before, doc, warnings } = await roundTrip(...content);
  expect(doc).toEqual(before);
  expect(warnings).toEqual([]);
}

describe('round trip through our Word export', () => {
  it('keeps headings, paragraphs, alignment, indentation and marks', async () => {
    await expectSame(
      h(1, 'One'), h(2, 'Two'), h(3, 'Three'), h(4, 'Four'),
      p('plain ', marked('bold', 'bold'), ' ', marked('both', 'bold', 'italic'), ' ', marked('u', 'underline'), marked('s', 'strike'), ' ', marked('code()', 'code')),
      p('H', marked('2', 'subscript'), 'O 10', marked('−3', 'bold', 'superscript')),
      p('tab\tand', { type: 'hardBreak' }, 'break'),
      p({ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://example.com/?a=1&b=2' } }] }),
      ...['left', 'center', 'right', 'justify'].map((textAlign) => ({ ...p('aligned'), attrs: { textAlign } })),
      ...[1, 2, 3, 8].map((indent) => ({ ...p('indented'), attrs: { indent } })),
      { type: 'paragraph' },
      { type: 'horizontalRule' },
      { type: 'codeBlock', content: [{ type: 'text', text: 'if (a) {\n\tb();\n}' }] },
      { type: 'codeBlock', content: [{ type: 'text', text: 'separate' }] },
      p('end'),
    );
  });

  it('keeps the document font and the text that differs from it', async () => {
    const styled = (text: string, fontFamily: string | null, fontSize: number | null, ...marks: string[]): JSONContent => ({
      type: 'text', text, marks: [...marks.map((type) => ({ type })), { type: 'textStyle', attrs: { fontFamily, fontSize } }],
    });
    const content = [
      h(1, 'Heading'), h(3, 'Lower heading'),
      { type: 'heading', attrs: { level: 2 }, content: [styled('Own heading', 'Arial', 30)] },
      p('plain ', styled('font', 'Georgia', null), styled('size', null, 9.5, 'bold'), styled('both', 'Garamond', 24, 'italic'), marked('2', 'superscript')),
      p(styled('whole line', 'Arial', 10)),
      ol({ prefix: '[', suffix: ']', pad: 4 }, li(p(styled('numbered', 'Calibri', 14)))),
      quote(p('quoted')),
      p('end'),
    ];
    for (const attrs of [{ fontFamily: 'Times New Roman', fontSize: 12 }, { fontFamily: 'Cambria', fontSize: 10.5 }]) {
      const doc = Node.fromJSON(schema, { type: 'doc', attrs, content }).toJSON() as JSONContent;
      const { blob } = await exportDocument({ format: 'docx', title: 'Fonts', doc });
      const result = await importDocx(blob);
      expect(result.doc).toEqual(doc);
      expect(result.warnings).toEqual([]);
    }
  });

  it('keeps every kind of numbering', async () => {
    await expectSame(
      ol({ prefix: '[', suffix: ']', pad: 4 }, li(p('a')), li(p('b'))),
      p('interruption'),
      ol({ prefix: '[', suffix: ']', pad: 4, start: 3, continued: true }, li(p('c'))),
      p('new list'),
      ol({ start: 7, suffix: ')', pad: 2 }, li(p('d'), ol({ numStyle: 'upper-roman' }, li(p('e'), ul(li(p('f'))))), p('after')), li(p('g'))),
      p('wide'),
      ol({ pad: 8, prefix: '(', suffix: ')' }, li(p('h'))),
      p('letters'),
      ol({ numStyle: 'lower-alpha', start: 26 }, li(p('i')), li(p('j'))),
      p('bullets'),
      ul(li(p('k'), ul(li(p('l')))), li(p('m'))),
    );
  });

  it('keeps a patent specification numbered', async () => {
    const paragraphs = (start: number, continued: boolean, ...texts: string[]) =>
      ol({ prefix: '[', suffix: ']', pad: 4, start, continued }, ...texts.map((text) => li(p(text))));
    const { before, doc } = await roundTrip(
      h(1, 'Background'), paragraphs(1, false, 'a', 'b'),
      h(1, 'Summary'), paragraphs(3, true, 'c'), pageBreak,
      h(1, 'Claims'), ol({}, li(p('A widget.')), li(p('The widget of claim 1.'))), pageBreak,
      h(1, 'Abstract'), p('Not numbered.'), paragraphs(4, true, 'd'),
    );
    expect(doc).toEqual(before);
    expect(labelsOf(doc)).toEqual([['[0001]', '[0002]'], ['[0003]'], ['1.', '2.'], ['[0004]']]);
  });

  it('keeps blocks inside list items and quotes', async () => {
    await expectSame(
      ol({}, li(p('item'), quote(p('quoted')), { type: 'codeBlock', content: [{ type: 'text', text: 'x' }] }, math('x', 'blockMath'), p('more')), li(p('next'))),
      quote(p('first'), p('second'), ol({}, li(p('in quote')), li(p('again')))),
      p('end'),
    );
  });

  it('keeps figures with captions', async () => {
    // The exporter fetches data URLs, which jsdom's AbortSignal prevents here.
    const bytes = Uint8Array.from(atob(PNG.split(',')[1]), (character) => character.charCodeAt(0));
    vi.stubGlobal('fetch', async () => new Response(bytes));
    const { before, doc } = await roundTrip(
      { type: 'figure', attrs: { src: PNG, alt: 'A dot', width: 40 }, content: inline(['The caption']) },
      p('end'),
    );
    vi.unstubAllGlobals();
    expect(doc).toEqual(before);
  });

  it('keeps tables with merged and nested cells', async () => {
    const cell = (type: string, attrs: object, ...content: JSONContent[]): JSONContent => ({ type, attrs, content });
    const row = (...content: JSONContent[]): JSONContent => ({ type: 'tableRow', content });
    await expectSame(
      {
        type: 'table',
        content: [
          row(cell('tableHeader', { colwidth: [200] }, p('A')), cell('tableHeader', { colspan: 2, colwidth: [100, 150] }, p('B'))),
          row(cell('tableCell', { rowspan: 2, colwidth: [200] }, p('tall'), ul(li(p('x')))), cell('tableCell', { colwidth: [100] }, p('1')), cell('tableCell', { colwidth: [150] }, p('2'))),
          row(cell('tableCell', { colspan: 2, colwidth: [100, 150] }, p('wide'))),
        ],
      },
      p('end'),
    );
  });

  it('keeps formulas meaning the same', async () => {
    const formulas = [
      'x^2', '\\frac{a}{b}', '\\sqrt[3]{x}', '\\sum_{i=1}^{n} i^2', '\\int_0^\\infty e^{-x}\\,dx', '\\lim_{x\\to 0} \\frac{\\sin x}{x}',
      '\\begin{pmatrix}a & b\\\\c & d\\end{pmatrix}', '\\begin{cases}1 & x>0\\\\0 & x\\le 0\\end{cases}', '\\hat{x}+\\vec{v}+\\overline{AB}',
      '\\mathbb{R}\\subset\\mathcal{F}', '\\alpha+\\Omega\\neq\\text{if any}', '\\binom{n}{k}', '\\left\\langle a\\middle|b\\right\\rangle',
      '\\begin{aligned}a&=b\\\\&=c\\end{aligned}', '\\overbrace{a+b}^{n}', '\\xrightarrow{f}', '\\boxed{x}', '\\cancel{y}', '\\det A', '\\operatorname{rank} A',
    ];
    const first = await roundTrip(...formulas.map((latex) => math(latex, 'blockMath')), p('inline ', math('y_1'), ' end'));
    expect(first.warnings).toEqual([]);
    const second = await roundTrip(...(first.doc.content ?? []));
    // LaTeX has many spellings for one formula, so a second trip must change nothing.
    expect(second.doc).toEqual(first.doc);
    expect(first.doc.content?.filter((node) => node.type === 'blockMath')).toHaveLength(formulas.length);
  });
});
