import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportDocument } from '@/editor/export';
import { definePdf } from '@/editor/export/pdf';
import { Fonts } from '@/editor/export/pdf/fonts';
import { loadImages } from '@/editor/export/shared/images';
import { Warnings } from '@/editor/export/shared/warnings';
import type { JSONContent } from '@/editor/types';

const text = (value: string, ...marks: JSONContent[]): JSONContent => ({
  type: 'text',
  text: value,
  marks: marks as JSONContent['marks'],
});
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const item = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const link = (href: string) => ({ type: 'link', attrs: { href } });

type Json = { [key: string]: unknown };

const define = (...content: JSONContent[]) => defineDoc({ type: 'doc', content });

async function defineDoc(doc: JSONContent) {
  const warnings = new Warnings();
  const images = await loadImages(doc, warnings);
  const fonts = await Fonts.load(doc);
  const { definition } = definePdf('Title', doc, { images, fonts, warnings });
  fonts.report(warnings);
  return { definition: definition as Json, warnings: warnings.list() };
}

/** Every object in the definition, depth first. */
function nodes(value: unknown): Json[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== 'object') return [];
  return [value as Json, ...Object.values(value).flatMap(nodes)];
}

const fragment = (definition: Json, value: string) =>
  nodes(definition.content).find((node) => node.text === value);

/** Text of a PDF that uses one embedded font, decoded through its ToUnicode map. */
function extractText(pdf: Buffer): string {
  const streams: string[] = [];
  for (let at = pdf.indexOf('stream\n'); at !== -1; at = pdf.indexOf('stream\n', at + 7)) {
    if (pdf.subarray(at - 3, at).toString() === 'end') continue;
    const end = pdf.indexOf('endstream', at);
    try {
      streams.push(inflateSync(pdf.subarray(at + 7, end)).toString('latin1'));
    } catch {
      // Not a compressed stream.
    }
  }
  const unicode = new Map<number, string>();
  for (const map of streams.filter((stream) => stream.includes('beginbfrange'))) {
    for (const [, first, targets] of map.matchAll(/<([0-9a-f]+)>\s*<[0-9a-f]+>\s*\[([^\]]*)\]/gi)) {
      [...targets.matchAll(/<([0-9a-f ]*)>/gi)].forEach(([, hex], i) => {
        // Some readers drop glyphs that stand for several characters, so these count as lost.
        if (/^[0-9a-f]{4}$/i.test(hex)) unicode.set(parseInt(first, 16) + i, String.fromCharCode(parseInt(hex, 16)));
      });
    }
  }
  return streams
    .flatMap((stream) => [...stream.matchAll(/\[(.*?)\]\s*TJ/g)])
    .flatMap(([, array]) => [...array.matchAll(/<([0-9a-f]+)>/gi)])
    .flatMap(([, hex]) => hex.match(/.{4}/g) ?? [])
    .map((glyph) => unicode.get(parseInt(glyph, 16)) ?? '')
    .join('');
}

describe('PDF export', () => {
  it('produces text that can be searched and copied', async () => {
    const sentence = 'fixed fields, coefficient, office, flow, waffle';
    const result = await exportDocument({
      format: 'pdf',
      title: 'Text',
      doc: { type: 'doc', content: [paragraph(text(sentence))] },
    });
    const pdf = Buffer.from(await result.blob.arrayBuffer());
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(extractText(pdf)).toContain(sentence);
  });

  it('labels lists as resolveLists does and hangs them in the margin', async () => {
    const list = (attrs: Json, ...items: string[]): JSONContent => ({
      type: 'orderedList',
      attrs,
      content: items.map((value) => item(paragraph(text(value)), paragraph(text('more')))),
    });
    const claims = { prefix: '[', suffix: ']', pad: 4, numStyle: 'decimal' };
    const { definition } = await define(list(claims, 'a', 'b'), list({ suffix: '.' }, 'x'), list({ ...claims, continued: true }, 'c'));
    const labelled = nodes(definition.content).filter((node) => node.leadingIndent);
    expect(labelled.map((node) => (node.text as Json[])[0].text)).toEqual(['[0001]', '[0002]', '1.', '[0003]']);
    const [first, more] = nodes(definition.content).filter((node) => node.margin);
    expect((more.margin as number[])[0]).toBe((first.margin as number[])[0]);
    expect(more.leadingIndent).toBeUndefined();
    expect(first.leadingIndent).toBe(-(first.margin as number[])[0]);
  });

  it('applies marks and drops unsafe links', async () => {
    const { definition, warnings } = await define(
      paragraph(
        text('styled', { type: 'bold' }, { type: 'italic' }, { type: 'underline' }, { type: 'strike' }),
        text('code', { type: 'code' }),
        text('up', { type: 'superscript' }),
        text('down', { type: 'subscript' }),
        text('good', link('https://example.com')),
        text('bad', link('javascript:alert(1)')),
      ),
    );
    expect(fragment(definition, 'styled')).toMatchObject({
      bold: true, italics: true, decoration: ['underline', 'lineThrough'],
    });
    expect(fragment(definition, 'up')).toMatchObject({ sup: true });
    expect(fragment(definition, 'down')).toMatchObject({ sub: true });
    expect(fragment(definition, 'code')).toMatchObject({ font: 'Courier' });
    expect(fragment(definition, 'good')).toMatchObject({ link: 'https://example.com/' });
    expect(fragment(definition, 'bad')).not.toHaveProperty('link');
    expect(warnings).toEqual([expect.stringContaining('"bad"')]);
  });

  it('nests headings in the outline', async () => {
    const heading = (level: number, value: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(value)] });
    const { definition } = await define(heading(1, 'One'), heading(2, 'Two'), heading(1, 'Three'));
    const outline = nodes(definition.content).filter((node) => node.outline);
    expect(outline.map((node) => [node.outlineText, node.outlineParentId])).toEqual([
      ['One', undefined], ['Two', 'heading-1'], ['Three', undefined],
    ]);
  });

  it('fills merged table cells and repeats header rows', async () => {
    const cell = (type: string, value: string, attrs: Json = {}) => ({ type, attrs, content: [paragraph(text(value))] });
    const { definition } = await define({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'h', { colspan: 2 })] },
        { type: 'tableRow', content: [cell('tableCell', 'a', { rowspan: 2 }), cell('tableCell', 'b')] },
        { type: 'tableRow', content: [cell('tableCell', 'c')] },
      ],
    });
    const table = nodes(definition.content).find((node) => node.table)?.table as Json;
    const body = table.body as Json[][];
    expect(table.headerRows).toBe(1);
    expect(body.map((row) => row.length)).toEqual([2, 2, 2]);
    expect(body[0][0].colSpan).toBe(2);
    expect(body[1][0].rowSpan).toBe(2);
    expect(fragment({ content: body[2][1] }, 'c')).toBeDefined();
  });

  it('draws block math and falls back to the source of invalid LaTeX', async () => {
    const { definition, warnings } = await define(
      { type: 'blockMath', attrs: { latex: 'x^2 \\tag{1}' } },
      { type: 'blockMath', attrs: { latex: '\\frac{a' } },
    );
    expect(nodes(definition.content).filter((node) => node.svg)).toHaveLength(1);
    expect(fragment(definition, '\\frac{a')).toMatchObject({ font: 'Courier' });
    expect(warnings).toEqual([expect.stringContaining('not valid LaTeX')]);
  });

  it('places inline math on the page it belongs to', async () => {
    const result = await exportDocument({
      format: 'pdf',
      title: 'Math',
      doc: { type: 'doc', content: [paragraph(text('a '), { type: 'inlineMath', attrs: { latex: '\\frac12' } }, text(' b'))] },
    });
    expect(result.warnings).toEqual([]);
    expect(result.blob.size).toBeGreaterThan(5000);
  });

  it('warns about scripts the fonts lack, but not about symbols it can draw', async () => {
    const { warnings } = await define(paragraph(text('हिन्दी → ✓ ≤ Ж α')));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Devanagari');
    expect(warnings[0]).not.toContain('→');
  });

  it('draws ballot crosses, which the fonts lack', async () => {
    const { warnings } = await define(paragraph(text('yes ✓ no ✗')));
    expect(warnings).toEqual([]);
  });

  it('replaces images that cannot be loaded', async () => {
    const { definition, warnings } = await define({
      type: 'figure',
      attrs: { src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'Chart', width: 50 },
      content: [text('Caption')],
    });
    expect(fragment(definition, '[Image: Chart]')).toBeDefined();
    expect(fragment(definition, 'Caption')).toBeDefined();
    expect(warnings).toEqual([expect.stringContaining('"Chart"')]);
  });

  const font = (fontFamily: string | null, fontSize: number | null = null) => ({ type: 'textStyle', attrs: { fontFamily, fontSize } });

  it('uses the document font, and the font of marks and labels', async () => {
    const { definition, warnings } = await defineDoc({
      type: 'doc',
      attrs: { fontFamily: 'Arial', fontSize: 10 },
      content: [
        paragraph(text('plain'), text('styled', font('Georgia', 20)), text('code', { type: 'code' }, font('Georgia', 20))),
        { type: 'heading', attrs: { level: 1 }, content: [text('Head')] },
        { type: 'orderedList', attrs: { prefix: '[', suffix: ']', pad: 4 }, content: [item(paragraph(text('item', font('Calibri', 14))))] },
      ],
    });
    expect(definition.defaultStyle).toMatchObject({ font: 'Arimo', fontSize: 10 });
    expect(fragment(definition, 'plain')).toMatchObject({ font: 'Arimo', fontSize: 10 });
    expect(fragment(definition, 'styled')).toMatchObject({ font: 'Gelasio', fontSize: 20 });
    expect(fragment(definition, 'code')).toMatchObject({ font: 'Courier', fontSize: 9.5 });
    expect(fragment(definition, 'Head')).toMatchObject({ font: 'Arimo', fontSize: 16.5, bold: true });
    expect(fragment(definition, '[0001]')).toMatchObject({ font: 'Carlito', fontSize: 14 });
    expect(warnings).toEqual([]);
  });

  it('replaces fonts it cannot embed with similar ones, in one warning', async () => {
    const { definition, warnings } = await define(
      paragraph(text('sans', font('Verdana')), text('serif', font('Garamond')), text('mono', font('Lucida Console')), text('odd', font('constructor'))),
    );
    expect(['sans', 'serif', 'mono', 'odd'].map((value) => fragment(definition, value)?.font)).toEqual(['Arimo', 'Tinos', 'Cousine', 'Tinos']);
    expect(warnings).toEqual([expect.stringContaining('"Verdana", "Garamond", "Lucida Console", "constructor"')]);
  });

  it('borrows characters a font lacks', async () => {
    const { definition, warnings } = await define(paragraph(text('aЖb', font('Cambria'))));
    expect(fragment(definition, 'a')).toMatchObject({ font: 'Caladea' });
    expect(fragment(definition, 'Ж')).toMatchObject({ font: 'Roboto' });
    expect(warnings).toEqual([]);
  });

  it.each(['Arial', 'Calibri', 'Cambria', 'Courier New', 'Georgia'])('keeps %s text searchable', async (fontFamily) => {
    const sentence = 'fixed fields, coefficient, office, flow, waffle, attitude, Thought';
    const doc: JSONContent = { type: 'doc', attrs: { fontFamily, fontSize: 12 }, content: [paragraph(text(sentence))] };
    const result = await exportDocument({ format: 'pdf', title: 'Text', doc });
    expect(extractText(Buffer.from(await result.blob.arrayBuffer()))).toContain(sentence);
  });
});
