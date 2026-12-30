import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { exportDocument } from '@/editor/export';
import type { JSONContent } from '@/editor/types';

type Json = Record<string, unknown>;

const text = (value: string, ...marks: JSONContent[]): JSONContent => ({
  type: 'text',
  text: value,
  marks: marks as JSONContent['marks'],
});
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const list = (attrs: Json, ...items: string[]): JSONContent => ({
  type: 'orderedList',
  attrs,
  content: items.map((value) => ({ type: 'listItem', content: [paragraph(text(value))] })),
});
const math = (latex: string): JSONContent => ({ type: 'blockMath', attrs: { latex } });
const claims = { prefix: '[', suffix: ']', pad: 4, numStyle: 'decimal' };

const build = (...content: JSONContent[]) => buildDoc({ type: 'doc', content });

async function buildDoc(doc: JSONContent) {
  const result = await exportDocument({ format: 'docx', title: 'Title', doc });
  const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';
  return {
    document: await read('word/document.xml'),
    numbering: await read('word/numbering.xml'),
    styles: await read('word/styles.xml'),
    links: await read('word/_rels/document.xml.rels'),
    core: await read('docProps/core.xml'),
    warnings: result.warnings,
  };
}

const paragraphs = (xml: string): string[] => xml.match(/<w:p>.*?<\/w:p>/g) ?? [];
const numId = (xml: string) => /<w:numId w:val="(\d+)"/.exec(xml)?.[1];

/** The level definition a numbered paragraph uses. */
function levelOf(numbering: string, paragraphXml: string): string {
  const abstractId = new RegExp(`<w:num w:numId="${numId(paragraphXml)}"[^>]*><w:abstractNumId w:val="(\\d+)"`).exec(numbering)?.[1];
  const abstract = new RegExp(`<w:abstractNum w:abstractNumId="${abstractId}".*?</w:abstractNum>`).exec(numbering)?.[0] ?? '';
  const level = /<w:ilvl w:val="(\d+)"/.exec(paragraphXml)?.[1];
  return new RegExp(`<w:lvl w:ilvl="${level}".*?</w:lvl>`).exec(abstract)?.[0] ?? '';
}

describe('DOCX export', () => {
  it('uses Word numbering with zero padding and a decimal fallback', async () => {
    const { document, numbering, warnings } = await build(list({ ...claims, start: 7 }, 'a'), list({ pad: 2 }, 'b'));
    const [first, second] = paragraphs(document);
    const level = levelOf(numbering, first);
    expect(level).toContain('<w:start w:val="7"/>');
    expect(level).toContain('<mc:Choice Requires="w14"><w:numFmt w:val="custom" w:format="0001, 0002, 0003, ..."/>');
    expect(level).toContain('<mc:Fallback><w:numFmt w:val="decimal"/>');
    expect(level).toContain('<w:lvlText w:val="[%1]"/>');
    expect(levelOf(numbering, second)).toContain('<w:numFmt w:val="decimalZero"/>');
    expect(numbering).not.toContain('\uE000');
    expect(warnings).toEqual([]);
  });

  it('shares one Word list between a list and its continuation, also across other lists', async () => {
    const { document } = await build(list(claims, 'a', 'b'), list({ suffix: '.' }, 'x'), list({ ...claims, continued: true }, 'c'));
    const [a, b, x, c] = paragraphs(document).map(numId);
    expect([b, c]).toEqual([a, a]);
    expect(x).not.toBe(a);
  });

  it('starts a new Word list when a continuation changes format', async () => {
    const { document, numbering, warnings } = await build(
      list(claims, 'a', 'b'),
      list({ numStyle: 'upper-roman', suffix: ')', continued: true }, 'c'),
    );
    const [a, , c] = paragraphs(document);
    expect(numId(c)).not.toBe(numId(a));
    expect(levelOf(numbering, c)).toMatch(/<w:start w:val="3"\/><w:numFmt w:val="upperRoman"\/>/);
    expect(warnings).toEqual([expect.stringContaining('"III)"')]);
  });

  it('keeps labels exact where Word has no matching format', async () => {
    const { document, numbering, warnings } = await build(
      list({ pad: 7 }, 'a'),
      list({ numStyle: 'lower-alpha', start: 0 }, 'b', 'c'),
      list({ prefix: '5%' }, 'd'),
    );
    const [a, b, c, d] = paragraphs(document);
    expect(levelOf(numbering, a)).toMatch(/w:format="00001, .*<w:lvlText w:val="00%1\."/);
    expect(levelOf(numbering, b)).toContain('<w:numFmt w:val="decimal"/>');
    expect(levelOf(numbering, c)).toMatch(/<w:start w:val="1"\/><w:numFmt w:val="lowerLetter"\/>/);
    expect(levelOf(numbering, d)).toContain('w:val="5%\u200B%1."');
    expect(warnings).toHaveLength(2);
  });

  it('numbers only the first paragraph of an item', async () => {
    const { document } = await build({
      type: 'orderedList',
      content: [{ type: 'listItem', content: [paragraph(text('first')), paragraph(text('second'))] }],
    });
    const [first, second] = paragraphs(document);
    expect(first).toContain('<w:numPr>');
    expect(second).not.toContain('<w:numPr>');
    expect(second).toContain('<w:ind w:left="360"/>');
  });

  it('writes marks, headings and safe links only', async () => {
    const { document, links, core, warnings } = await build(
      { type: 'heading', attrs: { level: 2 }, content: [text('Head')] },
      paragraph(
        text('styled', { type: 'bold' }, { type: 'italic' }, { type: 'underline' }, { type: 'strike' }),
        text('up', { type: 'superscript' }),
        text('down', { type: 'subscript' }),
        text('good', { type: 'link', attrs: { href: 'https://example.com/?a=1&b=2' } }),
        text('bad', { type: 'link', attrs: { href: 'JavaScript:alert(1)' } }),
      ),
    );
    expect(document).toContain('<w:pStyle w:val="Heading2"/>');
    const run = /<w:r><w:rPr>((?:(?!<\/w:rPr>).)*)<\/w:rPr><w:t[^>]*>styled/.exec(document)?.[1] ?? '';
    for (const tag of ['<w:b/>', '<w:i/>', '<w:strike/>', '<w:u ']) expect(run).toContain(tag);
    expect(document).toMatch(/<w:vertAlign w:val="superscript"\/><\/w:rPr><w:t[^>]*>up</);
    expect(document).toMatch(/<w:vertAlign w:val="subscript"\/><\/w:rPr><w:t[^>]*>down</);
    expect(links).toContain('https://example.com/?a=1&amp;b=2');
    expect(links.toLowerCase()).not.toContain('javascript');
    expect(document).toContain('bad');
    expect(core).toContain('<dc:title>Title</dc:title>');
    expect(warnings).toEqual([expect.stringContaining('"bad"')]);
  });

  it('merges cells and repeats header rows', async () => {
    const cell = (type: string, value: string, attrs: Json = {}) => ({ type, attrs, content: [paragraph(text(value))] });
    const { document } = await build({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'h', { colspan: 2, colwidth: [100, 200] })] },
        { type: 'tableRow', content: [cell('tableCell', 'a', { rowspan: 2 }), cell('tableCell', 'b')] },
        { type: 'tableRow', content: [cell('tableCell', 'c')] },
      ],
    });
    expect(document).toContain('<w:tblHeader/>');
    expect(document).toContain('<w:gridSpan w:val="2"/>');
    expect(document).toContain('<w:vMerge w:val="restart"/>');
    expect(document).toContain('<w:vMerge w:val="continue"/>');
    expect(document).toContain('<w:gridCol w:w="1500"/><w:gridCol w:w="3000"/>');
  });

  it('writes editable math and falls back to LaTeX source', async () => {
    const { document, warnings } = await build(
      math('\\sum_{i=1}^{n}\\frac{x_i}{2}'),
      math('\\begin{array}{c|c}a&b\\end{array}'),
      math('\\frac{a'),
    );
    expect(document).toMatch(/<m:nary>.*<m:chr m:val="∑"\/>.*<m:f>.*<m:sSub>/);
    expect(document.match(/<m:oMathPara /g)).toHaveLength(1);
    expect(document).toContain('\\frac{a');
    expect(warnings).toEqual([expect.stringContaining('ruled arrays'), expect.stringContaining('not valid LaTeX')]);
  });

  it('replaces bad images and exports unknown nodes as text', async () => {
    const { document, warnings } = await build(
      { type: 'figure', attrs: { src: 'file:///etc/passwd', alt: 'Secret' } },
      { type: 'widget', content: [paragraph(text('inside'))] },
    );
    expect(document).toContain('[Image: Secret]');
    expect(document).toContain('inside');
    expect(warnings).toHaveLength(2);
  });
});

describe('file names', () => {
  it('are safe on every platform', async () => {
    const name = async (title: string) =>
      (await exportDocument({ format: 'docx', title, doc: { type: 'doc', content: [] } })).fileName;
    expect(await name('../a/b: "c"?')).toBe('a b c.docx');
    expect(await name('CON')).toBe('CON_.docx');
    expect(await name('  ')).toBe('document.docx');
  });

  const font = (fontFamily: string | null, fontSize: number | null = null) => ({ type: 'textStyle', attrs: { fontFamily, fontSize } });

  it('sets the document in Times New Roman 12 unless told otherwise', async () => {
    const { styles } = await build(paragraph(text('a')));
    expect(styles).toMatch(/<w:docDefaults>.*?w:ascii="Times New Roman".*?<w:sz w:val="24"\/>/);
    const other = await buildDoc({ type: 'doc', attrs: { fontFamily: 'Arial', fontSize: 10.5 }, content: [paragraph(text('a'))] });
    expect(other.styles).toMatch(/<w:docDefaults>.*?w:ascii="Arial".*?<w:sz w:val="21"\/>/);
    expect(other.styles).toMatch(/w:styleId="Heading1".*?<w:sz w:val="35"\/>/);
  });

  it('writes the font of marks, and gives labels the font of their text', async () => {
    const { document } = await build(
      { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph(text('a', font('Georgia', 9.5)), text('b', { type: 'code' }, font('Georgia', 9.5)))] }] },
      paragraph({ type: 'inlineMath', attrs: { latex: '\\sum x' }, marks: [font(null, 20)] }),
    );
    const [first, second] = paragraphs(document);
    expect(/<w:pPr>.*?<\/w:pPr>/.exec(first)?.[0]).toMatch(/<w:rPr>.*w:ascii="Georgia".*<w:sz w:val="19"\/>/);
    expect(first).toMatch(/<w:r><w:rPr>[^/]*w:ascii="Georgia"(?:(?!<w:t).)*<w:sz w:val="19"\/>(?:(?!<w:t).)*<w:t[^>]*>a</);
    expect(first).toMatch(/w:ascii="Consolas"(?:(?!<w:t).)*<w:sz w:val="20"\/>(?:(?!<w:t).)*<w:t[^>]*>b</);
    expect(second).toMatch(/<m:r>.*<w:sz w:val="40"\/>/);
    expect(second).toMatch(/<m:ctrlPr>.*<w:sz w:val="40"\/>.*<\/m:ctrlPr><\/m:naryPr>/);
  });
});
