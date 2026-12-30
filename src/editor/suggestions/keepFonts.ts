/** AI text carries no fonts, so changed text takes over the font of what it replaces. */
import { Fragment, type Mark, type Node as PMNode } from '@tiptap/pm/model';
import { FONT_MARK } from '../fonts';
import { applyHunks, diffInline } from './diff';

const fontOf = (node: PMNode | null | undefined): Mark | undefined =>
  node?.marks.find((mark) => mark.type.name === FONT_MARK);

function withFont(content: Fragment, font: Mark | undefined): Fragment {
  const nodes: PMNode[] = [];
  content.forEach((node) => {
    const bare = node.marks.filter((mark) => mark.type.name !== FONT_MARK);
    nodes.push(node.mark(font ? font.addToSet(bare) : bare));
  });
  return Fragment.fromArray(nodes);
}

/** `before` changed into `after`, with the fonts of `before`. */
export function rewriteKeepingFonts(before: Fragment, after: Fragment): Fragment {
  const hunks = diffInline(withFont(before, undefined), after);
  return applyHunks(
    before,
    hunks.map((hunk) => ({ ...hunk, insert: withFont(hunk.insert, fontAt(before, hunk.from)) })),
  );
}

/** The font of the text that starts at `offset`, or of the last text. */
function fontAt(content: Fragment, offset: number): Mark | undefined {
  let found: PMNode | undefined;
  content.forEach((node, start) => {
    if (!found || start <= offset) found = node;
  });
  return fontOf(found);
}

/** For a new paragraph after `block`: its font, if all of its text shares one. */
export function followFont(content: Fragment, block: PMNode): Fragment {
  const font = fontOf(block.firstChild);
  const isUniform = font && block.children.every((node) => fontOf(node)?.eq(font));
  return isUniform ? withFont(content, font) : content;
}
