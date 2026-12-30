/**
 * Reads Word's numbering definitions and counts through the document the way
 * Word does. The counting rules were checked against Word itself:
 * - counters belong to the abstract definition, so every list using it shares them;
 * - a start override restarts its level when that list is first used;
 * - a level that is skipped on the way down counts as used once.
 */
import {
  formatNumber, MAX_PAD, type ConcreteNumberStyle, type NumberingAttrs,
} from '../../numbering/numbering';
import type { Styles } from './styles';
import { attr, child, children, childVal, flag, toInt } from './xml';

const LEVELS = 9;
const MAX_AFFIX = 12;

export type ListFormat = Pick<NumberingAttrs, 'numStyle' | 'prefix' | 'suffix' | 'pad'>;

export type ListLabel =
  | { kind: 'bullet' }
  | {
      kind: 'number';
      value: number;
      format: ListFormat;
      /** Lists with the same counter count on from one another. */
      counter: string;
      issue?: 'multiLevel' | 'numberFormat' | 'labelShortened';
      /** The label exactly as Word shows it. */
      text: string;
    }
  /** Fixed text without a number of its own; may be empty. */
  | { kind: 'text'; text: string };

interface Level {
  format: string;
  pad: number;
  text: string;
  start: number;
  /** Restarts after levels above this one; 0 means never. */
  restartAfter: number;
  /** Shows the numbers of upper levels as decimals. */
  isLegal: boolean;
  paragraphStyle: string | null;
  indent: Element | undefined;
}

interface List {
  abstractId: string;
  levels: Level[];
  startOverrides: Map<number, number>;
}

const NUMBER_FORMATS: Readonly<Record<string, ConcreteNumberStyle>> = {
  decimal: 'decimal',
  decimalZero: 'decimal',
  custom: 'decimal',
  lowerLetter: 'lower-alpha',
  upperLetter: 'upper-alpha',
  lowerRoman: 'lower-roman',
  upperRoman: 'upper-roman',
};

export class Numbering {
  private readonly lists = new Map<string, List>();
  private readonly counts = new Map<string, (number | undefined)[]>();
  private readonly used = new Set<string>();

  constructor(root: Element | null, styles: Styles) {
    const abstracts = new Map<string, Element>();
    const nums = new Map<string, Element>();
    for (const node of children(root)) {
      if (node.localName === 'abstractNum') abstracts.set(attr(node, 'abstractNumId') ?? '', node);
      if (node.localName === 'num') nums.set(attr(node, 'numId') ?? '', node);
    }

    const levelsOf = (abstractId: string, seen: readonly string[] = []): Level[] => {
      const abstract = abstracts.get(abstractId);
      const link = childVal(abstract, 'numStyleLink');
      const target = link && childVal(nums.get(styles.listStyleNumId(link) ?? ''), 'abstractNumId');
      if (target && !seen.includes(target)) return levelsOf(target, [...seen, abstractId]);
      return readLevels(abstract);
    };

    for (const [id, num] of nums) {
      const abstractId = childVal(num, 'abstractNumId') ?? '';
      const levels = levelsOf(abstractId);
      const startOverrides = new Map<number, number>();
      for (const override of children(num)) {
        const index = toInt(attr(override, 'ilvl'));
        if (override.localName !== 'lvlOverride' || index === null || index < 0 || index >= LEVELS) continue;
        const replacement = child(override, 'lvl');
        if (replacement) levels[index] = readLevel(replacement);
        const start = toInt(childVal(override, 'startOverride'));
        if (start !== null) startOverrides.set(index, start);
      }
      this.lists.set(id, { abstractId, levels, startOverrides });
    }
  }

  has(numId: string): boolean {
    return this.lists.has(numId);
  }

  /** The level a paragraph style is tied to, for styles that number their paragraphs. */
  levelOfStyle(numId: string, styleIds: readonly string[]): number | null {
    const levels = this.lists.get(numId)?.levels ?? [];
    for (const id of styleIds) {
      const index = levels.findIndex((level) => level?.paragraphStyle === id);
      if (index !== -1) return index;
    }
    return null;
  }

  indent(numId: string, ilvl: number): Element | undefined {
    return this.lists.get(numId)?.levels[ilvl]?.indent;
  }

  /** Identifies the definition a paragraph's level belongs to. */
  source(numId: string): string {
    return this.lists.get(numId)?.abstractId ?? '';
  }

  /** Counts one paragraph and returns the label Word shows for it. */
  advance(numId: string, ilvl: number): ListLabel | null {
    const list = this.lists.get(numId);
    const level = list?.levels[ilvl];
    if (!list || !level) return null;

    const counts = this.counts.get(list.abstractId) ?? [];
    this.counts.set(list.abstractId, counts);
    if (!this.used.has(numId)) {
      this.used.add(numId);
      for (const index of list.startOverrides.keys()) counts[index] = undefined;
    }
    const startOf = (index: number) => list.startOverrides.get(index) ?? list.levels[index]?.start ?? 1;
    for (let i = 0; i < ilvl; i++) counts[i] ??= startOf(i);
    const current = counts[ilvl];
    const value = current === undefined ? startOf(ilvl) : current + 1;
    counts[ilvl] = value;
    for (let i = ilvl + 1; i < LEVELS; i++) {
      if (ilvl < (list.levels[i]?.restartAfter ?? i)) counts[i] = undefined;
    }

    if (level.format === 'bullet') return { kind: 'bullet' };
    return describe(list, ilvl, value, counts);
  }
}

function describe(list: List, ilvl: number, value: number, counts: readonly (number | undefined)[]): ListLabel {
  const level = list.levels[ilvl];
  const show = (text: string) =>
    text
      .replace(/%([1-9])/g, (_, digit: string) => {
        const index = Number(digit) - 1;
        const upper = list.levels[index];
        if (!upper || index > ilvl) return '';
        return numberText(index === ilvl ? value : (counts[index] ?? upper.start), upper, level.isLegal && index < ilvl);
      })
      // Our own export guards a literal "%" with an invisible space.
      .replace(/%\u200B/g, '%');

  const own = `%${ilvl + 1}`;
  const at = level.format === 'none' ? -1 : level.text.indexOf(own);
  if (at === -1) return { kind: 'text', text: show(level.text).trim() };

  const before = level.text.slice(0, at);
  const after = level.text.slice(at + own.length);
  const [prefix, suffix] = [show(before), show(after)];
  const numStyle = NUMBER_FORMATS[level.format];
  const isShortened = prefix.length > MAX_AFFIX || suffix.length > MAX_AFFIX;
  return {
    kind: 'number',
    value,
    counter: `${list.abstractId}/${ilvl}`,
    format: { numStyle: numStyle ?? 'decimal', prefix: shorten(prefix), suffix: shorten(suffix), pad: level.pad },
    issue: !numStyle ? 'numberFormat' : isShortened ? 'labelShortened' : /%[1-9]/.test(before + after) ? 'multiLevel' : undefined,
    text: prefix + numberText(value, level, false) + suffix,
  };
}

function numberText(value: number, level: Level, asDecimal: boolean): string {
  if (level.format === 'none') return '';
  const style = asDecimal ? 'decimal' : (NUMBER_FORMATS[level.format] ?? 'decimal');
  return formatNumber(value, style, asDecimal ? 0 : level.pad);
}

/** Cuts at a word when possible: "Requirement No. " becomes "Requirement ". */
function shorten(affix: string): string {
  if (affix.length <= MAX_AFFIX) return affix;
  const cut = affix.slice(0, MAX_AFFIX);
  const space = cut.lastIndexOf(' ');
  return space > 0 ? cut.slice(0, space + 1) : cut;
}

function readLevels(abstract: Element | undefined): Level[] {
  const levels: Level[] = [];
  for (const node of children(abstract)) {
    const index = toInt(attr(node, 'ilvl'));
    if (node.localName === 'lvl' && index !== null && index >= 0 && index < LEVELS) levels[index] = readLevel(node);
  }
  return levels;
}

function readLevel(node: Element): Level {
  const index = toInt(attr(node, 'ilvl')) ?? 0;
  const numFmt = child(node, 'numFmt');
  const format = attr(numFmt, 'val') ?? 'decimal';
  const pattern = format === 'custom' ? zeroPadding(attr(numFmt, 'format')) : null;
  return {
    // Only zero-padded custom formats have an equivalent.
    format: format === 'custom' && pattern === null ? 'unsupported' : format,
    pad: pattern ?? (format === 'decimalZero' ? 2 : 0),
    text: attr(child(node, 'lvlText'), 'val') ?? '',
    start: Math.max(0, toInt(childVal(node, 'start')) ?? 0),
    restartAfter: toInt(childVal(node, 'lvlRestart')) ?? index,
    isLegal: flag(node, 'isLgl') ?? false,
    paragraphStyle: childVal(node, 'pStyle'),
    indent: child(child(node, 'pPr'), 'ind'),
  };
}

/** "0001, 0002, 0003, ..." pads to four digits. */
function zeroPadding(pattern: string | null): number | null {
  const [first, second] = (pattern ?? '').split(',').map((part) => part.trim());
  const isPadding = /^0*1$/.test(first ?? '') && /^0*2$/.test(second ?? '') && first.length === second.length;
  return isPadding ? Math.min(MAX_PAD, first.length) : null;
}
