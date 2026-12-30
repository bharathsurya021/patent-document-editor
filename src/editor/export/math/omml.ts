/**
 * MathML tree -> Office Math (OMML), so formulas stay editable in Word.
 * Constructs Word has no equivalent for throw `UnsupportedMathError`; the
 * caller then falls back to a picture or the LaTeX source.
 */
import type { MmlNode, TextNode } from 'mathjax-full/js/core/MmlTree/MmlNode.js';
import { escapeXml } from '../shared/xml';

export class UnsupportedMathError extends Error {
  constructor(construct: string) {
    super(`Word has no equivalent for ${construct}`);
    this.name = 'UnsupportedMathError';
  }
}

const NAMESPACES =
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ' +
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** Word draws a dotted placeholder for empty arguments; this keeps them blank. */
const BLANK = '<m:r><m:t>\u200B</m:t></m:r>';

const APPLY_FUNCTION = '\u2061';
const INVISIBLE = /^[\u2061-\u2064]*$/;
const NARY = new Set('∑∏∐∫∬∭⨌∮∯∰⋃⋂⋁⋀⨁⨂⨀⨄⨆');

/** Values of MathJax's TEXCLASS that end an operand. */
const TEX = { BIN: 2, REL: 3, OPEN: 4, CLOSE: 5, PUNCT: 6 } as const;

const ACCENTS: Record<string, string> = {
  '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '˙': '\u0307', '.': '\u0307',
  '¨': '\u0308', 'ˇ': '\u030C', '˘': '\u0306', '´': '\u0301', '`': '\u0300', '˚': '\u030A',
  '→': '\u20D7', '\u20D7': '\u20D7', '⃛': '\u20DB', '…': '\u20DB',
};
const BARS = new Set(['¯', '‾', '―', '_', '\u2013', '\u2015', '\u0332', '\u0305']);
const GROUPS = new Set('⏞⏟⏠⏡⎴⎵←→↔⇐⇒⇔↼⇀↽⇁⟵⟶⟷↩↪⇌⇋↦');

/** MathML variant -> OMML script and style. */
const VARIANTS: Record<string, { scr?: string; sty?: string }> = {
  normal: { sty: 'p' },
  bold: { sty: 'b' },
  italic: { sty: 'i' },
  'bold-italic': { sty: 'bi' },
  'double-struck': { scr: 'double-struck', sty: 'p' },
  script: { scr: 'script', sty: 'p' },
  'bold-script': { scr: 'script', sty: 'b' },
  fraktur: { scr: 'fraktur', sty: 'p' },
  'bold-fraktur': { scr: 'fraktur', sty: 'b' },
  'sans-serif': { scr: 'sans-serif', sty: 'p' },
  'bold-sans-serif': { scr: 'sans-serif', sty: 'b' },
  'sans-serif-italic': { scr: 'sans-serif', sty: 'i' },
  'sans-serif-bold-italic': { scr: 'sans-serif', sty: 'bi' },
  monospace: { scr: 'monospace', sty: 'p' },
  '-tex-calligraphic': { scr: 'script', sty: 'p' },
  '-tex-bold-calligraphic': { scr: 'script', sty: 'b' },
  '-tex-oldstyle': { sty: 'p' },
  '-tex-bold-oldstyle': { sty: 'b' },
  '-tex-mathit': { sty: 'i' },
};

const SPACES: ReadonlyArray<[number, string]> = [
  [1, '\u2003'], [0.5, '\u2002'], [0.27, '\u2004'], [0.2, '\u2005'], [0.12, '\u2009'], [0.04, '\u200A'],
];

interface Style {
  color?: string;
}

/** Converts a parsed formula to an `m:oMath` (inline) or `m:oMathPara` (display) element. */
export function toOmml(root: MmlNode, display: boolean): string {
  const body = row([root], {}) || BLANK;
  return display
    ? `<m:oMathPara ${NAMESPACES}><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr><m:oMath>${body}</m:oMath></m:oMathPara>`
    : `<m:oMath ${NAMESPACES}>${body}</m:oMath>`;
}

function kids(node: MmlNode): MmlNode[] {
  return (node.childNodes ?? []).filter(Boolean) as MmlNode[];
}

function textOf(node: MmlNode): string {
  if (node.isKind('text')) return (node as unknown as TextNode).getText();
  return kids(node).map(textOf).join('');
}

function attr(node: MmlNode, name: string): string {
  const value = node.attributes.getExplicit(name);
  return value === undefined || value === null ? '' : String(value);
}

function el(name: string, content: string): string {
  return `<m:${name}>${content || BLANK}</m:${name}>`;
}

function val(name: string, value: string): string {
  return `<m:${name} m:val="${escapeXml(value)}"/>`;
}

function isFence(node: MmlNode): boolean {
  return node.isKind('mrow') && node.getProperty('open') !== undefined && node.getProperty('close') !== undefined;
}

/** Containers that only group: their children can join the surrounding row. */
function isTransparent(node: MmlNode): boolean {
  if (isFence(node)) return false;
  if (node.isKind('mstyle')) return !attr(node, 'mathcolor');
  return ['math', 'mrow', 'inferredMrow', 'TeXAtom', 'mpadded'].some((kind) => node.isKind(kind));
}

function flatten(nodes: readonly MmlNode[]): MmlNode[] {
  return nodes.flatMap((node) => (isTransparent(node) ? flatten(kids(node)) : [node]));
}

/** Unwraps groups that hold exactly one node, e.g. `{\sum}`. */
function core(node: MmlNode): MmlNode {
  const flat = flatten([node]);
  return flat.length === 1 ? flat[0] : node;
}

function isScripted(node: MmlNode): boolean {
  return ['msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover'].some((kind) => node.isKind(kind));
}

/** The operator a (possibly scripted) node is built on. */
function nucleus(node: MmlNode): MmlNode {
  return isScripted(node) ? core(kids(node)[0]) : node;
}

function isNary(node: MmlNode): boolean {
  const base = nucleus(node);
  return base.isKind('mo') && NARY.has(textOf(base));
}

/** `lim`, `max`, ... set as operators with a limit underneath. */
function isLimitOperator(node: MmlNode): boolean {
  const base = nucleus(node);
  return node.isKind('munder') && base.isKind('mo') && /^\p{L}{2,}/u.test(textOf(base));
}

function isApply(node: MmlNode | undefined): boolean {
  return !!node && node.isKind('mo') && textOf(node) === APPLY_FUNCTION;
}

/** End index of the operand starting at `start`: stops before +, =, commas and closers. */
function operandEnd(items: readonly MmlNode[], start: number): number {
  let depth = 0;
  for (let i = start; i < items.length; i++) {
    const item = items[i];
    if (!item.isKind('mo')) continue;
    if (item.texClass === TEX.OPEN) depth++;
    else if (item.texClass === TEX.CLOSE) {
      if (depth === 0) return i;
      depth--;
    } else if (
      depth === 0 && i > start &&
      (item.texClass === TEX.BIN || item.texClass === TEX.REL || item.texClass === TEX.PUNCT)
    ) {
      return i;
    }
  }
  return items.length;
}

/** The argument of a named function: one item, or a parenthesised group. */
function argumentEnd(items: readonly MmlNode[], start: number): number {
  let i = start;
  while (i < items.length && items[i].isKind('mspace')) i++;
  if (i >= items.length) return i;
  if (!items[i].isKind('mo')) {
    // `\sin \cos x`: the argument is itself a function application.
    return isApply(items[i + 1]) ? argumentEnd(items, i + 2) : i + 1;
  }
  if (items[i].texClass !== TEX.OPEN) return start;
  let depth = 0;
  for (; i < items.length; i++) {
    if (items[i].texClass === TEX.OPEN) depth++;
    if (items[i].texClass === TEX.CLOSE && --depth === 0) return i + 1;
  }
  return start;
}

function row(nodes: readonly MmlNode[], style: Style): string {
  const items = flatten(nodes);
  let out = '';
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (isApply(items[i + 1])) {
      const end = argumentEnd(items, i + 2);
      out += el('func', el('fName', convert(item, style)) + el('e', row(items.slice(i + 2, end), style)));
      i = end - 1;
    } else if (isNary(item)) {
      const end = operandEnd(items, i + 1);
      out += nary(item, row(items.slice(i + 1, end), style), style);
      i = end - 1;
    } else if (isLimitOperator(item)) {
      const end = operandEnd(items, i + 1);
      out += el('func', el('fName', convert(item, style)) + el('e', row(items.slice(i + 1, end), style)));
      i = end - 1;
    } else {
      out += convert(item, style);
    }
  }
  return out;
}

function arg(name: string, node: MmlNode | undefined, style: Style): string {
  return el(name, node ? row([node], style) : '');
}

function convert(node: MmlNode, style: Style): string {
  if (isTransparent(node)) return row(kids(node), style);
  if (isFence(node)) return fence(node, style);
  const [first, second, third] = kids(node);

  switch (node.kind) {
    case 'mi':
    case 'mn':
    case 'mo':
      return token(node, style);
    case 'mtext':
    case 'ms':
      return run(textOf(node).replace(/\u00A0/g, ' '), '<m:nor/>', style, textWeight(node));
    case 'mspace':
      return space(attr(node, 'width'), style);
    case 'mstyle':
      return row(kids(node), { ...style, color: hexColor(attr(node, 'mathcolor')) ?? style.color });
    case 'mfrac':
      return el('f', fractionProps(node) + arg('num', first, style) + arg('den', second, style));
    case 'msqrt':
      return el('rad', '<m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>' + el('e', row(kids(node), style)));
    case 'mroot':
      return el('rad', arg('deg', second, style) + arg('e', first, style));
    case 'msub':
      return el('sSub', arg('e', first, style) + arg('sub', second, style));
    case 'msup':
      return el('sSup', arg('e', first, style) + arg('sup', second, style));
    case 'msubsup':
      return el('sSubSup', arg('e', first, style) + arg('sub', second, style) + arg('sup', third, style));
    case 'munder':
      return attach(first, second, 'bot', style);
    case 'mover':
      return attach(first, second, 'top', style);
    case 'munderover':
      return limit('limUpp', limit('limLow', row([first], style), row([second], style)), row([third], style));
    case 'mtable':
      return table(node, style);
    case 'menclose':
      return enclose(node, style);
    case 'mphantom':
      return el('phant', '<m:phantPr><m:show m:val="0"/></m:phantPr>' + el('e', row(kids(node), style)));
    default:
      throw new UnsupportedMathError(`<${node.kind}>`);
  }
}

function token(node: MmlNode, style: Style): string {
  const text = textOf(node);
  if (INVISIBLE.test(text)) return '';
  const explicit = attr(node, 'mathvariant');
  // MathML sets single-letter identifiers in italics and longer ones upright.
  const variant = explicit || (node.isKind('mi') && [...text].length > 1 ? 'normal' : '');
  const { scr, sty } = VARIANTS[variant] ?? {};
  const isWord = node.isKind('mo') && /^\p{L}{2,}/u.test(text);
  const props = (scr ? val('scr', scr) : '') + (sty || isWord ? val('sty', sty ?? 'p') : '');
  return run(text, props, style);
}

function run(text: string, mathProps: string, style: Style, wordProps = ''): string {
  if (!text) return '';
  // The docx library drops text that is only white space, so it needs company.
  const kept = text.trim() ? text : `${text}\u200B`;
  const color = style.color ? `<w:color w:val="${style.color}"/>` : '';
  const font = '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>';
  return (
    `<m:r>${mathProps ? `<m:rPr>${mathProps}</m:rPr>` : ''}<w:rPr>${font}${wordProps}${color}</w:rPr>` +
    `<m:t xml:space="preserve">${escapeXml(kept)}</m:t></m:r>`
  );
}

function textWeight(node: MmlNode): string {
  const variant = attr(node, 'mathvariant');
  return (variant.includes('bold') ? '<w:b/>' : '') + (variant.includes('italic') ? '<w:i/>' : '');
}

function hexColor(value: string): string | undefined {
  const named: Record<string, string> = {
    red: 'FF0000', green: '008000', blue: '0000FF', black: '000000', white: 'FFFFFF', gray: '808080',
    orange: 'FFA500', purple: '800080', brown: 'A52A2A', cyan: '00FFFF', magenta: 'FF00FF', yellow: 'FFFF00',
  };
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short) return short.slice(1).map((c) => c + c).join('').toUpperCase();
  return /^#([0-9a-f]{6})$/i.exec(value)?.[1].toUpperCase() ?? named[value.toLowerCase()];
}

function space(width: string, style: Style): string {
  const amount = /^([\d.]+)(em|ex|mu|pt)?$/.exec(width);
  if (!amount) return '';
  const perEm: Record<string, number> = { em: 1, ex: 0.43, mu: 1 / 18, pt: 0.1 };
  let rest = Math.min(Number(amount[1]) * perEm[amount[2] ?? 'em'], 10);
  let out = '';
  for (const [size, character] of SPACES) {
    while (rest >= size - 0.001) {
      out += character;
      rest -= size;
    }
  }
  return run(out, '', style);
}

function fractionProps(node: MmlNode): string {
  const thickness = attr(node, 'linethickness');
  if (thickness && parseFloat(thickness) === 0) return '<m:fPr><m:type m:val="noBar"/></m:fPr>';
  return attr(node, 'bevelled') === 'true' ? '<m:fPr><m:type m:val="skw"/></m:fPr>' : '';
}

/** `\left( ... \middle| ... \right)`. */
function fence(node: MmlNode, style: Style): string {
  const parts: MmlNode[][] = [[]];
  let separator = '';
  for (const child of kids(node).slice(1, -1)) {
    const previous = parts[parts.length - 1];
    if (isMiddle(child, previous[previous.length - 1])) {
      separator = textOf(child);
      parts.push([]);
    } else {
      previous.push(child);
    }
  }
  const props =
    val('begChr', String(node.getProperty('open'))) +
    (separator ? val('sepChr', separator) : '') +
    val('endChr', String(node.getProperty('close')));
  return el('d', `<m:dPr>${props}</m:dPr>` + parts.map((part) => el('e', row(part, style))).join(''));
}

/** MathJax brackets a `\middle` delimiter with empty CLOSE and OPEN atoms. */
function isMiddle(node: MmlNode, before: MmlNode | undefined): boolean {
  return (
    node.isKind('mo') && !!before && before.isKind('TeXAtom') &&
    before.texClass === TEX.CLOSE && textOf(before) === ''
  );
}

function nary(node: MmlNode, operand: string, style: Style): string {
  const parts = kids(node);
  const isScript = isScripted(node);
  const hasSub = isScript && !node.isKind('msup') && !node.isKind('mover');
  const hasSup = isScript && !node.isKind('msub') && !node.isKind('munder');
  const sub = hasSub ? parts[1] : undefined;
  const sup = hasSup ? parts[hasSub ? 2 : 1] : undefined;
  const isStacked = ['munder', 'mover', 'munderover'].some((kind) => node.isKind(kind));
  // Inline sums keep their limits beside the sign, as TeX does.
  const isDisplay = nucleus(node).attributes.get('displaystyle') !== false;
  const props =
    val('chr', textOf(nucleus(node))) +
    val('limLoc', isStacked && isDisplay ? 'undOvr' : 'subSup') +
    (sub ? '' : val('subHide', '1')) +
    (sup ? '' : val('supHide', '1'));
  return el(
    'nary',
    `<m:naryPr>${props}</m:naryPr>` + arg('sub', sub, style) + arg('sup', sup, style) + el('e', operand),
  );
}

function limit(kind: 'limLow' | 'limUpp', base: string, script: string): string {
  return el(kind, el('e', base) + el('lim', script));
}

/** Accents, bars, braces and plain limits above (`top`) or below (`bot`) a base. */
function attach(baseNode: MmlNode, scriptNode: MmlNode, pos: 'top' | 'bot', style: Style): string {
  const script = core(scriptNode);
  const mark = script.isKind('mo') ? textOf(script) : '';
  const base = row([baseNode], style);

  if (pos === 'top' && ACCENTS[mark] && !isStretchedArrow(script, mark)) {
    return el('acc', `<m:accPr>${val('chr', ACCENTS[mark])}</m:accPr>` + el('e', base));
  }
  if (BARS.has(mark)) {
    return el('bar', `<m:barPr>${val('pos', pos)}</m:barPr>` + el('e', base));
  }
  if (GROUPS.has(mark)) return groupCharacter(mark, pos, base, pos === 'top' ? 'bot' : 'top');

  // `\xrightarrow{text}`: Word stretches a group character, not a plain arrow.
  const arrow = core(baseNode);
  if (arrow.isKind('mo') && GROUPS.has(textOf(arrow))) {
    return groupCharacter(textOf(arrow), pos === 'top' ? 'bot' : 'top', row([scriptNode], style), pos === 'top' ? 'bot' : 'top');
  }
  return limit(pos === 'top' ? 'limUpp' : 'limLow', base, row([scriptNode], style));
}

function isStretchedArrow(node: MmlNode, mark: string): boolean {
  return mark === '→' && attr(node, 'stretchy') !== 'false';
}

/** `baseline` is the edge of the whole construct that sits on the line. */
function groupCharacter(chr: string, pos: 'top' | 'bot', base: string, baseline: 'top' | 'bot'): string {
  const props = val('chr', chr) + val('pos', pos) + val('vertJc', baseline);
  return el('groupChr', `<m:groupChrPr>${props}</m:groupChrPr>` + el('e', base));
}

function table(node: MmlNode, style: Style): string {
  for (const lines of ['columnlines', 'rowlines', 'frame']) {
    if (/solid|dashed/.test(attr(node, lines))) throw new UnsupportedMathError('ruled arrays');
  }
  const rows = kids(node).map((line) => {
    const cells = kids(line);
    return line.isKind('mlabeledtr') ? { label: cells[0], cells: cells.slice(1) } : { label: undefined, cells };
  });
  const isAligned = attr(node, 'columnalign').startsWith('right left');
  const hasLabels = rows.some((line) => line.label);
  return isAligned || hasLabels ? equationArray(rows, style) : matrix(node, rows, style);
}

interface TableLine {
  label: MmlNode | undefined;
  cells: MmlNode[];
}

/** In an equation array Word aligns on "&", with the same meaning as in LaTeX. */
function equationArray(rows: TableLine[], style: Style): string {
  const align = '<m:r><m:t>&amp;</m:t></m:r>';
  const lines = rows.map(({ label, cells }) => {
    if (cells.some((cell) => textOf(cell).includes('&'))) throw new UnsupportedMathError('"&" in aligned text');
    const tag = label ? space('2em', style) + row([...kids(label)], style) : '';
    return el('e', cells.map((cell) => row(kids(cell), style)).join(align) + tag);
  });
  return el('eqArr', lines.join(''));
}

function matrix(node: MmlNode, rows: TableLine[], style: Style): string {
  const columns = Math.max(1, ...rows.map((line) => line.cells.length));
  const aligns = attr(node, 'columnalign').split(/\s+/).filter(Boolean);
  const columnProps = Array.from({ length: columns }, (_, i) => {
    const align = aligns[Math.min(i, aligns.length - 1)] ?? 'center';
    return `<m:mc><m:mcPr><m:count m:val="1"/>${val('mcJc', align)}</m:mcPr></m:mc>`;
  }).join('');
  const body = rows
    .map(({ cells }) =>
      el('mr', Array.from({ length: columns }, (_, i) => el('e', cells[i] ? row(kids(cells[i]), style) : '')).join('')),
    )
    .join('');
  return el('m', `<m:mPr><m:mcs>${columnProps}</m:mcs></m:mPr>` + body);
}

function enclose(node: MmlNode, style: Style): string {
  const strikes: Record<string, string> = {
    updiagonalstrike: 'strikeBLTR',
    downdiagonalstrike: 'strikeTLBR',
    horizontalstrike: 'strikeH',
    verticalstrike: 'strikeV',
  };
  const notations = attr(node, 'notation').split(/\s+/).filter(Boolean);
  const unknown = notations.find((name) => name !== 'box' && !strikes[name]);
  if (unknown) throw new UnsupportedMathError(`the "${unknown}" enclosure`);
  const hidden = notations.includes('box')
    ? ''
    : ['hideTop', 'hideBot', 'hideLeft', 'hideRight'].map((side) => val(side, '1')).join('');
  const strike = Object.keys(strikes).filter((name) => notations.includes(name)).map((name) => val(strikes[name], '1'));
  // The schema fixes the order: hidden sides, then H, V, BLTR, TLBR strikes.
  const order = ['strikeH', 'strikeV', 'strikeBLTR', 'strikeTLBR'];
  strike.sort((a, b) => order.findIndex((n) => a.includes(n)) - order.findIndex((n) => b.includes(n)));
  const props = hidden + strike.join('');
  return el('borderBox', (props ? `<m:borderBoxPr>${props}</m:borderBoxPr>` : '') + el('e', row(kids(node), style)));
}
