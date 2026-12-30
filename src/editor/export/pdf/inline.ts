import { renderTex } from '../math/tex';
import { safeHref } from '../shared/links';
import { children, latexOf, marksOf, plainText, type Marks, type Node } from '../shared/nodes';
import { excerpt, type Warnings } from '../shared/warnings';
import { CODE_FONT, type Fonts } from './fonts';
import type { Overlays } from './overlays';
import { COLORS } from './theme';

export interface InlineContext {
  fonts: Fonts;
  overlays: Overlays;
  warnings: Warnings;
  /** The font text has unless a mark says otherwise. */
  family: string;
  /** Text size in pt. */
  size: number;
  color: string;
  bold: boolean;
  /** Width available to a formula, in pt. */
  maxWidth: number;
}

export function inlineText(nodes: readonly Node[], context: InlineContext): object[] {
  const { warnings } = context;
  return nodes.flatMap((node, i) => {
    switch (node.type) {
      case 'text': {
        const marks = marksOf(node);
        const link = safeHref(marks.href);
        if (marks.href !== undefined && !link && marksOf(nodes[i - 1] ?? {}).href !== marks.href) {
          warnUnsafeLink(nodes.slice(i), marks.href, warnings);
        }
        return styled((node.text ?? '').replace(/\t/g, '    '), marks, link, context);
      }
      case 'hardBreak':
        return [{ text: '\n' }];
      case 'inlineMath':
        return [formula(node, { ...context, size: marksOf(node).size ?? context.size })];
      default:
        warnings.add(`Unsupported content "${node.type ?? 'unknown'}" was exported as plain text.`);
        return children(node).length
          ? inlineText(children(node), context)
          : styled(node.text ?? '', marksOf(node), null, context);
    }
  });
}

function warnUnsafeLink(following: readonly Node[], href: unknown, warnings: Warnings) {
  const end = following.findIndex((node) => marksOf(node).href !== href);
  const text = excerpt(following.slice(0, end === -1 ? undefined : end).map(plainText).join(''));
  warnings.add(`The link on "${text}" was removed: only http, https, mailto and tel links are exported.`);
}

function styled(text: string, marks: Marks, link: string | null, context: InlineContext): object[] {
  const { fonts, overlays, maxWidth } = context;
  const size = marks.size ?? context.size;
  const typeface = {
    family: marks.family ?? context.family,
    bold: marks.bold || context.bold,
    italics: marks.italic,
  };
  const color = link ? COLORS.link : context.color;
  const decoration = [
    ...(marks.underline || link ? ['underline'] : []),
    ...(marks.strike ? ['lineThrough'] : []),
  ];
  const script = scriptOf(marks);
  const style = {
    bold: typeface.bold,
    italics: typeface.italics,
    color,
    ...(decoration.length && { decoration }),
    ...(link && { link }),
    ...(marks.code && { background: COLORS.codeFill }),
    ...(marks.superscript && { sup: true }),
    ...(marks.subscript && { sub: true }),
  };
  return fonts.split(text, marks.code ? 'code' : typeface).map((piece) =>
    'symbol' in piece
      ? overlays.spacer(piece.symbol, size * script.scale, maxWidth, color, size * script.raise)
      : { ...style, text: piece.text, font: piece.font, fontSize: piece.font === CODE_FONT ? size * 0.95 : size },
  );
}

/** Matches how pdfmake shrinks and shifts `sup` and `sub` text, for symbols drawn as vectors. */
function scriptOf(marks: Marks): { scale: number; raise: number } {
  const scale = 0.58;
  if (marks.superscript) return { scale, raise: scale * 0.75 };
  if (marks.subscript) return { scale, raise: scale * -0.35 };
  return { scale: 1, raise: 0 };
}

function formula(node: Node, context: InlineContext): object {
  const { fonts, overlays, warnings, size, color, maxWidth } = context;
  const latex = latexOf(node);
  try {
    const drawing = renderTex(latex, false);
    fonts.checkFormula(drawing.svg);
    return overlays.spacer(drawing, size * 1.05, maxWidth, color);
  } catch {
    if (latex.trim()) warnings.add(invalidFormula(latex));
    return { text: sourceText(latex, size * 0.95, context) };
  }
}

export function invalidFormula(latex: string): string {
  return `Formula "${excerpt(latex)}" is not valid LaTeX and was exported as source text.`;
}

type SourceContext = Pick<InlineContext, 'fonts' | 'overlays' | 'color' | 'maxWidth'>;

/** Monospace text without marks, for code blocks and LaTeX source. */
export function sourceText(text: string, size: number, context: SourceContext): object[] {
  const { fonts, overlays, color, maxWidth } = context;
  return fonts.split(text, 'code').map((piece) =>
    'symbol' in piece
      ? overlays.spacer(piece.symbol, size, maxWidth, color)
      : { text: piece.text, font: piece.font, fontSize: size, color },
  );
}
