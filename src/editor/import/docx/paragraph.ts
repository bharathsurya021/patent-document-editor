/** Resolves a paragraph's properties through its styles and numbering. */
import type { ImportContext } from './context';
import type { QuotePosition } from './flow';
import type { ParagraphStyle } from './styles';
import { attr, child, children, childVal, flag, toInt, twips } from './xml';

export interface ParagraphProps {
  style: ParagraphStyle;
  numbering: { numId: string; level: number } | null;
  /** Left edge of the text. */
  textLeft: number;
  /** Left edge of the first line. */
  firstLeft: number;
  align: 'left' | 'center' | 'right' | 'justify' | null;
  quote: QuotePosition | null;
  borders: ReadonlySet<string>;
  /** A line drawn under this paragraph by its own settings. */
  hasOwnRule: boolean;
  startsPage: boolean;
}

const QUOTE_STEP = 360;
/** Our export draws a quote's bar this far into the step. */
const BAR_OFFSET = 90;
/** Word's largest distance between a border and its text, in points. */
const MAX_BORDER_SPACE = 31;

export function paragraphProps(paragraph: Element, { styles, numbering }: ImportContext): ParagraphProps {
  const own = child(paragraph, 'pPr');
  const style = withOwnOutline(styles.paragraph(childVal(own, 'pStyle')), own);
  const { chain, role } = style;
  const property = (name: string) => child(own, name) ?? styles.paragraphProperty(chain, name);

  const list = numberingOf();
  const position = indentation();
  const borders = activeBorders(property('pBdr'));
  const isBarred = borders.has('left') && borders.size === 1;

  return {
    style,
    numbering: list,
    ...position,
    align: alignment(),
    quote: quotePosition(),
    borders,
    hasOwnRule: onlyBottom(activeBorders(child(own, 'pBdr'))),
    startsPage: flag(own, 'pageBreakBefore') ?? flagOf(styles.paragraphProperty(chain, 'pageBreakBefore')),
  };

  function numberingOf(): ParagraphProps['numbering'] {
    const direct = child(own, 'numPr');
    const inherited = styles.paragraphProperty(chain, 'numPr');
    const numId = childVal(direct, 'numId') ?? childVal(inherited, 'numId');
    if (!numId || !numbering.has(numId)) return null;
    const level =
      toInt(childVal(direct, 'ilvl')) ??
      numbering.levelOfStyle(numId, chain.map(({ id }) => id)) ??
      toInt(childVal(inherited, 'ilvl')) ??
      0;
    return level >= 0 && level < 9 ? { numId, level } : null;
  }

  function indentation(): { textLeft: number; firstLeft: number } {
    const fromStyles = chain.map(({ element }) => child(element, 'pPr'));
    const sources = fromStyles.map((props) => child(props, 'ind'));
    if (list) {
      // Numbering overrides the style, unless the style brought the numbering itself.
      const owner = child(own, 'numPr') ? 0 : fromStyles.findIndex((props) => child(props, 'numPr')) + 1;
      sources.splice(owner, 0, numbering.indent(list.numId, list.level));
    }
    return resolveIndent([child(own, 'ind'), ...sources]);
  }

  function alignment(): ParagraphProps['align'] {
    const direct = childVal(own, 'jc');
    const isStyled = role === 'quote' || role === 'caption';
    const value = direct ?? (isStyled ? null : attr(styles.paragraphProperty(chain, 'jc'), 'val'));
    const isRightToLeft = flagOf(property('bidi'));
    switch (value) {
      case 'center':
        return 'center';
      case 'both':
      case 'distribute':
        return 'justify';
      case 'right':
      case 'end':
        return isRightToLeft ? 'left' : 'right';
      case 'left':
      case 'start':
        if (isRightToLeft) return 'right';
        return direct ? 'left' : null;
      default:
        return null;
    }
  }

  function quotePosition(): QuotePosition | null {
    if (isBarred) {
      const space = toInt(attr(child(property('pBdr'), 'left'), 'space')) ?? 0;
      const base = position.firstLeft - space * 20 - BAR_OFFSET;
      return { base, origin: base + QUOTE_STEP, isApproximate: space >= MAX_BORDER_SPACE };
    }
    if (role !== 'quote' || list) return null;
    const styleLeft = resolveIndent(chain.map(({ element }) => child(child(element, 'pPr'), 'ind'))).textLeft;
    const base = position.textLeft - styleLeft;
    return { base, origin: position.textLeft - Math.max(0, base), isApproximate: false };
  }
}

/** An outline level set on the paragraph itself makes it a heading. */
function withOwnOutline(style: ParagraphStyle, own: Element | undefined): ParagraphStyle {
  const outline = toInt(childVal(own, 'outlineLvl'));
  if (outline === null || style.role === 'title') return style;
  if (outline < 9) return { ...style, role: 'heading', level: outline + 1 };
  return style.role === 'heading' ? { ...style, role: 'body', level: 0 } : style;
}

function flagOf(element: Element | undefined): boolean {
  return !!element && !['0', 'false', 'off'].includes(attr(element, 'val') ?? '1');
}

/** The nearest value of each setting wins. */
function resolveIndent(sources: readonly (Element | undefined)[]): { textLeft: number; firstLeft: number } {
  let left: number | null = null;
  let first: number | null = null;
  for (const source of sources) {
    left ??= twips(attr(source, 'left') ?? attr(source, 'start'));
    const hanging = twips(attr(source, 'hanging'));
    const firstLine = twips(attr(source, 'firstLine'));
    first ??= hanging !== null ? -hanging : firstLine;
  }
  return { textLeft: left ?? 0, firstLeft: (left ?? 0) + (first ?? 0) };
}

function activeBorders(borders: Element | undefined): Set<string> {
  const active = children(borders).filter((side) => !['none', 'nil'].includes(attr(side, 'val') ?? 'none'));
  return new Set(active.map((side) => side.localName).filter((side) => side !== 'between'));
}

export function onlyBottom(borders: ReadonlySet<string>): boolean {
  return borders.has('bottom') && borders.size === 1;
}
