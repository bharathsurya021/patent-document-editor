import { ExternalHyperlink, ShadingType, Tab, TextRun, type IRunOptions, type ParagraphChild } from 'docx';
import { safeHref } from '../shared/links';
import { children, marksOf, plainText, type Marks, type Node } from '../shared/nodes';
import { cleanText } from '../shared/xml';
import { excerpt, type Warnings } from '../shared/warnings';
import type { Formulas } from './math';
import { CODE_FONT, COLORS, halfPoints } from './styles';

export interface InlineContext {
  formulas: Formulas;
  warnings: Warnings;
  /** Header cells are bold throughout. */
  bold: boolean;
  /** Size of text without one of its own, in pt. */
  size: number;
  /** Width available to a formula, in px. */
  maxWidth: number;
}

export function inlineRuns(nodes: readonly Node[], context: InlineContext): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  for (let i = 0; i < nodes.length; ) {
    const raw = marksOf(nodes[i]).href;
    let end = i + 1;
    while (end < nodes.length && marksOf(nodes[end]).href === raw) end++;
    const group = nodes.slice(i, end);
    const link = raw === undefined ? null : safeHref(raw);
    if (raw !== undefined && !link) warnUnsafeLink(group, context.warnings);
    const runs = group.flatMap((node) => inlineNode(node, context, link !== null));
    if (link) out.push(new ExternalHyperlink({ link, children: runs }));
    else out.push(...runs);
    i = end;
  }
  return out;
}

export function warnUnsafeLink(group: readonly Node[], warnings: Warnings) {
  const text = excerpt(group.map(plainText).join(''));
  warnings.add(`The link on "${text}" was removed: only http, https, mailto and tel links are exported.`);
}

function inlineNode(node: Node, context: InlineContext, isLink: boolean): ParagraphChild[] {
  switch (node.type) {
    case 'text':
      return [textRun(node.text ?? '', marksOf(node), context.bold, isLink)];
    case 'hardBreak':
      return [new TextRun({ break: 1 })];
    case 'inlineMath':
      return [context.formulas.render(node, false, context.maxWidth, context.size, marksOf(node).size)];
    default:
      context.warnings.add(`Unsupported content "${node.type ?? 'unknown'}" was exported as plain text.`);
      return children(node).length
        ? inlineRuns(children(node), context)
        : [textRun(node.text ?? '', marksOf(node), context.bold, isLink)];
  }
}

function textRun(text: string, marks: Marks, bold: boolean, isLink: boolean): TextRun {
  const options: IRunOptions = {
    children: textPieces(text),
    style: isLink ? 'Hyperlink' : undefined,
    bold: marks.bold || bold || undefined,
    italics: marks.italic || undefined,
    strike: marks.strike || undefined,
    superScript: marks.superscript || undefined,
    subScript: marks.subscript || undefined,
    underline: marks.underline ? {} : undefined,
    font: marks.family ?? undefined,
    size: marks.size ? halfPoints(marks.size) : undefined,
    ...(marks.code && {
      font: CODE_FONT,
      size: 20,
      noProof: true,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.codeFill },
    }),
  };
  return new TextRun(options);
}

/** Word expects tabs as elements rather than characters. */
function textPieces(text: string): (string | Tab)[] {
  return cleanText(text)
    .split(/(\t)/)
    .filter(Boolean)
    .map((piece) => (piece === '\t' ? new Tab() : piece));
}

/** Code keeps every space, tab and line break. */
export function codeRuns(text: string): TextRun[] {
  return text
    .split(/\r\n?|\n/)
    .map((line, i) => new TextRun({ children: textPieces(line), break: i ? 1 : undefined }));
}
