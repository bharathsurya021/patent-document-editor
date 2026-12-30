// @vitest-environment jsdom
import { getSchema, type JSONContent } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { createExtensions } from '@/editor/extensions';
import { importDocx, ImportError, type ImportOptions } from '@/editor/import';
import { jsonReader, resolveLists } from '@/editor/numbering/numbering';

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
  'xmlns:v="urn:schemas-microsoft-com:vml"',
].join(' ');
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RELS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';

interface Source {
  body: string;
  numbering?: string;
  styles?: string;
  /** Extra relationships as [id, type, target, external?]. */
  links?: [string, string, string, boolean?][];
  files?: Record<string, string | Uint8Array>;
}

async function docx({ body, numbering = '', styles = '', links = [], files = {} }: Source): Promise<Blob> {
  const zip = new JSZip();
  const all: NonNullable<Source['links']> = [['s', 'styles', 'styles.xml'], ['n', 'numbering', 'numbering.xml'], ...links];
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file('_rels/.rels', `<Relationships ${RELS}><Relationship Id="d" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file(
    'word/_rels/document.xml.rels',
    `<Relationships ${RELS}>${all.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`,
  );
  zip.file('word/document.xml', `<w:document ${NS}><w:body>${body}</w:body></w:document>`);
  zip.file('word/styles.xml', `<w:styles ${NS}>${styles}</w:styles>`);
  zip.file('word/numbering.xml', `<w:numbering ${NS}>${numbering}</w:numbering>`);
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return new Blob([(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })) as BlobPart]);
}

const schema = getSchema(createExtensions());

async function load(source: Source | string, options?: ImportOptions) {
  const result = await importDocx(await docx(typeof source === 'string' ? { body: source } : source), options);
  Node.fromJSON(schema, result.doc).check();
  return { ...result, blocks: result.doc.content ?? [] };
}

const run = (text: string, props = '') => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (content: string, props = '') => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${content}</w:p>`;
const formula = '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>';
const font = (value: string, fontFamily: string | null, fontSize: number | null): JSONContent => ({
  type: 'text', text: value, marks: [{ type: 'textStyle', attrs: { fontFamily, fontSize } }],
});
const text = (value: string, props = '') => para(run(value), props);
const numPr = (numId: number, level: number) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`;
const item = (numId: number, level: number, value = 'x') => text(value, numPr(numId, level));

const level = (index: number, format: string, label: string, { start = 1, extra = '' } = {}) =>
  `<w:lvl w:ilvl="${index}"><w:start w:val="${start}"/>${format.startsWith('<') ? format : `<w:numFmt w:val="${format}"/>`}${extra}` +
  `<w:lvlText w:val="${label}"/><w:pPr><w:ind w:left="${720 * (index + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
const abstract = (id: number, ...content: string[]) => `<w:abstractNum w:abstractNumId="${id}">${content.join('')}</w:abstractNum>`;
const num = (id: number, abstractId: number, overrides = '') => `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/>${overrides}</w:num>`;
const startAt = (index: number, start: number) => `<w:lvlOverride w:ilvl="${index}"><w:startOverride w:val="${start}"/></w:lvlOverride>`;
const padded = (format: string) =>
  `<mc:AlternateContent><mc:Choice Requires="w14"><w:numFmt w:val="custom" w:format="${format}"/></mc:Choice><mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>`;
const three = [level(0, 'decimal', '%1.'), level(1, 'lowerLetter', '%2)'), level(2, 'lowerRoman', '(%3)')];


/** Labels in reading order, as the editor resolves them. */
function labels(doc: JSONContent): string[] {
  const byItem = new Map(resolveLists(doc, jsonReader).flatMap((list) => list.labels.map((label, i) => [list.node.content?.[i], label] as const)));
  const read = (node: JSONContent): string[] => [...(byItem.has(node) ? [byItem.get(node) ?? ''] : []), ...(node.content ?? []).flatMap(read)];
  return read(doc);
}

const plain = (node: JSONContent): string => node.text ?? (node.content ?? []).map(plain).join('');

describe('list labels', () => {
  // The expected labels are what Microsoft Word shows for the same files (ListFormat.ListString).
  const cases: Record<string, { numbering: string; items: [number, number][]; expected: string }> = {
    'zero-padded formats': {
      numbering: abstract(0, level(0, padded('0001, 0002, 0003, ...'), '[%1]'), level(1, 'decimalZero', '(%2)'), level(2, padded('001, 002, 003, ...'), '%3', { start: 98 })) + num(1, 0),
      items: [[1, 0], [1, 0], [1, 1], [1, 2], [1, 2], [1, 2], [1, 2]],
      expected: '[0001] [0002] (01) 098 099 100 101',
    },
    'multi-level text, starting below the top level': {
      numbering: abstract(0, level(0, 'decimal', '%1'), level(1, 'decimal', '%1.%2'), level(2, 'decimal', '%1.%2.%3')) + num(1, 0),
      items: [[1, 1], [1, 1], [1, 0], [1, 1], [1, 2], [1, 0], [1, 2]],
      expected: '1.1 1.2 2 2.1 2.1.1 3 3.1.1',
    },
    'a counter shared by two lists': {
      numbering: abstract(0, ...three) + num(1, 0) + num(2, 0),
      items: [[1, 0], [1, 0], [2, 0], [2, 1], [1, 0], [1, 1]],
      expected: '1. 2. 3. a) 4. a)',
    },
    'start overrides': {
      numbering: abstract(0, ...three) + num(1, 0) + num(2, 0, startAt(0, 5)) + num(3, 0, startAt(0, 1) + startAt(1, 3)),
      items: [[1, 0], [1, 0], [2, 0], [2, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 0], [3, 1], [1, 1], [1, 0]],
      expected: '1. 2. 5. 6. 7. 8. 1. c) 2. c) d) 3.',
    },
    'levels that do not restart': {
      numbering:
        abstract(0, level(0, 'decimal', '%1.'), level(1, 'lowerLetter', '%2)', { extra: '<w:lvlRestart w:val="0"/>' }), level(2, 'lowerRoman', '(%3)', { extra: '<w:lvlRestart w:val="1"/>' })) + num(1, 0),
      items: [[1, 0], [1, 1], [1, 2], [1, 1], [1, 2], [1, 0], [1, 1], [1, 2]],
      expected: '1. a) (i) b) (ii) 2. c) (i)',
    },
    'a replaced level': {
      numbering: abstract(0, ...three) + num(1, 0) + num(2, 0, `<w:lvlOverride w:ilvl="0">${level(0, 'upperRoman', 'Art. %1', { start: 4 })}</w:lvlOverride>`),
      items: [[1, 0], [1, 0], [2, 0], [2, 0], [1, 0]],
      expected: '1. 2. Art. III Art. IV 5.',
    },
  };

  it.each(Object.entries(cases))('match Word for %s', async (_, { numbering, items, expected }) => {
    const { doc } = await load({ numbering, body: items.map(([id, at]) => item(id, at)).join('') });
    expect(labels(doc).join(' ')).toBe(expected);
  });

  it('follow numbering linked through styles', async () => {
    const { doc } = await load({
      styles:
        '<w:style w:type="numbering" w:styleId="L"><w:name w:val="L"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="N1"><w:name w:val="N1"/><w:pPr><w:numPr><w:numId w:val="3"/></w:numPr></w:pPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="N2"><w:name w:val="N2"/><w:basedOn w:val="N1"/></w:style>',
      numbering:
        abstract(0, '<w:styleLink w:val="L"/>', ...three) + abstract(1, '<w:numStyleLink w:val="L"/>') +
        abstract(2, level(0, 'decimal', 'S%1', { extra: '<w:pStyle w:val="N1"/>' }), level(1, 'decimal', 'S%1.%2', { extra: '<w:pStyle w:val="N2"/>' })) +
        num(1, 0) + num(2, 1) + num(3, 2),
      body: item(2, 0) + item(2, 1) + text('s', '<w:pStyle w:val="N1"/>') + text('s', '<w:pStyle w:val="N2"/>') + text('off', `<w:pStyle w:val="N1"/>${numPr(0, 0)}`),
    });
    expect(labels(doc).join(' ')).toBe('1. a) S1 S1.1');
  });

  it('continue across claims in a patent specification', async () => {
    const numbering =
      abstract(0, level(0, padded('0001, 0002, 0003, ...'), '[%1]')) + abstract(1, level(0, 'decimal', '%1.')) + num(1, 0) + num(2, 1);
    const pageBreak = para('<w:r><w:br w:type="page"/></w:r>');
    const { doc, blocks } = await load({
      numbering,
      body: item(1, 0) + item(1, 0) + pageBreak + item(2, 0) + item(2, 0) + pageBreak + text('Abstract') + item(1, 0),
    });
    expect(blocks.map((node) => node.type)).toEqual(['orderedList', 'pageBreak', 'orderedList', 'pageBreak', 'paragraph', 'orderedList']);
    expect(labels(doc)).toEqual(['[0001]', '[0002]', '1.', '2.', '[0003]']);
    expect(blocks[0].attrs).toMatchObject({ prefix: '[', suffix: ']', pad: 4, numStyle: 'decimal', continued: false });
    expect(blocks[5].attrs).toMatchObject({ continued: true });
  });

  it('do not continue a different list that looks the same', async () => {
    const numbering = abstract(0, ...three) + abstract(1, ...three) + num(1, 0) + num(2, 1);
    const { doc, blocks } = await load({ numbering, body: item(1, 0) + text('-') + item(2, 0) + text('-') + item(1, 0) });
    expect(labels(doc)).toEqual(['1.', '1.', '2.']);
    expect(blocks[4].attrs).toMatchObject({ start: 2, continued: false });
  });
});

describe('list structure', () => {
  const numbering = abstract(0, ...three) + num(1, 0);

  it('keeps unnumbered text in the item it lines up with', async () => {
    const { blocks } = await load({
      numbering,
      body: item(1, 0, 'a') + item(1, 1, 'b') + text('in b', '<w:ind w:left="1440"/>') + text('in a', '<w:ind w:left="720"/>') + item(1, 0, 'c') + text('out'),
    });
    expect(blocks.map((node) => node.type)).toEqual(['orderedList', 'paragraph']);
    const [first] = blocks[0].content ?? [];
    expect(first.content?.map((node) => node.type)).toEqual(['paragraph', 'orderedList', 'paragraph']);
    expect(plain(first.content?.[1] ?? {})).toBe('bin b');
  });

  it('writes the number of a numbered heading into its text', async () => {
    const styles = '<w:style w:type="paragraph" w:styleId="H"><w:name w:val="heading 2"/></w:style>';
    const { blocks, warnings } = await load({ numbering, styles, body: text('Scope', `<w:pStyle w:val="H"/>${numPr(1, 0)}`) });
    expect(blocks[0]).toMatchObject({ type: 'heading', attrs: { level: 2 }, content: [{ text: '1. Scope' }] });
    expect(warnings).toHaveLength(1);
  });
});

describe('text', () => {
  const style = (id: string, name: string, content: string, type = 'paragraph') =>
    `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${content}</w:style>`;

  it('finds headings through names, outline levels and inheritance', async () => {
    const styles =
      style('berschrift1', 'heading 1', '<w:rPr><w:b/></w:rPr>') + style('Mine', 'Mine', '<w:basedOn w:val="berschrift1"/>') +
      style('Out', 'Out', '<w:pPr><w:outlineLvl w:val="2"/></w:pPr>') + style('Toc', 'TOC Heading', '<w:basedOn w:val="berschrift1"/><w:pPr><w:outlineLvl w:val="9"/></w:pPr>') +
      style('T', 'Title', '') + style('H6', 'heading 6', '');
    const ids = ['berschrift1', 'Mine', 'Out', 'Toc', 'T', 'H6'];
    const { blocks, title, warnings } = await load({ styles, body: ids.map((id) => text(id, `<w:pStyle w:val="${id}"/>`)).join('') });
    expect(blocks.map((node) => node.attrs?.level ?? null)).toEqual([1, 1, 3, null, 1, 4]);
    expect(blocks[0].content).toEqual([font('berschrift1', null, 10)]);
    expect(title).toBe('T');
    expect(warnings).toHaveLength(1);
  });

  it('combines direct and inherited formatting like Word', async () => {
    const styles = style('P', 'P', '<w:rPr><w:b/></w:rPr>') + style('C', 'C', '<w:rPr><w:b/><w:i/></w:rPr>', 'character');
    const body = para(
      run('inherited') + run('toggled', '<w:rStyle w:val="C"/>') + run('off', '<w:b w:val="0"/>') + run('u', '<w:b w:val="false"/><w:u w:val="single"/>') +
        run('none', '<w:b w:val="0"/><w:u w:val="none"/><w:strike/>') +
        run('up', '<w:b w:val="0"/><w:vertAlign w:val="superscript"/>') + run('down', '<w:b w:val="0"/><w:vertAlign w:val="subscript"/>') +
        run('base', '<w:b w:val="0"/><w:vertAlign w:val="baseline"/>'),
      '<w:pStyle w:val="P"/>',
    );
    const { blocks } = await load({ styles, body });
    expect(blocks[0].content?.map((node) => [node.text, ...(node.marks ?? []).map((mark) => mark.type)])).toEqual([
      ['inherited', 'bold'], ['toggled', 'italic'], ['off'], ['u', 'underline'], ['none', 'strike'],
      ['up', 'superscript'], ['down', 'subscript'], ['base'],
    ]);
  });

  it('resolves fonts and sizes like Word and marks only what differs from the body text', async () => {
    const face = (name: string, size?: number) => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}"/>${size ? `<w:sz w:val="${size * 2}"/>` : ''}`;
    const styles =
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:ascii="Ignored"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      style('H', 'heading 1', '<w:rPr><w:rFonts w:asciiTheme="majorHAnsi"/><w:sz w:val="32"/></w:rPr>') +
      style('Big', 'Big', '<w:rPr><w:sz w:val="28"/></w:rPr>') +
      style('C', 'C', `<w:rPr>${face('Georgia')}</w:rPr>`, 'character');
    const { doc, blocks, warnings } = await load({
      styles,
      links: [['t', 'theme', 'theme1.xml']],
      files: {
        'word/theme1.xml': `<a:theme ${NS}><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Aptos Display"/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
      },
      body:
        text('Heading', '<w:pStyle w:val="H"/>') +
        para(run('Most of the text is set directly in this font. ', face('Arial', 12)) + run('theme') + run('style', `<w:rStyle w:val="C"/><w:sz w:val="24"/>`) + run('α', face('Symbol', 12)) + run('x()', face('Consolas', 9)), '') +
        text('big', '<w:pStyle w:val="Big"/>') +
        para(run('odd', '<w:rFonts w:ascii="x;color:red"/>')),
    });
    expect(doc.attrs).toEqual({ fontFamily: 'Arial', fontSize: 12 });
    expect(blocks.map((block) => block.content)).toEqual([
      [font('Heading', 'Aptos Display', 16)],
      [
        { type: 'text', text: 'Most of the text is set directly in this font. ' }, font('theme', 'Aptos', 11), font('style', 'Georgia', null),
        font('α', 'Aptos', null), { type: 'text', text: 'x()', marks: [{ type: 'code' }] },
      ],
      [font('big', 'Aptos', 14)],
      [font('odd', 'Aptos', 11)],
    ]);
    expect(warnings).toEqual([]);
  });

  it('takes the document font from running text, not from headings and tables', async () => {
    const size = (points: number) => `<w:sz w:val="${points * 2}"/>`;
    const { doc, blocks } = await load(
      para(run('A long heading that outweighs the text', size(16)), '<w:outlineLvl w:val="6"/>') + para(run('Body', size(13))) +
        `<w:tbl><w:tr><w:tc>${para(run('A long cell that outweighs the text', size(9)))}</w:tc></w:tr></w:tbl>` + para(run('H', size(13)) + formula),
    );
    expect(doc.attrs).toEqual({ fontFamily: 'Times New Roman', fontSize: 13 });
    // Level 7 becomes level 4, which shows 14 pt over 13 pt text.
    expect(blocks[0].content?.[0].marks).toEqual(font('', null, 16).marks);
    expect(blocks[1].content?.[0].marks).toBeUndefined();
    expect(JSON.stringify(blocks[2])).toContain('"fontSize":9');
    expect(JSON.stringify(blocks[3])).not.toContain('textStyle');
  });

  it('keeps safe links only, from relationships and from fields', async () => {
    const field = (instruction: string, result: string) =>
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${instruction}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const { blocks, warnings } = await load({
      links: [['good', 'hyperlink', 'https://example.com/a', true], ['bad', 'hyperlink', 'javascript:alert(1)', true]],
      body: para(
        `<w:hyperlink r:id="good">${run('good')}</w:hyperlink><w:hyperlink r:id="bad">${run('bad')}</w:hyperlink>` +
          field('HYPERLINK "https://example.com/b" \\o "tip"', 'field') + field('HYPERLINK "file:///c:/x"', 'file') + field('PAGE', '7'),
      ),
    });
    const links = blocks[0].content?.map((node) => [node.text, node.marks?.[0]?.attrs?.href]);
    expect(links).toEqual([['good', 'https://example.com/a'], ['bad', undefined], ['field', 'https://example.com/b'], ['file7', undefined]]);
    expect(warnings).toHaveLength(2);
  });

  it('accepts tracked changes', async () => {
    const mark = (name: string) => `<w:${name} w:id="1" w:author="a"/>`;
    const { blocks, warnings } = await load(
      para(`${run('kept ')}<w:ins>${run('added')}</w:ins><w:del><w:r><w:delText>gone</w:delText></w:r></w:del>`) +
        para(run('joined '), `<w:rPr>${mark('del')}</w:rPr>`) + text('here') + para(`<w:moveFrom>${run('moved')}</w:moveFrom>`, `<w:rPr>${mark('moveFrom')}</w:rPr>`) + text('end'),
    );
    expect(blocks.map(plain)).toEqual(['kept added', 'joined here', 'end']);
    expect(warnings).toHaveLength(1);
  });

  it('turns markup in the text into nothing but text', async () => {
    const { blocks } = await load(text('&lt;img src=x onerror=alert(1)&gt;'));
    expect(blocks[0].content).toEqual([{ type: 'text', text: '<img src=x onerror=alert(1)>' }]);
  });

  it('moves notes to the end and reports what is left out once', async () => {
    const { blocks, warnings } = await load({
      links: [['f', 'footnotes', 'footnotes.xml'], ['h', 'header', 'header1.xml']],
      files: {
        'word/footnotes.xml': `<w:footnotes ${NS}><w:footnote w:id="2">${para(`<w:r><w:footnoteRef/></w:r>${run(' The note')}`)}</w:footnote></w:footnotes>`,
        'word/header1.xml': `<w:hdr ${NS}>${text('Confidential')}</w:hdr>`,
      },
      body: para(`${run('Claim')}<w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:commentReference w:id="0"/></w:r>${run('red', '<w:color w:val="FF0000"/>')}${run('red', '<w:color w:val="FF0000"/>')}`),
    });
    expect(blocks.map(plain)).toEqual(['Claim[1]redred', '', '[1] The note']);
    expect(warnings).toHaveLength(4);
  });
});

describe('pictures', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...Array(20).fill(0)]);
  const picture = (id: string, attribute = 'embed') =>
    `<w:r><w:drawing><wp:inline><wp:extent cx="2865755" cy="100"/><wp:docPr id="1" name="n" descr="Alt text"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:${attribute}="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const styles = '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:rPr><w:i/></w:rPr></w:style>';
  const source: Source = {
    styles,
    links: [['ok', 'image', 'media/a.png'], ['bad', 'image', 'media/b.emf'], ['out', 'image', 'https://tracker.example/x.png', true]],
    files: { 'word/media/a.png': png, 'word/media/b.emf': 'not a picture at all' },
    body: para(picture('ok')) + text('The caption', '<w:pStyle w:val="Caption"/>') + para(picture('ok')) + para(picture('bad')) + para(picture('out', 'link')),
  };

  it('embeds them, and never fetches one from elsewhere', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { blocks, warnings } = await load(source);
    vi.unstubAllGlobals();
    expect(fetch).not.toHaveBeenCalled();
    expect(blocks[0]).toMatchObject({ type: 'figure', attrs: { alt: 'Alt text', width: 50 }, content: [{ text: 'The caption' }] });
    expect(blocks[0].attrs?.src).toMatch(/^data:image\/png;base64,/);
    expect(blocks.map((node) => node.type)).toEqual(['figure', 'figure', 'paragraph', 'paragraph']);
    expect(plain(blocks[2])).toBe('[Image: Alt text]');
    expect(warnings).toHaveLength(2);
  });

  it('hands each file to the host once', async () => {
    const onImageUpload = vi.fn(async (file: File) => ({ src: `https://cdn.example/${file.name}` }));
    const { blocks } = await load(source, { onImageUpload });
    expect(onImageUpload).toHaveBeenCalledTimes(1);
    expect(onImageUpload.mock.calls[0][0].type).toBe('image/png');
    expect(blocks[1].attrs?.src).toBe('https://cdn.example/a.png');
  });

  it('embeds a picture when the upload fails or returns an unsafe address', async () => {
    for (const onImageUpload of [async () => Promise.reject(new Error('offline')), async () => ({ src: 'javascript:alert(1)' })]) {
      const { blocks } = await load(source, { onImageUpload });
      expect(blocks[0].attrs?.src).toMatch(/^data:image\/png/);
    }
  });
});

describe('other blocks', () => {
  it('rebuilds merged table cells', async () => {
    const cell = (value: string, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr>${text(value)}</w:tc>`;
    const { blocks } = await load(
      '<w:tbl><w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="3000"/><w:gridCol w:w="1500"/></w:tblGrid>' +
        `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('a', '<w:gridSpan w:val="2"/>')}${cell('b')}</w:tr>` +
        `<w:tr>${cell('c', '<w:vMerge w:val="restart"/>')}${cell('d')}${cell('e')}</w:tr>` +
        `<w:tr>${cell('', '<w:vMerge/>')}${cell('f')}</w:tr></w:tbl>`,
    );
    const rows = blocks[0].content?.map((row) => row.content?.map((node) => [node.type, plain(node), node.attrs?.colspan, node.attrs?.rowspan, node.attrs?.colwidth]));
    expect(rows).toEqual([
      [['tableHeader', 'a', 2, 1, [100, 200]], ['tableHeader', 'b', 1, 1, [100]]],
      [['tableCell', 'c', 1, 2, [100]], ['tableCell', 'd', 1, 1, [200]], ['tableCell', 'e', 1, 1, [100]]],
      [['tableCell', 'f', 1, 1, [200]], ['tableCell', '', 1, 1, [100]]],
    ]);
  });

  it('recognises rules, page breaks, sections and text boxes', async () => {
    const { blocks } = await load(
      para('', '<w:pBdr><w:bottom w:val="single"/></w:pBdr>') + para(`${run('a')}<w:r><w:br w:type="page"/></w:r>${run('b')}`) +
        text('c', '<w:sectPr/>') + text('d', '<w:pageBreakBefore/>') +
        para(`<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wps:txbx><w:txbxContent>${text('boxed')}</w:txbxContent></wps:txbx></wp:anchor></w:drawing></mc:Choice><mc:Fallback>${'<w:pict><v:textbox><w:txbxContent>' + text('boxed') + '</w:txbxContent></v:textbox></w:pict>'}</mc:Fallback></mc:AlternateContent></w:r>${run('e')}`) +
        '<w:sectPr/>',
    );
    expect(blocks.map((node) => (node.type === 'paragraph' ? plain(node) : node.type))).toEqual([
      'horizontalRule', 'a', 'pageBreak', 'b', 'c', 'pageBreak', 'd', 'e', 'boxed',
    ]);
  });

  it('keeps an equation it cannot convert as text', async () => {
    const r = (value: string) => `<m:r><m:t>${value}</m:t></m:r>`;
    const { blocks, warnings } = await load(
      para(`<m:oMath><m:f><m:num>${r('α')}</m:num><m:den>${r('2')}</m:den></m:f></m:oMath>`) + para(`<m:oMath><m:mystery>${r('x+1')}</m:mystery></m:oMath>`),
    );
    expect(blocks[0].content?.[0]).toMatchObject({ type: 'inlineMath', attrs: { latex: '\\frac{\\alpha}{2}' } });
    expect(plain(blocks[1])).toBe('x+1');
    expect(warnings).toHaveLength(1);
  });
});

describe('untrusted files', () => {
  const bytes = (...content: number[]) => new Blob([new Uint8Array(content)]);
  const failure = (file: Blob) => importDocx(file).then(() => 'imported', (error: unknown) => (error instanceof ImportError ? error.message : String(error)));

  it('explains what is wrong with files that are not .docx', async () => {
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    expect(await failure(new Blob([]))).toMatch(/empty/);
    expect(await failure(new Blob(['hello']))).toMatch(/not a Word document/);
    expect(await failure(bytes(...ole))).toMatch(/older Word file \(\.doc\)/);
    expect(await failure(bytes(...ole, ...[...'EncryptedPackage'].flatMap((c) => [c.charCodeAt(0), 0])))).toMatch(/password/);
    expect(await failure(bytes(0x50, 0x4b, 3, 4, 1, 2, 3))).toMatch(/damaged/);
    const zip = new JSZip().file('notes.txt', 'x');
    expect(await failure(new Blob([(await zip.generateAsync({ type: 'uint8array' })) as BlobPart]))).toMatch(/not a Word document/);
  });

  it('refuses files that are too large, however small they look', async () => {
    expect(await failure({ size: 26 * 1024 * 1024 } as Blob)).toMatch(/25 MB/);
    const bomb = await docx({ body: '', files: { 'word/styles.xml': `<a>${' '.repeat(61 * 1024 * 1024)}</a>` } });
    expect(bomb.size).toBeLessThan(200_000);
    expect(await failure(bomb)).toMatch(/unpacks to more/);
    const many = Object.fromEntries(Array.from({ length: 4001 }, (_, i) => [`x/${i}`, '']));
    expect(await failure(await docx({ body: '', files: many }))).toMatch(/unpacks to more/);
  });

  it('refuses entity expansion, broken XML and extreme nesting', { timeout: 30_000 }, async () => {
    const withDocument = (xml: string) => docx({ body: '', files: { 'word/document.xml': xml } });
    expect(await failure(await withDocument('<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>'))).toMatch(/damaged/);
    expect(await failure(await withDocument('<w:document><w:body>'))).toMatch(/damaged/);
    expect(await failure(await withDocument(`<a>${'<b>'.repeat(5000)}${'</b>'.repeat(5000)}</a>`))).toMatch(/nested too deeply/);
  });

  it('survives styles and numbering that refer to themselves', async () => {
    const { blocks } = await load({
      styles:
        '<w:style w:type="paragraph" w:styleId="A"><w:name w:val="A"/><w:basedOn w:val="B"/></w:style><w:style w:type="paragraph" w:styleId="B"><w:name w:val="B"/><w:basedOn w:val="A"/></w:style>' +
        '<w:style w:type="numbering" w:styleId="L"><w:name w:val="L"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>',
      numbering: abstract(0, '<w:numStyleLink w:val="L"/>') + num(1, 0),
      body: text('a', '<w:pStyle w:val="A"/>') + item(1, 0, 'b') + '<w:tbl/>',
    });
    expect(blocks.map(plain)).toEqual(['a', 'b']);
  });

  it('gives an empty document one paragraph', async () => {
    expect((await load('')).blocks).toMatchObject([{ type: 'paragraph' }]);
  });
});
