/** Office Math (OMML) to LaTeX. */
import katex from 'katex';
import { ACCENTS, FUNCTIONS, LIMIT_FUNCTIONS, LITERALS, SYMBOL_COMMANDS } from './math-symbols';
import { attr, child, children, childVal, flag } from './xml';

class UnsupportedMath extends Error {}

interface Context {
  display: boolean;
  /** Inside an equation array "&" marks an alignment point. */
  inArray: boolean;
}

export interface ConvertedMath {
  latex: string | null;
  /** Readable text, for when there is no LaTeX. */
  text: string;
}

export function convertMath(element: Element, display: boolean): ConvertedMath {
  const text = mathText(element);
  try {
    let latex = row(element, { display, inArray: false }).trim();
    if (latex.includes('\\\\') && hasLineBreak(element)) latex = `\\begin{gathered}${latex}\\end{gathered}`;
    // The parser is the only reliable judge of what the editor can show.
    if (latex) katex.renderToString(latex, { throwOnError: true, strict: 'ignore', trust: false, displayMode: display });
    return { latex: latex || null, text };
  } catch {
    return { latex: null, text };
  }
}

function mathText(element: Element): string {
  return children(element)
    .filter((node) => !isDeleted(node))
    .map((node) => (node.localName === 't' ? (node.textContent ?? '') : mathText(node)))
    .join('')
    .replace(/[\u200B\u2061-\u2064]/g, '');
}

const isDeleted = (node: Element) => node.localName === 'del' || node.localName === 'moveFrom';

function hasLineBreak(element: Element): boolean {
  return children(element).some((node) => node.localName === 'r' && children(node).some((part) => part.localName === 'br'));
}

function row(element: Element | undefined, context: Context): string {
  return children(element).map((node) => convert(node, context)).join('');
}

function arg(element: Element, name: string, context: Context): string {
  return row(child(element, name), context).trim();
}

function convert(node: Element, context: Context): string {
  const e = () => arg(node, 'e', context);
  const props = child(node, `${node.localName}Pr`);
  switch (node.localName) {
    case 'r':
      return run(node, context);
    case 'f':
      return fraction(node, props, context);
    case 'sSub':
      return `${base(e())}_{${arg(node, 'sub', context)}}`;
    case 'sSup':
      return `${base(e())}^{${arg(node, 'sup', context)}}`;
    case 'sSubSup':
      return `${base(e())}_{${arg(node, 'sub', context)}}^{${arg(node, 'sup', context)}}`;
    case 'sPre':
      return `{}_{${arg(node, 'sub', context)}}^{${arg(node, 'sup', context)}}${base(e())}`;
    case 'rad': {
      const degree = flag(props, 'degHide') ? '' : arg(node, 'deg', context);
      return degree ? `\\sqrt[${degree.includes(']') ? `{${degree}}` : degree}]{${e()}}` : `\\sqrt{${e()}}`;
    }
    case 'nary':
      return nary(node, props, context);
    case 'd':
      return delimited(node, props, context);
    case 'm':
      return matrix(node, props, context, 'matrix');
    case 'eqArr':
      return array(node, 'aligned', context);
    case 'func':
      return `${functionName(child(node, 'fName'), context)}${e()}`;
    case 'acc': {
      const inner = e();
      const accent = ACCENTS[childVal(props, 'chr') ?? '\u0302'];
      if (!accent) throw new UnsupportedMath('accent');
      return `\\${accent[isSingle(inner) ? 0 : 1]}{${inner}}`;
    }
    case 'bar':
      return `\\${childVal(props, 'pos') === 'top' ? 'overline' : 'underline'}{${e()}}`;
    case 'groupChr':
      return groupCharacter(node, props, context);
    case 'limLow':
    case 'limUpp':
      return limit(node, context);
    case 'borderBox':
      return borderBox(e(), props);
    case 'phant':
      return flag(props, 'show') === false ? `\\phantom{${e()}}` : `{${e()}}`;
    case 'box':
      return `{${e()}}`;
    case 'oMath':
    case 'ins':
    case 'moveTo':
    case 'smartTag':
      return row(node, context);
    case 'del':
    case 'moveFrom':
      return '';
    default:
      if (/Pr$|^bookmark|^comment|^proofErr$|^permStart$|^permEnd$/.test(node.localName)) return '';
      throw new UnsupportedMath(node.localName);
  }
}

/** A script's base must be one group, unless it already is. */
function base(latex: string): string {
  if (!latex) return '{}';
  return isSingle(latex) || /^\\(?:mathrm|mathbb|mathbf|mathcal|mathfrak|text|operatorname)\{[^{}]*\}$/.test(latex) ? latex : `{${latex}}`;
}

function isSingle(latex: string): boolean {
  return [...latex].length === 1 || /^\\[a-zA-Z]+$/.test(latex);
}

function run(node: Element, context: Context): string {
  const text = children(node)
    .map((part) => (part.localName === 't' ? (part.textContent ?? '') : part.localName === 'br' ? '\n' : ''))
    .join('')
    .replace(/[\u200B\u2061-\u2064]/g, '');
  const props = children(node).find((part) => part.localName === 'rPr' && /math/.test(part.namespaceURI ?? ''));
  if (flag(props, 'nor')) return normalText(node, text);

  const style = childVal(props, 'sty');
  const word = text.trim();
  if (style === 'p' && FUNCTIONS.has(word)) return `\\${word} `;
  const latex = symbols(text, context);
  const script = childVal(props, 'scr');
  const isBold = style === 'b' || style === 'bi';
  const family = script && { 'double-struck': 'mathbb', script: 'mathcal', fraktur: 'mathfrak', 'sans-serif': 'mathsf', monospace: 'mathtt' }[script];
  if (family && /[\p{L}\p{N}]/u.test(word)) return isBold ? `\\boldsymbol{\\${family}{${latex.trim()}}}` : `\\${family}{${latex.trim()}}`;
  if (isBold && word) return `\\${style === 'b' && /^[\w\s]+$/.test(word) ? 'mathbf' : 'boldsymbol'}{${latex.trim()}}`;
  if (style === 'p' && /[A-Za-z]/.test(word)) return upright(text, context);
  return latex;
}

/** Only Latin letters are slanted by default, so only they need marking. */
function upright(text: string, context: Context): string {
  return text
    .split(/([A-Za-z]+)/)
    .map((piece, i) => (i % 2 ? (FUNCTIONS.has(piece) ? `\\${piece} ` : `\\mathrm{${piece}}`) : symbols(piece, context)))
    .join('');
}

function normalText(node: Element, text: string): string {
  if (!text) return '';
  const wordProps = children(node).find((part) => part.localName === 'rPr' && !/math/.test(part.namespaceURI ?? ''));
  const escaped = text
    .replace(/[\\{}#$%&_^~]/g, (c) => (c === '\\' ? '\\textbackslash{}' : c === '^' ? '\\textasciicircum{}' : c === '~' ? '\\textasciitilde{}' : `\\${c}`))
    .replace(/\s/g, ' ');
  const italic = flag(wordProps, 'i') ? `\\textit{${escaped}}` : escaped;
  return flag(wordProps, 'b') ? `\\textbf{${italic}}` : `\\text{${italic}}`;
}

function symbols(text: string, context: Context): string {
  // Mathematical alphabets repeat the plain letters; the run's style already says how they look.
  const plain = text.replace(/[\u{1D400}-\u{1D7FF}]/gu, (character) => character.normalize('NFKC'));
  let out = '';
  for (const character of plain) {
    if (character === '\n') out += '\\\\ ';
    else if (character === '&' && context.inArray) out += '&';
    else if (character === ' ') out += /[\w)]$/.test(out) ? '\\ ' : ' ';
    else {
      const command = SYMBOL_COMMANDS.get(character);
      out += command ? `${command} ` : (LITERALS.get(character) ?? character);
    }
  }
  return out;
}

function fraction(node: Element, props: Element | undefined, context: Context): string {
  const [numerator, denominator] = [arg(node, 'num', context), arg(node, 'den', context)];
  switch (childVal(props, 'type')) {
    case 'noBar':
      return `\\genfrac{}{}{0pt}{}{${numerator}}{${denominator}}`;
    case 'lin':
    case 'skw':
      return `{${numerator}}/{${denominator}}`;
    default:
      return `\\frac{${numerator}}{${denominator}}`;
  }
}

function nary(node: Element, props: Element | undefined, context: Context): string {
  const symbol = childVal(props, 'chr') || '∫';
  const operator = SYMBOL_COMMANDS.get(symbol);
  if (!operator) throw new UnsupportedMath('operator');
  const sub = flag(props, 'subHide') ? '' : arg(node, 'sub', context);
  const sup = flag(props, 'supHide') ? '' : arg(node, 'sup', context);
  const isIntegral = /[∫-∰⨌]/.test(symbol);
  const location = childVal(props, 'limLoc');
  const isStacked = location === null ? !isIntegral : location === 'undOvr';
  // Inline, both Word and TeX keep the limits beside the sign.
  const placement = context.display && (sub || sup) && isStacked === isIntegral ? (isStacked ? '\\limits' : '\\nolimits') : '';
  const body = arg(node, 'e', context);
  const scripts = (sub && `_{${sub}}`) + (sup && `^{${sup}}`);
  return `${operator}${placement}${scripts} ${body}`;
}

const DELIMITERS: Readonly<Record<string, string>> = {
  '': '.', '{': '\\{', '}': '\\}', '‖': '\\|', '∥': '\\|', '∣': '|', '⟨': '\\langle ', '⟩': '\\rangle ', '〈': '\\langle ', '〉': '\\rangle ',
  '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '⟦': '⟦', '⟧': '⟧',
};
const PLAIN_DELIMITERS = '()[]|/<>';
const MATRICES: Readonly<Record<string, string>> = { '()': 'pmatrix', '[]': 'bmatrix', '{}': 'Bmatrix', '||': 'vmatrix', '‖‖': 'Vmatrix' };

function delimiter(character: string): string {
  const command = DELIMITERS[character] ?? (PLAIN_DELIMITERS.includes(character) ? character : undefined);
  if (command === undefined) throw new UnsupportedMath('delimiter');
  return command;
}

function delimited(node: Element, props: Element | undefined, context: Context): string {
  const open = childVal(props, 'begChr') ?? '(';
  const close = childVal(props, 'endChr') ?? ')';
  const parts = children(node).filter((part) => part.localName === 'e');
  const only = parts.length === 1 ? onlyChild(parts[0]) : undefined;

  if (only?.localName === 'm' || only?.localName === 'eqArr') {
    const isCases = open === '{' && !close;
    if (only.localName === 'eqArr' && isCases && !isMultiAligned(only)) return array(only, 'cases', context);
    if (only.localName === 'm') {
      const isLeft = columnAlignments(only).every((align) => align === 'l');
      if (isCases && isLeft && columnAlignments(only).length <= 2) return matrix(only, undefined, context, 'cases');
      const environment = MATRICES[open + close];
      if (environment && columnAlignments(only).every((align) => align === 'c')) return matrix(only, undefined, context, environment);
    }
  }
  if (only?.localName === 'f' && open + close === '()' && childVal(child(only, 'fPr'), 'type') === 'noBar') {
    return `\\binom{${arg(only, 'num', context)}}{${arg(only, 'den', context)}}`;
  }

  const separator = childVal(props, 'sepChr') ?? '|';
  const middle = '|‖∣/'.includes(separator) && separator ? `\\middle${delimiter(separator)} ` : symbols(separator, context);
  const body = parts.map((part) => row(part, context).trim()).join(middle);
  return `\\left${delimiter(open)}${body}\\right${delimiter(close)}`;
}

function onlyChild(element: Element): Element | undefined {
  const parts = children(element).filter((node) => !/Pr$/.test(node.localName) && !(node.localName === 'r' && !mathText(node).trim()));
  return parts.length === 1 ? parts[0] : undefined;
}

function isMultiAligned(array: Element): boolean {
  return children(array).some((line) => line.localName === 'e' && (mathText(line).match(/&/g)?.length ?? 0) > 1);
}

function columnAlignments(matrix: Element): string[] {
  const columns = children(child(child(matrix, 'mPr'), 'mcs')).flatMap((column) => {
    const props = child(column, 'mcPr');
    const align = { left: 'l', right: 'r' }[childVal(props, 'mcJc') ?? ''] ?? 'c';
    return Array<string>(Math.min(64, Math.max(1, Number(childVal(props, 'count')) || 1))).fill(align);
  });
  const width = Math.max(1, ...children(matrix).map((line) => children(line).filter((cell) => cell.localName === 'e').length));
  return Array.from({ length: width }, (_, i) => columns[i] ?? 'c');
}

function matrix(node: Element, _props: Element | undefined, context: Context, environment: string): string {
  const inner = { ...context, inArray: false };
  const rows = children(node)
    .filter((line) => line.localName === 'mr')
    .map((line) => children(line).filter((cell) => cell.localName === 'e').map((cell) => row(cell, inner).trim()).join(' & '));
  const aligns = columnAlignments(node);
  const isPlain = environment !== 'matrix' || aligns.every((align) => align === 'c');
  const [begin, end] = isPlain ? [environment, environment] : [`array}{${aligns.join('')}`, 'array'];
  return `\\begin{${begin}}${rows.join(' \\\\ ')}\\end{${end}}`;
}

function array(node: Element, environment: string, context: Context): string {
  const lines = children(node)
    .filter((line) => line.localName === 'e')
    .map((line) => row(line, { ...context, inArray: true }).trim());
  return `\\begin{${environment}}${lines.join(' \\\\ ')}\\end{${environment}}`;
}

function functionName(name: Element | undefined, context: Context): string {
  const parts = children(name).filter((node) => !/Pr$/.test(node.localName));
  return parts.map((part) => {
    const word = part.localName === 'r' ? mathText(part).trim() : '';
    if (FUNCTIONS.has(word)) return `\\${word} `;
    if (/^[A-Za-z]{2,}$/.test(word)) return `\\operatorname{${word}}`;
    // `sin^{-1}`: the name sits inside the script.
    const inner = child(part, 'e');
    if (/^sS(?:ub|up|ubSup)$/.test(part.localName) && inner) {
      const scripts = ['sub', 'sup'].map((script) => {
        const node = child(part, script);
        return node ? `${script === 'sub' ? '_' : '^'}{${row(node, context).trim()}}` : '';
      });
      return `${functionName(inner, context).trim()}${scripts.join('')}`;
    }
    return convert(part, context);
  }).join('');
}

function limit(node: Element, context: Context): string {
  const isLower = node.localName === 'limLow';
  const inner = child(node, 'e');
  const script = arg(node, 'lim', context);
  const only = inner && onlyChild(inner);
  if (isLower && only?.localName === 'r' && LIMIT_FUNCTIONS.has(mathText(only).trim())) {
    return `\\${mathText(only).trim()}_{${script}}`;
  }
  const body = row(inner, context).trim();
  if (isLower && /^\\underbrace\{/.test(body)) return `${body}_{${script}}`;
  if (!isLower && /^\\overbrace\{/.test(body)) return `${body}^{${script}}`;
  return `\\${isLower ? 'underset' : 'overset'}{${script}}{${body}}`;
}

const STRETCHED: Readonly<Record<string, string>> = {
  '→': 'xrightarrow', '←': 'xleftarrow', '⇒': 'xRightarrow', '⇐': 'xLeftarrow', '↔': 'xleftrightarrow', '⇔': 'xLeftrightarrow',
  '⇌': 'xrightleftharpoons', '↦': 'xmapsto', '↪': 'xhookrightarrow', '↩': 'xhookleftarrow',
};

function groupCharacter(node: Element, props: Element | undefined, context: Context): string {
  const symbol = childVal(props, 'chr') ?? '⏟';
  const isTop = childVal(props, 'pos') === 'top';
  const body = arg(node, 'e', context);
  if (symbol === '⏞' && isTop) return `\\overbrace{${body}}`;
  if (symbol === '⏟' && !isTop) return `\\underbrace{${body}}`;
  const arrow = STRETCHED[symbol];
  // The character is above the text, so the text belongs under the arrow.
  if (arrow) return isTop ? `\\${arrow}[${body}]{}` : `\\${arrow}{${body}}`;
  return `\\${isTop ? 'overset' : 'underset'}{${symbols(symbol, context).trim()}}{${body}}`;
}

function borderBox(body: string, props: Element | undefined): string {
  const rising = flag(props, 'strikeBLTR');
  const falling = flag(props, 'strikeTLBR');
  let out = body;
  if (rising || falling) out = `\\${rising && falling ? 'xcancel' : rising ? 'cancel' : 'bcancel'}{${out}}`;
  if (flag(props, 'strikeH')) out = `\\sout{${out}}`;
  const isHidden = ['hideTop', 'hideBot', 'hideLeft', 'hideRight'].every((side) => flag(props, side));
  return isHidden ? out : `\\boxed{${out}}`;
}

/** The formulas in a math paragraph, or the element itself when it is a single formula. */
export function formulasIn(element: Element): Element[] {
  return element.localName === 'oMathPara' ? children(element).filter((node) => node.localName === 'oMath') : [element];
}

export function isMath(element: Element): boolean {
  return element.localName === 'oMath' || element.localName === 'oMathPara';
}

/** LaTeX kept in the description of a formula our own export drew as a picture. */
export function pictureFormula(drawingProps: Element | undefined): string | null {
  const latex = attr(drawingProps, 'descr');
  return attr(drawingProps, 'name') === 'Formula' && latex ? latex : null;
}
