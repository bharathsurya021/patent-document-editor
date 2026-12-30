/** Fonts shipped with pdfmake, and what to do with characters they lack. */
import { renderTex, type MathSvg } from '../math/tex';
import type { Warnings } from '../shared/warnings';
import { FontFile } from './font-file';
import { courier, roboto } from './library';

export const BODY_FONT = 'Roboto';
export const CODE_FONT = 'Courier';
export const fontContainers: readonly unknown[] = [roboto, courier];

/** Windows-1252 characters above U+00FF; Courier is limited to that encoding. */
const WINDOWS_1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Same shape, different code point in the math fonts. */
const LOOKALIKES: Record<string, string> = { '◦': '∘', '✔': '✓' };

const SCRIPTS = [
  'Han', 'Hiragana', 'Katakana', 'Hangul', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil',
  'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Khmer', 'Myanmar', 'Tibetan', 'Arabic', 'Hebrew',
  'Armenian', 'Georgian', 'Ethiopic',
].map((name) => ({ name, pattern: new RegExp(`\\p{Script=${name}}`, 'u') }));

/** A stretch of text one font can draw, or a symbol drawn as a vector. */
export type Piece = { text: string; font: string } | { symbol: MathSvg };

export class Fonts {
  private readonly regular = new FontFile(roboto.vfs['Roboto-Regular.ttf'].data);
  private readonly medium = new FontFile(roboto.vfs['Roboto-Medium.ttf'].data);
  private readonly symbols = new Map<string, MathSvg | null>();
  private readonly missing = new Set<string>();

  widthOf(text: string, size: number, bold = false): number {
    return (bold ? this.medium : this.regular).widthOf(text, size);
  }

  /** Splits text by font. Characters no font has are kept, and noted for `report`. */
  split(text: string, isCode: boolean): Piece[] {
    const pieces: Piece[] = [];
    for (const character of printable(text)) {
      const piece = this.pieceFor(character, isCode);
      const last = pieces[pieces.length - 1];
      if (last && 'text' in last && 'text' in piece && last.font === piece.font) last.text += piece.text;
      else pieces.push(piece);
    }
    return pieces;
  }

  private pieceFor(character: string, isCode: boolean): Piece {
    if (character === '\n' || (isCode && isInCourier(character))) {
      return { text: character, font: isCode ? CODE_FONT : BODY_FONT };
    }
    if (this.regular.has(character)) return { text: character, font: BODY_FONT };
    if (/\p{Zs}/u.test(character)) return { text: '\u00A0', font: BODY_FONT };
    const symbol = this.symbolFor(LOOKALIKES[character] ?? character);
    if (symbol) return { symbol };
    this.missing.add(character);
    return { text: character, font: BODY_FONT };
  }

  /** Arrows, set operators, check marks and the like exist in the math fonts. */
  private symbolFor(character: string): MathSvg | null {
    let symbol = this.symbols.get(character);
    if (symbol === undefined) {
      symbol = character === '▪' ? smallSquare() : drawSymbol(character);
      this.symbols.set(character, symbol);
    }
    return symbol;
  }

  /** Notes characters inside a formula that MathJax hands over to the text font. */
  checkFormula(svg: string) {
    for (const [, content] of svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)) {
      const text = content.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
      for (const character of printable(text)) if (!this.regular.has(character)) this.missing.add(character);
    }
  }

  report(warnings: Warnings) {
    if (!this.missing.size) return;
    const characters = [...this.missing];
    const names = SCRIPTS.filter(({ pattern }) => characters.some((c) => pattern.test(c))).map(({ name }) => name);
    if (characters.some((c) => /\p{Extended_Pictographic}/u.test(c))) names.push('emoji');
    const what = names.length ? `${names.join(', ')} characters` : 'some characters';
    const sample = characters.slice(0, 12).join(' ');
    const more = characters.length > 12 ? ' …' : '';
    warnings.add(`The PDF fonts have no glyphs for ${what}, which appear as empty boxes: ${sample}${more}. Word export keeps them.`);
  }
}

/** Composes accents and drops invisible characters that would show as boxes. */
function printable(text: string): string {
  return text.normalize('NFC').replace(/(?!\n)[\p{Cc}\p{Cs}]|\p{Default_Ignorable_Code_Point}/gu, '');
}

function isInCourier(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WINDOWS_1252.includes(character);
}

/** The math fonts only have a full-size square, too heavy for a list bullet. */
function smallSquare(): MathSvg | null {
  const square = drawSymbol('▪');
  if (!square) return null;
  const [scale, raise] = [0.5, 0.17];
  return {
    svg: square.svg,
    width: square.width * scale,
    ascent: square.ascent * scale + raise,
    descent: square.descent * scale - raise,
  };
}

function drawSymbol(character: string): MathSvg | null {
  if (!/[\p{S}\p{P}]/u.test(character) || /\p{Emoji_Presentation}/u.test(character)) return null;
  try {
    const symbol = renderTex(character, false);
    return symbol.svg.includes('<text') || !symbol.svg.includes('<path') ? null : symbol;
  } catch {
    return null;
  }
}
