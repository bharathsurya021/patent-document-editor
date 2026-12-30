/** Runs, links, fields and pictures of a paragraph. */
import type { JSONContent } from '@tiptap/core';
import { formatNumber } from '../../numbering/numbering';
import { normalizeLink } from '../../urls';
import { contentOf } from './content';
import type { ImportContext } from './context';
import { FieldTracker, linkInstruction } from './fields';
import { fontMark } from './fonts';
import { convertMath, formulasIn, isMath, pictureFormula } from './math';
import type { Relationships } from './package';
import type { ParagraphStyle, Toggle } from './styles';
import { decodeSymbols, symbolCharacter } from './symbols';
import { attr, child, children, descendants, flag, relationshipId } from './xml';

/** Part of a paragraph. Blocks inside a paragraph split it. */
export type Piece =
  | { kind: 'inline'; node: JSONContent; /** A formula our own export drew as a picture. */ isPicture?: boolean }
  | { kind: 'block'; node: JSONContent }
  | { kind: 'textBox'; content: Element };

export interface ParagraphScope {
  style: ParagraphStyle;
  /** Space for pictures, in twips. */
  width: number;
}

interface RunScope extends ParagraphScope {
  link: string | null;
}

type Mark = NonNullable<JSONContent['marks']>[number];

const MODERN_CODE_FONT = /^(consolas|menlo|monaco|cascadia (code|mono)|source code pro|fira (code|mono)|jetbrains mono|sf mono|roboto mono)$/i;
const TYPEWRITER_FONT = /^(courier|courier new|lucida console|dejavu sans mono|liberation mono)$/i;

/** Roles whose own look already conveys the style's bold or italics. */
const STYLED_ROLES = new Set(['title', 'heading', 'quote', 'caption']);

export class InlineReader {
  private readonly fields = new FieldTracker();

  constructor(
    private readonly context: ImportContext,
    private readonly relationships: Relationships,
  ) {}

  read(nodes: readonly Element[], scope: ParagraphScope): Piece[] {
    const pieces = this.content(nodes, { ...scope, link: null });
    this.fields.endParagraph();
    return mergeText(pieces);
  }

  private content(nodes: readonly Element[], scope: RunScope): Piece[] {
    const { warnings } = this.context;
    return nodes.flatMap((node): Piece[] => {
      if (isMath(node)) return this.fields.isVisible ? this.math(node) : [];
      switch (node.localName) {
        case 'r':
          return this.run(node, scope);
        case 'hyperlink':
          return this.content(contentOf(node, warnings), { ...scope, link: this.hyperlink(node) ?? scope.link });
        case 'fldSimple': {
          const instruction = attr(node, 'instr') ?? '';
          const target = linkInstruction(instruction);
          this.noteField(instruction);
          return this.content(contentOf(node, warnings), {
            ...scope,
            link: target === null ? scope.link : this.address(target),
          });
        }
        case 'commentRangeStart':
          warnings.add('comments');
          return [];
        default:
          return [];
      }
    });
  }

  private hyperlink(node: Element): string | null {
    const target = this.relationships.get(relationshipId(node, 'id') ?? '');
    if (!target?.isExternal) return this.address('');
    const anchor = attr(node, 'anchor');
    return this.address(anchor && !target.target.includes('#') ? `${target.target}#${anchor}` : target.target);
  }

  /** A safe address, or null after noting why there is none. */
  private address(target: string): string | null {
    const link = target ? normalizeLink(target.trim().replace(/ /g, '%20')) : null;
    if (!link) this.context.warnings.add(target ? 'unsafeLinks' : 'internalLinks');
    return link;
  }

  private noteField(instruction: string): void {
    if (/^\s*(HYPERLINK\b|$)/i.test(instruction)) return;
    this.context.warnings.add(/^\s*EQ\b/i.test(instruction) ? 'equations' : 'fields');
  }

  private run(run: Element, scope: RunScope): Piece[] {
    const { styles, warnings } = this.context;
    const props = child(run, 'rPr');
    const styleId = attr(child(props, 'rStyle'), 'val');
    const chain = styleId && styles.has(styleId) ? styles.chain(styleId, 'character') : [];
    const toggle = (name: Toggle) =>
      flag(props, name) ??
      (styles.defaultToggle(name) || styles.toggle(scope.style.chain, name) !== styles.toggle(chain, name));
    const isHidden = toggle('vanish');

    const out: Piece[] = [];
    let marks: Mark[] | undefined;
    const text = (value: string) => {
      if (!value || !this.fields.isVisible) return;
      if (isHidden) {
        warnings.add('hidden');
        return;
      }
      marks ??= this.marks(props, chain, toggle, scope);
      out.push({ kind: 'inline', node: { type: 'text', text: value, ...(marks.length && { marks }) } });
    };
    const push = (piece: Piece) => {
      if (this.fields.isVisible && !isHidden) out.push(piece);
    };

    for (const node of children(run)) {
      switch (node.localName) {
        case 't':
          text(decodeSymbols(textOf(node), fontOf(props)));
          break;
        case 'tab':
        case 'ptab':
          text('\t');
          break;
        case 'noBreakHyphen':
          text('\u2011');
          break;
        case 'softHyphen':
          text('\u00AD');
          break;
        case 'sym':
          text(symbolCharacter(Number.parseInt(attr(node, 'char') ?? '', 16) || 0, attr(node, 'font') ?? ''));
          break;
        case 'br':
          if (attr(node, 'type') === 'page') push({ kind: 'block', node: { type: 'pageBreak' } });
          else push({ kind: 'inline', node: { type: 'hardBreak' } });
          break;
        case 'cr':
          push({ kind: 'inline', node: { type: 'hardBreak' } });
          break;
        case 'fldChar':
          this.fieldCharacter(attr(node, 'fldCharType'));
          break;
        case 'instrText':
          this.fields.instruct(node.textContent ?? '');
          break;
        case 'footnoteReference':
        case 'endnoteReference': {
          const label = this.context.notes.reference(node.localName === 'footnoteReference' ? 'footnote' : 'endnote', attr(node, 'id'));
          if (label) text(label);
          break;
        }
        case 'commentReference':
          warnings.add('comments');
          break;
        case 'ruby':
          out.push(...this.content(contentOf(child(node, 'rubyBase'), warnings), scope));
          break;
        case 'drawing':
          for (const piece of this.drawing(node, scope)) push(piece);
          break;
        case 'pict':
        case 'object':
          for (const piece of this.shape(node, scope)) push(piece);
          break;
      }
    }
    return out;
  }

  private fieldCharacter(type: string | null): void {
    if (type === 'begin') this.fields.begin();
    else if (type === 'separate') {
      const instruction = this.fields.separate();
      this.noteField(instruction);
      const target = linkInstruction(instruction);
      if (target !== null) this.address(target);
    } else if (type === 'end') {
      const instruction = this.fields.end();
      if (/^\s*EQ\b/i.test(instruction)) this.noteField(instruction);
    }
  }

  private marks(props: Element | undefined, chain: ReturnType<ImportContext['styles']['chain']>, toggle: (name: Toggle) => boolean, scope: RunScope): Mark[] {
    const { styles, warnings } = this.context;
    const { chain: paragraph, role } = scope.style;
    const href = scope.link ?? this.fieldLink();
    const isCode = role !== 'code' && !href && this.isCode(props, chain);
    if (isCode) return [{ type: 'code' }];

    const isStyled = STYLED_ROLES.has(role);
    const isMarked = (name: Toggle) =>
      toggle(name) && !(isStyled && (styles.defaultToggle(name) || styles.toggle(paragraph, name)));
    const underlined = (element: Element | undefined) => !!element && !['none', null].includes(attr(element, 'val'));
    const inheritedUnderline =
      !href && (styles.runProperty(chain, 'u') ?? (isStyled ? undefined : styles.runProperty(paragraph, 'u')));

    const marks: Mark[] = [];
    if (href) marks.push({ type: 'link', attrs: { href } });
    if (isMarked('b')) marks.push({ type: 'bold' });
    if (isMarked('i')) marks.push({ type: 'italic' });
    if (underlined(child(props, 'u') ?? (inheritedUnderline || undefined))) marks.push({ type: 'underline' });
    if (isMarked('strike') || isMarked('dstrike')) marks.push({ type: 'strike' });

    const position = attr(child(props, 'vertAlign') ?? styles.runProperty(chain, 'vertAlign'), 'val');
    if ((position === 'superscript' || position === 'subscript') && !isNoteMark(props?.parentElement)) {
      marks.push({ type: position });
    }
    marks.push(fontMark(styles.font(props, chain, paragraph)));
    if (role !== 'code' && hasCustomLook(props)) warnings.add('formatting');
    return marks;
  }

  private fieldLink(): string | null {
    const target = this.fields.link;
    return target ? normalizeLink(target.trim().replace(/ /g, '%20')) : null;
  }

  private isCode(props: Element | undefined, chain: ReturnType<ImportContext['styles']['chain']>): boolean {
    if (this.context.styles.isCode(chain)) return true;
    const font = fontOf(props);
    // Courier is also an ordinary text font, so it needs a second sign.
    return MODERN_CODE_FONT.test(font) || (TYPEWRITER_FONT.test(font) && (!!child(props, 'shd') || flag(props, 'noProof') === true));
  }

  private math(element: Element): Piece[] {
    const display = element.localName === 'oMathPara';
    return formulasIn(element).flatMap((formula): Piece[] => {
      const { latex, text } = convertMath(formula, display);
      if (latex === null) {
        if (!text.trim()) return [];
        this.context.warnings.add('equations');
        return [{ kind: 'inline', node: { type: 'text', text } }];
      }
      return display
        ? [{ kind: 'block', node: { type: 'blockMath', attrs: { latex } } }]
        : [{ kind: 'inline', node: { type: 'inlineMath', attrs: { latex } } }];
    });
  }

  private drawing(drawing: Element, scope: RunScope): Piece[] {
    const { images, warnings, isOwnExport } = this.context;
    const frame = child(drawing, 'inline') ?? child(drawing, 'anchor');
    const latex = isOwnExport ? pictureFormula(child(frame, 'docPr')) : null;
    if (latex) return [{ kind: 'inline', node: { type: 'inlineMath', attrs: { latex } }, isPicture: true }];
    const pieces: Piece[] = images
      .fromDrawing(drawing, this.relationships, scope.width)
      .map((node) => ({ kind: 'block', node }));
    pieces.push(...this.textBoxes(frame));
    if (!pieces.length) warnings.add('drawings');
    return pieces;
  }

  private shape(shape: Element, scope: RunScope): Piece[] {
    const { images, warnings } = this.context;
    if (shape.localName === 'object') warnings.add('objects');
    if (descendants(shape, 'rect').some((rect) => attr(rect, 'hr') !== null)) {
      return [{ kind: 'block', node: { type: 'horizontalRule' } }];
    }
    const pieces: Piece[] = descendants(shape, 'imagedata', 'txbxContent')
      .filter((node) => node.localName === 'imagedata')
      .map((data) => ({ kind: 'block', node: images.fromShape(data, this.relationships, scope.width) }));
    pieces.push(...this.textBoxes(shape));
    if (!pieces.length && shape.localName === 'pict') warnings.add('drawings');
    return pieces;
  }

  private textBoxes(shape: Element | undefined): Piece[] {
    const boxes = descendants(shape, 'txbxContent');
    if (boxes.length) this.context.warnings.add('textBoxes');
    return boxes.map((content) => ({ kind: 'textBox', content }));
  }
}

/** Collects the notes a document refers to, in the order it refers to them. */
export class Notes {
  readonly references: { kind: 'footnote' | 'endnote'; id: string; label: string }[] = [];

  constructor(private readonly warnings: Warnings) {}

  /** Footnotes count 1, 2, 3 and endnotes i, ii, iii, as in Word. */
  reference(kind: 'footnote' | 'endnote', id: string | null): string | null {
    if (id === null) return null;
    this.warnings.add('notes');
    const known = this.references.find((note) => note.kind === kind && note.id === id);
    if (known) return known.label;
    const count = this.references.filter((note) => note.kind === kind).length + 1;
    const label = `[${formatNumber(count, kind === 'footnote' ? 'decimal' : 'lower-roman')}]`;
    this.references.push({ kind, id, label });
    return label;
  }
}

type Warnings = ImportContext['warnings'];

/** Like Word, trims text that is not marked as having meaningful spaces. */
function textOf(node: Element): string {
  const text = (node.textContent ?? '').replace(/[\r\n\t]+/g, ' ');
  return node.getAttribute('xml:space') === 'preserve' ? text : text.trim();
}

/** Note references are raised too, but `[1]` reads the same on the line. */
function isNoteMark(run: Element | null | undefined): boolean {
  return children(run).some((node) => /^(foot|end)note(Ref|Reference)$/.test(node.localName));
}

function fontOf(props: Element | undefined): string {
  const fonts = child(props, 'rFonts');
  return attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi') ?? '';
}

function hasCustomLook(props: Element | undefined): boolean {
  return children(props).some((node) => {
    const value = attr(node, 'val');
    switch (node.localName) {
      case 'color':
        return value !== 'auto' && !/^0{6}$/.test(value ?? '');
      case 'highlight':
        return value !== 'none';
      default:
        return false;
    }
  });
}

function mergeText(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const piece of pieces) {
    const last = out.at(-1);
    if (
      piece.kind === 'inline' && piece.node.type === 'text' &&
      last?.kind === 'inline' && last.node.type === 'text' &&
      JSON.stringify(last.node.marks) === JSON.stringify(piece.node.marks)
    ) {
      last.node.text = `${last.node.text ?? ''}${piece.node.text ?? ''}`;
    } else {
      out.push(piece);
    }
  }
  return out;
}
