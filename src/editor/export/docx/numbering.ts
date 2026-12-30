/**
 * Maps list labels to live Word numbering. `resolveLists` decides every
 * number; this module only finds Word formats that reproduce its labels.
 */
import { AlignmentType, LevelFormat, type ILevelsOptions, type INumberingOptions } from 'docx';
import { documentFont, itemFont } from '../../fonts';
import {
  concreteStyle,
  formatNumber,
  type NumberingAttrs,
  type ResolvedList,
} from '../../numbering/numbering';
import { bulletFor, documentLists, listHangings } from '../shared/lists';
import { children, type Node } from '../shared/nodes';
import { excerpt, type Warnings } from '../shared/warnings';

export const LIST_STEP = 360;
const LEVELS = 9;
const MAX_HANGING = 4320;

/** Word's custom zero-padded formats stop at five digits. */
const MAX_NATIVE_PAD = 5;
const PAD_MARK = '\uE000';

type WordFormat = 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman';

interface NumberFormat {
  format: WordFormat;
  /** Digits for Word's zero-padded format, or 0. */
  pad: number;
  /** Level text with "#" standing for the number. */
  before: string;
  after: string;
}

export interface Marker {
  reference: string;
  level: number;
  /** Distance from the label to the text, in twips. */
  hanging: number;
}

interface Definition {
  format: NumberFormat;
  start: number;
  /** Number Word gives the next item added to this list. */
  next: number;
  level: number;
}

type Config = INumberingOptions['config'][number];

export class NumberingPlan {
  private readonly markers = new Map<Node, Marker>();
  private readonly definitions = new Map<string, Definition>();
  private readonly configs = new Map<string, Config>();

  constructor(doc: Node, warnings: Warnings) {
    const lists = documentLists(doc);
    const font = documentFont(doc.attrs);
    const width = (label: string, item: Node) => {
      const own = itemFont(item);
      return labelWidth(label, own.size ?? font.size, own.family ?? font.family);
    };
    const hanging = listHangings(lists, width, LIST_STEP, MAX_HANGING);
    const lastReference: string[] = [];

    lists.forEach((list, index) => {
      const level = Math.min(list.depth, LEVELS - 1);
      let reference = list.continues === null ? undefined : lastReference[list.continues];
      const inherited = reference;
      children(list.node).forEach((item, i) => {
        const value = list.start + i;
        const format = wordFormat(value, list.attrs, list.depth);
        let definition = reference === undefined ? undefined : this.definitions.get(reference);
        if (!reference || !definition || definition.next !== value || !sameFormat(definition.format, format)) {
          if (reference) warnings.add(splitWarning(list, i, reference === inherited));
          reference = `list-${this.definitions.size}`;
          definition = { format, start: value, next: value, level };
          this.definitions.set(reference, definition);
        }
        definition.next++;
        this.markers.set(item, { reference, level, hanging: hanging[index] });
      });
      lastReference[index] = reference ?? '';
      if (hasAmbiguousPercent(list.attrs)) {
        warnings.add(
          `List label "${excerpt(list.labels[0] ?? '')}" uses "%", which Word treats as a code; an invisible character was added after it.`,
        );
      }
    });
  }

  /** Distance from an ordered item's label to its text, in twips. */
  hanging(item: Node): number {
    return this.markerOf(item).hanging;
  }

  /** The marker of an ordered-list item whose text starts at `left`. */
  ordered(item: Node, left: number): Marker {
    const marker = this.markerOf(item);
    const definition = this.definitions.get(marker.reference);
    if (definition && !this.configs.has(marker.reference)) {
      this.configs.set(marker.reference, {
        reference: marker.reference,
        levels: orderedLevels(definition, left, marker.hanging),
      });
    }
    return marker;
  }

  /** The marker of a bullet-list item whose text starts at `left`. */
  bullet(depth: number, left: number): Marker {
    const level = Math.min(depth, LEVELS - 1);
    const reference = `bullets-${level}-${left}`;
    if (!this.configs.has(reference)) {
      this.configs.set(reference, { reference, levels: levels(level, left, LIST_STEP, bulletLevel) });
    }
    return { reference, level, hanging: LIST_STEP };
  }

  private markerOf(item: Node): Marker {
    const marker = this.markers.get(item);
    if (!marker) throw new Error('List item is missing from the numbering plan');
    return marker;
  }

  options(): INumberingOptions {
    return { config: [...this.configs.values()] };
  }
}

/** Generous width of a label and its gap in twips. */
function labelWidth(label: string, size: number, family: string): number {
  let em = 0.45;
  for (const character of label) {
    if (/mono|courier|consol/i.test(family)) em += 0.6;
    else if (/[ijl.,:;'|!()[\]{} ]/.test(character)) em += 0.32;
    else if (/[MWmw%@]/.test(character)) em += 0.92;
    else if (/[A-Z]/.test(character)) em += 0.66;
    else em += character.charCodeAt(0) < 0x2000 ? 0.55 : 1;
  }
  return Math.ceil((em * size * 20) / 60) * 60;
}

/** Finds the Word format that shows `value` exactly as `formatLabel` does. */
function wordFormat(value: number, attrs: NumberingAttrs, depth: number): NumberFormat {
  const style = concreteStyle(attrs.numStyle, depth);
  const text = formatNumber(value, style, attrs.pad);
  const affixes = { before: attrs.prefix, after: attrs.suffix };
  if (style !== 'decimal' && !/^\d+$/.test(text)) {
    const formats = {
      'lower-alpha': 'lowerLetter',
      'upper-alpha': 'upperLetter',
      'lower-roman': 'lowerRoman',
      'upper-roman': 'upperRoman',
    } as const;
    return { format: formats[style], pad: 0, ...affixes };
  }

  const digits = String(value).length;
  const zeros = text.length - digits;
  if (attrs.pad <= 1 || style !== 'decimal') return { format: 'decimal', pad: 0, ...affixes };
  if (attrs.pad <= MAX_NATIVE_PAD) return { format: 'decimal', pad: attrs.pad, ...affixes };
  // Wider than Word supports: put the extra zeros in the fixed text.
  if (digits <= MAX_NATIVE_PAD) {
    const extra = '0'.repeat(attrs.pad - MAX_NATIVE_PAD);
    return { format: 'decimal', pad: MAX_NATIVE_PAD, before: attrs.prefix + extra, after: attrs.suffix };
  }
  return { format: 'decimal', pad: 0, before: attrs.prefix + '0'.repeat(zeros), after: attrs.suffix };
}

function sameFormat(a: NumberFormat, b: NumberFormat): boolean {
  return a.format === b.format && a.pad === b.pad && a.before === b.before && a.after === b.after;
}

function splitWarning(list: ResolvedList<Node>, item: number, isContinuation: boolean): string {
  const label = excerpt(list.labels[item]);
  return isContinuation && item === 0
    ? `The list starting at "${label}" continues an earlier list that Word cannot extend. Its numbers are correct in Word, but the two lists are not linked.`
    : `Word has no single format for the whole list around "${label}". The numbers are correct, but a separate Word list starts there.`;
}

function hasAmbiguousPercent({ prefix, suffix }: NumberingAttrs): boolean {
  return /%$|%\d/.test(prefix) || /%\d/.test(suffix);
}

/** Word reads "%1" to "%9" as level numbers, so a literal "%" must not touch a digit. */
function literal(text: string): string {
  return text.replace(/%(?=\d|$)/g, '%\u200B');
}

function levelText({ pad, before, after }: NumberFormat, level: number): string {
  const mark = pad ? `${PAD_MARK}${pad}${PAD_MARK}` : '';
  return `${mark}${literal(before)}%${level + 1}${after.replace(/%(?=\d)/g, '%\u200B')}`;
}

function orderedLevels(definition: Definition, left: number, hanging: number): ILevelsOptions[] {
  const autoFormats = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];
  return levels(definition.level, left, hanging, (level) =>
    level === definition.level
      ? { format: definition.format.format, text: levelText(definition.format, level), start: definition.start }
      : { format: autoFormats[level % 3], text: `%${level + 1}.`, start: 1 },
  );
}

function bulletLevel(level: number): Partial<ILevelsOptions> {
  return { format: LevelFormat.BULLET, text: bulletFor(level) };
}

/**
 * Defines all nine levels, so that Tab and Shift+Tab work in Word, with
 * `level` placed where the list actually sits on the page.
 */
function levels(
  own: number,
  left: number,
  hanging: number,
  describe: (level: number) => Partial<ILevelsOptions>,
): ILevelsOptions[] {
  return Array.from({ length: LEVELS }, (_, level) => ({
    level,
    alignment: AlignmentType.LEFT,
    ...describe(level),
    style: {
      paragraph: {
        indent:
          level === own
            ? { left, hanging }
            : { left: Math.max(LIST_STEP, left + (level - own) * LIST_STEP), hanging: LIST_STEP },
      },
    },
  }));
}

/**
 * Replaces the padding marks left by `levelText` with Word's custom number
 * format, which the docx library cannot write. Readers that do not know it use
 * the plain decimal fallback.
 */
export function applyZeroPadding(numberingXml: string): string {
  const marked = new RegExp(`<w:numFmt w:val="decimal"/><w:lvlText w:val="${PAD_MARK}(\\d)${PAD_MARK}`, 'g');
  return numberingXml.replace(marked, (_, digits: string) => {
    const pad = Number(digits);
    const pattern = [1, 2, 3].map((n) => String(n).padStart(pad, '0')).join(', ');
    const format =
      pad === 2
        ? '<w:numFmt w:val="decimalZero"/>'
        : '<mc:AlternateContent><mc:Choice Requires="w14">' +
          `<w:numFmt w:val="custom" w:format="${pattern}, ..."/></mc:Choice>` +
          '<mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>';
    return `${format}<w:lvlText w:val="`;
  });
}
