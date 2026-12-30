/** The fonts a PDF is set in, and what to do with characters they lack. */
import { documentFont, fontMarkOf } from '../../fonts';
import { renderTex, type MathSvg } from '../math/tex';
import { marksOf, walk, type Node } from '../shared/nodes';
import type { Warnings } from '../shared/warnings';
import { FontFile } from './font-file';
import { hasExactMatch, loadFontData, matchFamily, type FamilyName, type FontStyleName } from './families';
import { courier, roboto } from './library';

/** Always available: stands in for characters the other fonts lack. */
export const FALLBACK_FONT = 'Roboto';
export const CODE_FONT = 'Courier';

/** Windows-1252 characters above U+00FF; Courier is limited to that encoding. */
const WINDOWS_1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Same shape, different code point in the math fonts. */
const LOOKALIKES: Record<string, string> = { '◦': '∘', '✔': '✓', '✗': '×', '✘': '×', '✕': '×' };

const SCRIPTS = [
  'Han', 'Hiragana', 'Katakana', 'Hangul', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil',
  'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Khmer', 'Myanmar', 'Tibetan', 'Arabic', 'Hebrew',
  'Armenian', 'Georgian', 'Ethiopic',
].map((name) => ({ name, pattern: new RegExp(`\\p{Script=${name}}`, 'u') }));

/** A stretch of text one font can draw, or a symbol drawn as a vector. */
export type Piece = { text: string; font: string } | { symbol: MathSvg };

export interface Typeface {
  /** The name the document uses, such as "Arial". */
  family: string;
  bold?: boolean;
  italics?: boolean;
}

export class Fonts {
  private readonly files = new Map<string, FontFile>();
  private readonly symbols = new Map<string, MathSvg | null>();
  private readonly missing = new Set<string>();

  private constructor(
    private readonly data: ReadonlyMap<string, string>,
    /** Fonts of the document that have no counterpart. */
    private readonly replaced: ReadonlySet<string>,
  ) {}

  /** Loads what the document uses and nothing else. */
  static async load(doc: Node): Promise<Fonts> {
    const names = new Set([documentFont(doc.attrs).family]);
    let hasItalics = false;
    walk(doc, (node) => {
      const { family } = fontMarkOf(node);
      if (family && !marksOf(node).code) names.add(family);
      // The text that stands in for a missing image is italic.
      if (marksOf(node).italic || node.type === 'figure') hasItalics = true;
    });
    const styles: FontStyleName[] = hasItalics ? ['regular', 'bold', 'italic', 'bold-italic'] : ['regular', 'bold'];
    const files = [...new Set([...names].map(matchFamily))].flatMap((family) => styles.map((style) => ({ family, style })));
    const data = await Promise.all(
      files.map(async ({ family, style }) => [keyOf(family, style), await loadFontData(family, style)] as const),
    );
    return new Fonts(new Map(data), new Set([...names].filter((name) => !hasExactMatch(name))));
  }

  /** What pdfmake needs to embed the fonts. */
  get containers(): readonly unknown[] {
    const families = new Set([...this.data.keys()].map((key) => key.split(':')[0]));
    const descriptors = [...families].map((family) => {
      const file = (style: FontStyleName, otherwise: FontStyleName) =>
        keyOf(family, this.data.has(keyOf(family, style)) ? style : otherwise);
      return [
        family,
        {
          normal: file('regular', 'regular'),
          bold: file('bold', 'regular'),
          italics: file('italic', 'regular'),
          bolditalics: file('bold-italic', 'bold'),
        },
      ];
    });
    const vfs = Object.fromEntries([...this.data].map(([key, data]) => [key, { data, encoding: 'base64' }]));
    return [roboto, courier, { vfs, fonts: Object.fromEntries(descriptors) }];
  }

  /** The pdfmake name of the font that stands for `family`. */
  nameOf(family: string): string {
    return matchFamily(family);
  }

  /** Width without kerning. The text must consist of characters the font has. */
  widthOf(text: string, size: number, typeface: Typeface): number {
    return this.fileOf(typeface).widthOf(text, size);
  }

  /** Width of a no-break space in the fallback font, which spacers are made of. */
  spaceWidth(size: number): number {
    return this.fallback(false).widthOf('\u00A0', size);
  }

  widthOfPiece(piece: Piece, size: number, typeface: Typeface): number {
    if ('symbol' in piece) return piece.symbol.width * size;
    if (piece.font === FALLBACK_FONT) return this.fallback(typeface.bold).widthOf(piece.text, size);
    return this.widthOf(piece.text, size, typeface);
  }

  /** Splits text by font. Characters no font has are kept, and noted for `report`. */
  split(text: string, typeface: Typeface | 'code'): Piece[] {
    const pieces: Piece[] = [];
    for (const character of printable(text)) {
      const piece = this.pieceFor(character, typeface);
      const last = pieces[pieces.length - 1];
      if (last && 'text' in last && 'text' in piece && last.font === piece.font) last.text += piece.text;
      else pieces.push(piece);
    }
    return pieces;
  }

  private pieceFor(character: string, typeface: Typeface | 'code'): Piece {
    if (typeface === 'code') {
      if (character === '\n' || isInCourier(character)) return { text: character, font: CODE_FONT };
    } else {
      const font = this.nameOf(typeface.family);
      if (character === '\n' || this.fileOf(typeface).has(character)) return { text: character, font };
      if (/\p{Zs}/u.test(character)) return { text: '\u00A0', font };
    }
    if (this.fallback(false).has(character)) return { text: character, font: FALLBACK_FONT };
    if (/\p{Zs}/u.test(character)) return { text: '\u00A0', font: FALLBACK_FONT };
    const symbol = this.symbolFor(LOOKALIKES[character] ?? character);
    if (symbol) return { symbol };
    this.missing.add(character);
    return { text: character, font: FALLBACK_FONT };
  }

  private fileOf({ family, bold, italics }: Typeface): FontFile {
    const name = matchFamily(family);
    const wanted: FontStyleName = italics ? (bold ? 'bold-italic' : 'italic') : bold ? 'bold' : 'regular';
    const key = [wanted, 'regular' as const].map((style) => keyOf(name, style)).find((candidate) => this.data.has(candidate));
    // Only for a font that is not in the document this was loaded for.
    if (!key) throw new Error(`Font ${name} was not loaded`);
    return this.open(key, () => this.data.get(key) ?? '');
  }

  private fallback(bold = false): FontFile {
    const file = bold ? 'Roboto-Medium.ttf' : 'Roboto-Regular.ttf';
    return this.open(file, () => roboto.vfs[file].data);
  }

  private open(key: string, read: () => string): FontFile {
    let file = this.files.get(key);
    if (!file) this.files.set(key, (file = new FontFile(read())));
    return file;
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
      for (const character of printable(text)) if (!this.fallback().has(character)) this.missing.add(character);
    }
  }

  report(warnings: Warnings) {
    if (this.replaced.size) {
      const names = [...this.replaced].map((name) => `"${name}"`).join(', ');
      warnings.add(
        this.replaced.size === 1
          ? `The font ${names} cannot be embedded in a PDF. A similar one was used, so lines may break differently. Word export keeps it.`
          : `The fonts ${names} cannot be embedded in a PDF. Similar ones were used, so lines may break differently. Word export keeps them.`,
      );
    }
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

function keyOf(family: FamilyName | string, style: FontStyleName): string {
  return `${family}:${style}`;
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
