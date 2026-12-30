/**
 * LaTeX parsing and SVG rendering with MathJax. Runs without a DOM, so the
 * same code serves the browser and the tests.
 */
import './mathjax-version';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';
import type { MmlNode } from 'mathjax-full/js/core/MmlTree/MmlNode.js';
import type { LiteElement } from 'mathjax-full/js/adaptors/lite/Element.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/amscd/AmsCdConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import 'mathjax-full/js/input/tex/braket/BraketConfiguration.js';
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js';
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js';
import 'mathjax-full/js/input/tex/enclose/EncloseConfiguration.js';
import 'mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js';
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js';
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js';
import 'mathjax-full/js/input/tex/textcomp/TextcompConfiguration.js';
import 'mathjax-full/js/input/tex/unicode/UnicodeConfiguration.js';
import 'mathjax-full/js/input/tex/upgreek/UpgreekConfiguration.js';

const PACKAGES = [
  'base', 'ams', 'amscd', 'boldsymbol', 'braket', 'cancel', 'color', 'enclose',
  'gensymb', 'mathtools', 'newcommand', 'textcomp', 'unicode', 'upgreek',
];

/** Formulas that define macros get their own parser so nothing leaks between formulas. */
const DEFINES_MACRO = /\\(?:[gex]?def|let|(?:re|provide)?newcommand|(?:re)?newenvironment|DeclareMathOperator|DeclarePairedDelimiter|definecolor)/;

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

function createParser() {
  const tex = new TeX({
    packages: PACKAGES,
    formatError: (_jax: unknown, error: Error) => {
      throw error;
    },
  });
  return { tex, document: mathjax.document('', { InputJax: tex, OutputJax: new SVG({ fontCache: 'none' }) }) };
}

let shared: ReturnType<typeof createParser> | undefined;

function documentFor(latex: string) {
  if (DEFINES_MACRO.test(latex)) return createParser().document;
  shared ??= createParser();
  // Forgets equation tags, which may legitimately repeat between formulas.
  shared.tex.reset();
  return shared.document;
}

/** Parses LaTeX to a MathML tree. Throws when the LaTeX is invalid. */
export function parseTex(latex: string, display: boolean): MmlNode {
  return documentFor(latex).convert(latex, { display, end: STATE.COMPILED }) as MmlNode;
}

/** A vector rendering. Dimensions are in em, measured from the baseline. */
export interface MathSvg {
  svg: string;
  width: number;
  ascent: number;
  descent: number;
}

/** Renders LaTeX to standalone SVG. Throws when the LaTeX is invalid. */
export function renderTex(latex: string, display: boolean): MathSvg {
  const source = inlineTags(latex);
  const container = documentFor(source).convert(source, { display, em: 16, ex: 8 }) as LiteElement;
  const element = adaptor.tags(container, 'svg')[0];
  const box = (adaptor.getAttribute(element, 'viewBox') ?? '').split(/\s+/).map(Number) as number[];
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[2] <= 0 || box[3] <= 0) {
    throw new Error('The formula is empty.');
  }
  const [, minY, width, height] = box;
  return {
    svg: inlineStyles(adaptor.outerHTML(element)),
    width: width / 1000,
    ascent: -minY / 1000,
    descent: (minY + height) / 1000,
  };
}

/** MathJax sizes tagged equations to the page; a tag set as text keeps the drawing self-contained. */
function inlineTags(latex: string): string {
  return latex.replace(/\\tag(\*?)\s*\{([^{}]*)\}/g, (_, star: string, tag: string) =>
    star ? `\\qquad\\text{${tag}}` : `\\qquad\\text{(${tag})}`,
  );
}

/** Applies the few rules MathJax normally ships as a stylesheet, and fixes the colour. */
function inlineStyles(svg: string): string {
  return svg
    .replaceAll('currentColor', '#000000')
    .replace(/<(line|rect) data-(line|frame)="/g, '<$1 stroke-width="70" fill="none" data-$2="')
    .replace(/class="mjx-dashed"/g, 'stroke-dasharray="140"')
    .replace(/class="mjx-dotted"/g, 'stroke-linecap="round" stroke-dasharray="0,140"');
}
