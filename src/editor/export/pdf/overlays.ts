/**
 * Inline formulas. pdfmake cannot put a drawing inside a line of text, so each
 * formula is laid out as an invisible spacer of the same size. A first layout
 * tells where the spacers ended up; the second draws the formulas over them.
 */
import type { MathSvg } from '../math/tex';
import { FALLBACK_FONT, type Fonts } from './fonts';

/**
 * Ascent and descent of Roboto, in em. Spacers are always set in it. Fonts share
 * a line by their baselines, so the font of the text around a spacer is irrelevant.
 */
const ASCENT = 0.927734375;
const DESCENT = 0.244140625;

interface Placed {
  drawing: MathSvg;
  /** pt per em. */
  scale: number;
  color: string;
  /** pt above the baseline. */
  raise: number;
}

/** What a finished pdfmake layout exposes; not public API, hence checked below. */
interface LayoutInline {
  x: number;
  overlay?: number;
}
interface LayoutLine {
  x: number;
  y: number;
  inlines: LayoutInline[];
  getAscenderHeight(): number;
}
interface LayoutPage {
  items: Array<{ type: string; item: LayoutLine }>;
}

export class Overlays {
  private readonly placed: Placed[] = [];

  constructor(private readonly fonts: Fonts) {}

  get isEmpty(): boolean {
    return this.placed.length === 0;
  }

  /** A text fragment that reserves room for the drawing. */
  spacer(drawing: MathSvg, size: number, maxWidth: number, color: string, raise = 0): object {
    const scale = Math.min(size, maxWidth / drawing.width);
    this.placed.push({ drawing, scale, color, raise });

    // Text in a line box of height H has its baseline at H/2 + size * (A - D) / 2.
    // Solving for the font size gives a spacer with the ascent the drawing needs.
    const descent = Math.max(drawing.descent * scale, DESCENT * size * 0.8);
    const ascent = Math.max(drawing.ascent * scale, ASCENT * size * 0.8, descent + 0.1);
    const fontSize = (ascent - descent) / (ASCENT - DESCENT);
    const width = drawing.width * scale;
    return {
      text: '\u00A0',
      overlay: this.placed.length - 1,
      font: FALLBACK_FONT,
      bold: false,
      italics: false,
      fontSize,
      lineHeight: (ascent + descent) / fontSize,
      characterSpacing: width - this.fonts.spaceWidth(fontSize),
      preserveLeadingSpaces: true,
      preserveTrailingSpaces: true,
      decoration: '',
      background: '',
    };
  }

  /** Drawings for each page, at their final positions. */
  locate(layout: unknown): object[][] {
    const pages = (layout as { _pdfMakePages?: LayoutPage[] })._pdfMakePages;
    if (!Array.isArray(pages)) throw new Error('This version of pdfmake does not expose its layout');
    return pages.map(({ items }) =>
      items
        .filter(({ type }) => type === 'line')
        .flatMap(({ item: line }) =>
          line.inlines.flatMap((inline) => {
            if (inline.overlay === undefined) return [];
            const { drawing, scale, color, raise } = this.placed[inline.overlay];
            const baseline = line.y + line.getAscenderHeight();
            return {
              ...svgNode(drawing, scale, color),
              absolutePosition: { x: line.x + inline.x, y: baseline - raise - drawing.ascent * scale },
            };
          }),
        ),
    );
  }
}

export function svgNode(drawing: MathSvg, scale: number, color: string): object {
  return {
    svg: drawing.svg.replaceAll('#000000', color),
    width: drawing.width * scale,
    height: (drawing.ascent + drawing.descent) * scale,
  };
}
