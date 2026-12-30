/** Paragraphs and tables of one story (the body, a cell, a note) to editor blocks. */
import type { JSONContent } from '@tiptap/core';
import { contentOf, isParagraphEndDeleted } from './content';
import type { ImportContext } from './context';
import { Flow, type Placement } from './flow';
import { InlineReader, type Piece } from './inline';
import type { ListLabel } from './numbering';
import type { Relationships } from './package';
import { onlyBottom, paragraphProps, type ParagraphProps } from './paragraph';
import type { Section } from './sections';
import { tableNode, tableLeft } from './tables';
import { attr, child, flag, toInt } from './xml';

const OWN_INDENT = 480;
const WORD_INDENT = 720;
/** Our export insets the shaded box of a code block this far. */
const CODE_INSET = 120;
const MAX_HEADING = 4;

export interface StoryOptions {
  /** Text width in twips. */
  width: number;
  inTable?: boolean;
  /** Page layout by section, for the main text only. */
  sections?: readonly Section[];
}

export class StoryConverter {
  private readonly inline: InlineReader;

  constructor(
    private readonly context: ImportContext,
    relationships: Relationships,
  ) {
    this.inline = new InlineReader(context, relationships);
  }

  convert(container: Element, options: StoryOptions): JSONContent[] {
    const { warnings } = this.context;
    const state = new Story(this.context, options);
    let joined: Element[] = [];
    let afterTable = false;

    const blocks = contentOf(container, warnings);
    blocks.forEach((block, i) => {
      if (block.localName === 'p') {
        const content = [...joined, ...contentOf(block, warnings)];
        if (isParagraphEndDeleted(block) && blocks[i + 1]?.localName === 'p') {
          warnings.add('trackedChanges');
          joined = content;
          return;
        }
        joined = [];
        const isSpacer = afterTable && !hasContent(content) && (i === blocks.length - 1 || isLastText(blocks, i) || isThin(block));
        if (!isSpacer) this.paragraph(block, content, blocks[i + 1], state);
        afterTable = false;
      } else if (block.localName === 'tbl') {
        state.captionTarget = null;
        const cell = (element: Element, width: number) => this.convert(element, { width, inTable: true });
        const table = tableNode(block, this.context, state.width, cell);
        if (table) state.flow.add([table], { left: tableLeft(block) });
        afterTable = true;
      } else if (block.localName === 'altChunk') {
        warnings.add('externalContent');
      } else if (block.localName === 'oMathPara' || block.localName === 'oMath') {
        const pieces = this.inline.read([block], { style: this.context.styles.paragraph(null), width: state.width });
        state.flow.add(this.blocksFrom(pieces, (content) => ({ type: 'paragraph', content })), { left: 0 });
      }
    });

    const out = state.flow.finish();
    return out.length ? out : [{ type: 'paragraph' }];
  }

  private paragraph(element: Element, content: readonly Element[], next: Element | undefined, state: Story): void {
    const props = paragraphProps(element, this.context);
    const { style } = props;
    const label = props.numbering && this.context.numbering.advance(props.numbering.numId, props.numbering.level);
    const pieces = trimBlockEdges(this.inline.read(content, { style, width: state.width - Math.max(0, props.textLeft) }));

    if (props.startsPage && !state.inTable) state.flow.startNewPage();
    if (!pieces.length && content.some((node) => node.localName === 'r') && isEndHidden(element)) {
      // A hidden paragraph still takes a number in Word, but shows nothing.
    } else if (state.captionTarget && style.role === 'caption' && isPictureCaption(pieces, next)) {
      state.captionTarget.content = pieces.flatMap((piece) => (piece.kind === 'inline' ? [piece.node] : []));
      state.captionTarget = null;
    } else {
      this.placeParagraph(element, props, label, pieces, next, state);
    }
    state.endSection(element);
  }

  private placeParagraph(
    element: Element, props: ParagraphProps, label: ListLabel | null, pieces: Piece[], next: Element | undefined, state: Story,
  ): void {
    const { flow } = state;
    state.captionTarget = null;
    const isBreak = (piece: Piece | undefined) => piece?.kind === 'block' && piece.node.type === 'pageBreak';
    if (state.inTable) pieces = pieces.filter((piece) => !isBreak(piece));
    while (isBreak(pieces[0])) {
      flow.addPageBreak();
      pieces.shift();
      if (!pieces.length && !label) return;
    }
    let trailingBreaks = 0;
    for (; isBreak(pieces.at(-1)); trailingBreaks++) pieces.pop();

    if (!pieces.length && !label && (props.borders.size === 1 && (props.borders.has('bottom') || props.borders.has('top')))) {
      flow.add([{ type: 'horizontalRule' }], { left: props.firstLeft });
    } else if (pieces.length || label || !state.isSectionEnd(element)) {
      this.placeText(props, label, pieces, state);
      if (props.hasOwnRule && !sharesRule(next, this.context)) flow.add([{ type: 'horizontalRule' }], { left: props.firstLeft });
    }
    for (; trailingBreaks > 0; trailingBreaks--) flow.addPageBreak();
  }

  private placeText(props: ParagraphProps, label: ListLabel | null, pieces: Piece[], state: Story): void {
    const { warnings, isOwnExport } = this.context;
    const { role } = props.style;
    const isHeading = role === 'heading' || role === 'title';
    const isList = !isHeading && (label?.kind === 'bullet' || label?.kind === 'number');

    // The editor has no numbered headings, and no labels without a number.
    const text = label && !isList && label.kind !== 'bullet' ? label.text : '';
    if (text) {
      warnings.add(isHeading ? 'headingNumbers' : 'labelText');
      pieces = [{ kind: 'inline', node: { type: 'text', text: `${text.trim()} ` } }, ...pieces];
    }
    if (isOwnExport && props.align === 'center' && pieces.length === 1) pieces = pieces.map(displayFormula);

    const blocks = this.blocksFrom(pieces, (content) => textBlock(props, content));
    if (isHeading && props.style.level > MAX_HEADING) warnings.add('headingLevels');
    if (role === 'code' && !isList && state.appendCode(blocks, props, isOwnExport)) return;

    const at: Placement = { left: props.firstLeft, isListText: role === 'listText', quote: props.quote ?? undefined };
    if (isHeading && label) at.left = 0;
    if (role === 'code' && isOwnExport) at.left -= CODE_INSET;
    if (isList && props.numbering && (label.kind === 'bullet' || label.kind === 'number')) {
      if (label.kind === 'number' && label.issue) warnings.add(label.issue);
      at.list = {
        label,
        level: props.numbering.level,
        source: this.context.numbering.source(props.numbering.numId),
        labelLeft: props.firstLeft,
        textLeft: props.textLeft,
      };
    }
    state.flow.add(blocks, at);
    state.noteCode(role === 'code' && !isList ? blocks : null, props);
    state.captionTarget = blocks.length === 1 && blocks[0].type === 'figure' ? blocks[0] : null;
  }

  /** Splits a paragraph around the blocks inside it. */
  private blocksFrom(pieces: readonly Piece[], wrap: (content: JSONContent[]) => JSONContent): JSONContent[] {
    const { warnings } = this.context;
    const out: JSONContent[] = [];
    let line: JSONContent[] = [];
    const boxes: JSONContent[] = [];
    let hasText = false;
    const flush = () => {
      const isSplit = pieces.some((piece) => piece.kind !== 'inline');
      if (isSplit) line = trimBreaks(line);
      if (!isSplit || line.some((node) => node.type !== 'text' || node.text?.trim())) {
        out.push(wrap(line));
        hasText = true;
      }
      line = [];
    };
    for (const piece of pieces) {
      if (piece.kind === 'inline') {
        line.push(piece.node);
        continue;
      }
      flush();
      if (piece.kind === 'block') out.push(piece.node);
      else boxes.push(...this.textBox(piece.content));
    }
    flush();
    if (hasText && out.some((block) => block.type === 'figure')) warnings.add('inlineImages');
    out.push(...boxes);
    return out.length ? out : [wrap([])];
  }

  private textBox(content: Element): JSONContent[] {
    const blocks = this.convert(content, { width: WORD_INDENT * 6 });
    // Its own position says nothing about the paragraph it hangs from.
    return blocks
      .filter((block) => block.type !== 'paragraph' || block.content?.length)
      .map((block) => (isTextBlock(block) ? { ...block, attrs: { indent: 0, ...block.attrs } } : block));
  }
}

/** What carries over from one paragraph of a story to the next. */
class Story {
  readonly flow: Flow;
  readonly inTable: boolean;
  /** A picture that the next paragraph may be the caption of. */
  captionTarget: JSONContent | null = null;
  private code: { block: JSONContent; left: number } | null = null;
  private section = 0;

  constructor(
    context: ImportContext,
    private readonly options: StoryOptions,
  ) {
    this.flow = new Flow(context.labels, context.isOwnExport ? OWN_INDENT : WORD_INDENT);
    this.inTable = options.inTable ?? false;
  }

  get width(): number {
    return this.options.sections?.[this.section]?.width ?? this.options.width;
  }

  isSectionEnd(paragraph: Element): boolean {
    return !!this.options.sections && !!child(child(paragraph, 'pPr'), 'sectPr');
  }

  endSection(paragraph: Element): void {
    if (!this.isSectionEnd(paragraph)) return;
    this.section++;
    if (this.options.sections?.[this.section]?.startsPage) this.flow.startNewPage();
  }

  /** Word keeps each line of code in its own paragraph; the editor keeps them together. */
  appendCode(blocks: readonly JSONContent[], props: ParagraphProps, isOwnExport: boolean): boolean {
    const previous = this.code;
    const isNext = previous && previous.left === props.firstLeft && this.flow.lastBlock === previous.block;
    if (isOwnExport || !isNext || blocks.length !== 1 || blocks[0].type !== 'codeBlock') return false;
    const text = `${plainText(previous.block)}\n${plainText(blocks[0])}`;
    previous.block.content = [{ type: 'text', text }];
    return true;
  }

  noteCode(blocks: readonly JSONContent[] | null, props: ParagraphProps): void {
    const block = blocks?.length === 1 && blocks[0].type === 'codeBlock' ? blocks[0] : null;
    this.code = block && { block, left: props.firstLeft };
  }

}

function textBlock(props: ParagraphProps, content: JSONContent[]): JSONContent {
  const { style, align } = props;
  const attrs = align ? { textAlign: align } : {};
  if ((style.role === 'heading' || style.role === 'title') && content.length) {
    return { type: 'heading', attrs: { ...attrs, level: Math.min(MAX_HEADING, style.level) }, content };
  }
  if (style.role === 'code' && !props.numbering) {
    const text = content.map(plainText).join('');
    return { type: 'codeBlock', ...(text && { content: [{ type: 'text', text }] }) };
  }
  return { type: 'paragraph', attrs, ...(content.length && { content }) };
}

function isTextBlock({ type }: JSONContent): boolean {
  return type === 'paragraph' || type === 'heading';
}

function plainText(node: JSONContent): string {
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'inlineMath') return String(node.attrs?.latex ?? '');
  return node.text ?? (node.content ?? []).map(plainText).join('');
}

function trimBreaks(line: readonly JSONContent[]): JSONContent[] {
  const isEdge = (node: JSONContent) => node.type === 'hardBreak' || (node.type === 'text' && !node.text?.trim());
  const first = line.findIndex((node) => !isEdge(node));
  return first === -1 ? [] : line.slice(first, line.findLastIndex((node) => !isEdge(node)) + 1);
}

/** Drops white space that only surrounds blocks, so they can be recognised as standing alone. */
function trimBlockEdges(pieces: Piece[]): Piece[] {
  const isBlank = (piece: Piece) => piece.kind === 'inline' && piece.node.type === 'text' && !piece.node.text?.trim();
  const isStandalone = pieces.some((piece) => piece.kind !== 'inline') && pieces.every((piece) => piece.kind !== 'inline' || isBlank(piece));
  return isStandalone ? pieces.filter((piece) => piece.kind !== 'inline') : pieces;
}

/** A caption for a table that follows is not the picture's. */
function isPictureCaption(pieces: readonly Piece[], next: Element | undefined): boolean {
  const text = pieces.map((piece) => (piece.kind === 'inline' ? plainText(piece.node) : '')).join('');
  return !!text.trim() && pieces.every((piece) => piece.kind === 'inline') && !(next?.localName === 'tbl' && !/^\s*fig/i.test(text));
}

function displayFormula(piece: Piece): Piece {
  return piece.kind === 'inline' && piece.node.type === 'inlineMath' && piece.isPicture
    ? { kind: 'block', node: { type: 'blockMath', attrs: piece.node.attrs } }
    : piece;
}

/** Word draws one line below a group of paragraphs with the same border. */
function sharesRule(next: Element | undefined, context: ImportContext): boolean {
  return next?.localName === 'p' && onlyBottom(paragraphProps(next, context).borders);
}

function hasContent(nodes: readonly Element[]): boolean {
  return nodes.some((node) => !/^(pPr|bookmark(Start|End)|proofErr)$/.test(node.localName));
}

function isEndHidden(paragraph: Element): boolean {
  return flag(child(child(paragraph, 'pPr'), 'rPr'), 'vanish') === true;
}

function isLastText(blocks: readonly Element[], index: number): boolean {
  return blocks.slice(index + 1).every((block) => block.localName !== 'p' && block.localName !== 'tbl');
}

/** The sliver of space our export puts under a table. */
function isThin(paragraph: Element): boolean {
  const spacing = child(child(paragraph, 'pPr'), 'spacing');
  return attr(spacing, 'lineRule') === 'exact' && (toInt(attr(spacing, 'line')) ?? 999) <= 200;
}
