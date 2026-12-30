/**
 * Rebuilds nesting. Word files are a flat run of paragraphs; which list item or
 * quote a paragraph belongs to follows from its numbering level and position.
 */
import type { JSONContent } from '@tiptap/core';
import { MAX_INDENT } from '../../extensions/blocks';
import type { ItemLabels } from './lists';
import type { ListLabel } from './numbering';

/** Positions closer than this, in twips, count as aligned. */
const ALIGNED = 110;
/** Labels further apart than this belong to different depths. */
const NESTED = 150;

export interface ListPosition {
  label: Extract<ListLabel, { kind: 'bullet' | 'number' }>;
  level: number;
  /** Numbering definition; levels only compare within one. */
  source: string;
  labelLeft: number;
  textLeft: number;
}

export interface QuotePosition {
  /** Left edge of the text around the quote. */
  base: number;
  /** Left edge of unindented text in the quote. */
  origin: number;
  /** The position is only a lower bound. */
  isApproximate: boolean;
}

export interface Placement {
  /** Left edge of the block, in twips. */
  left: number;
  list?: ListPosition;
  quote?: QuotePosition;
  /** Styled as the text of a list item. */
  isListText?: boolean;
}

interface OpenList extends Omit<ListPosition, 'label'> {
  type: 'orderedList' | 'bulletList';
  /** Where the list itself sits. */
  container: JSONContent[];
  list: JSONContent[];
  item: JSONContent[];
}

interface Target {
  content: JSONContent[];
  origin: number;
}

export class Flow {
  readonly blocks: JSONContent[] = [];
  private lists: OpenList[] = [];
  private quote: { base: number; flow: Flow } | null = null;
  private pageBreaks = 0;
  private last: JSONContent | null = null;

  constructor(
    private readonly labels: ItemLabels,
    /** Twips per indentation level. */
    private readonly indentUnit: number,
    private readonly origin = 0,
  ) {}

  get isEmpty(): boolean {
    return this.blocks.length === 0;
  }

  /** The block added last, or null when a page break is waiting after it. */
  get lastBlock(): JSONContent | null {
    return this.pageBreaks ? null : this.last;
  }

  /** Held back until the next block shows whether it falls inside a list. */
  addPageBreak(): void {
    this.pageBreaks++;
  }

  /** For breaks implied by a property, which do not add up like typed ones. */
  startNewPage(): void {
    if (!this.isEmpty && this.pageBreaks === 0) this.pageBreaks = 1;
  }

  finish(): JSONContent[] {
    this.flushPageBreaks(this.blocks);
    return this.blocks;
  }

  add(blocks: JSONContent[], at: Placement): void {
    this.last = blocks.at(-1) ?? null;
    if (at.quote) {
      this.addToQuote(blocks, at, at.quote);
      return;
    }
    this.quote = null;
    if (at.list) {
      this.addItem(blocks, at.list);
      return;
    }
    const target = this.containerAt(at.left, at.isListText);
    this.flushPageBreaks(target.content);
    for (const block of blocks) {
      if (block.type === 'paragraph' || block.type === 'heading') this.indent(block, at.left - target.origin);
      target.content.push(block);
    }
  }

  private indent(block: JSONContent, distance: number): void {
    const indent = Math.min(MAX_INDENT, Math.max(0, Math.round(distance / this.indentUnit)));
    if (indent && block.attrs?.indent === undefined) block.attrs = { ...block.attrs, indent };
  }

  private flushPageBreaks(target: JSONContent[]): void {
    for (; this.pageBreaks > 0; this.pageBreaks--) target.push({ type: 'pageBreak' });
  }

  private addToQuote(blocks: JSONContent[], at: Placement, quote: QuotePosition): void {
    const isSame = this.quote && (quote.isApproximate || Math.abs(this.quote.base - quote.base) <= ALIGNED);
    if (!this.quote || !isSame) {
      const target = this.containerAt(quote.base);
      this.flushPageBreaks(target.content);
      const flow = new Flow(this.labels, this.indentUnit, quote.origin);
      target.content.push({ type: 'blockquote', content: flow.blocks });
      this.quote = { base: quote.base, flow };
    }
    const { flow } = this.quote;
    for (; this.pageBreaks > 0; this.pageBreaks--) flow.addPageBreak();
    flow.add(blocks, { ...at, quote: undefined });
  }

  /**
   * The list item whose text lines up with `left`, or the top level. Lists that
   * the position has moved out of are closed.
   */
  private containerAt(left: number, isListText = false): Target {
    for (let i = this.lists.length - 1; i >= 0; i--) {
      const { textLeft, item } = this.lists[i];
      // Without a hanging indent, ordinary text lines up with item text too.
      if (textLeft - this.origin <= ALIGNED) continue;
      if (Math.abs(left - textLeft) <= ALIGNED || (isListText && left > textLeft)) {
        this.lists.length = i + 1;
        return { content: item, origin: textLeft };
      }
    }
    this.lists = [];
    return { content: this.blocks, origin: this.origin };
  }

  private addItem(blocks: JSONContent[], at: ListPosition): void {
    // A page break before an outermost item separates two parts of the list.
    if (this.pageBreaks && this.lists.length && comparePosition(at, this.lists[0]) <= 0) this.lists = [];
    this.flushPageBreaks(this.lists.at(-1)?.item ?? this.blocks);

    while (this.lists.length && comparePosition(at, this.lists[this.lists.length - 1]) < 0) this.lists.pop();
    const type = at.label.kind === 'number' ? 'orderedList' : 'bulletList';
    let open = this.lists.at(-1);
    if (!open || comparePosition(at, open) > 0 || open.type !== type) {
      const isDeeper = open && comparePosition(at, open) > 0;
      const container = !open ? this.blocks : isDeeper ? open.item : open.container;
      if (open && !isDeeper) this.lists.pop();
      open = { ...at, type, container, list: [], item: [] };
      container.push({ type, content: open.list });
      this.lists.push(open);
    }

    // List items must start with a paragraph.
    const item = blocks[0]?.type === 'paragraph' ? blocks : [{ type: 'paragraph' }, ...blocks];
    const node: JSONContent = { type: 'listItem', content: item };
    if (at.label.kind === 'number') this.labels.set(node, at.label);
    open.list.push(node);
    Object.assign(open, { item, level: at.level, source: at.source, labelLeft: at.labelLeft, textLeft: at.textLeft });
  }
}

/** Negative when `a` is further out than `b`, zero at the same depth. */
function comparePosition(a: ListPosition, b: OpenList): number {
  if (a.source === b.source) return a.level - b.level;
  const distance = a.labelLeft - b.labelLeft;
  return Math.abs(distance) > NESTED ? distance : a.level - b.level;
}
