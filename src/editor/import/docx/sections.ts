/** Page layout of each section, in document order. */
import { attr, child, childVal, descendants, toInt, twips } from './xml';

export interface Section {
  /** Text width in twips. */
  width: number;
  startsPage: boolean;
}

/** A4 with one-inch margins, for files that do not say. */
export const DEFAULT_WIDTH = 9026;
const MIN_WIDTH = 720;

export function readSections(body: Element): Section[] {
  return descendants(body, 'sectPr').map((section) => {
    const page = twips(attr(child(section, 'pgSz'), 'w'));
    const margins = child(section, 'pgMar');
    const side = (name: string, fallback: string) => twips(attr(margins, name) ?? attr(margins, fallback)) ?? 1440;
    const text = page ? page - side('left', 'start') - side('right', 'end') : DEFAULT_WIDTH;
    const columns = child(section, 'cols');
    const count = Math.max(1, toInt(attr(columns, 'num')) ?? 1);
    const gap = twips(attr(columns, 'space')) ?? 720;
    const type = childVal(section, 'type');
    return {
      width: Math.max(MIN_WIDTH, Math.round((text - gap * (count - 1)) / count)),
      startsPage: type !== 'continuous' && type !== 'nextColumn',
    };
  });
}
