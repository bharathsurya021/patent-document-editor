import { Fragment, type Node as PMNode } from '@tiptap/pm/model';

/** Original content `[from, to)` (offsets) is replaced by `insert`. */
export interface Hunk {
  from: number;
  to: number;
  insert: Fragment;
}

interface Token {
  key: string;
  isWord: boolean;
  node: PMNode;
  size: number;
}

const WORDS = /\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_'’]/gu;
const MAX_CELLS = 4_000_000;
/** Below this share of kept words a word diff is noise; show old and new whole. */
const MIN_KEPT = 0.3;

function tokenize(content: Fragment): Token[] {
  const tokens: Token[] = [];
  content.forEach((node) => {
    if (!node.isText) {
      tokens.push({ key: JSON.stringify(node.toJSON()), isWord: true, node, size: node.nodeSize });
      return;
    }
    const marks = JSON.stringify(node.marks.map((mark) => mark.toJSON()));
    for (const [text] of (node.text ?? '').matchAll(WORDS)) {
      const isSpace = !text.trim();
      tokens.push({
        // Formatting on spaces is invisible and does not survive markdown.
        key: isSpace ? text : `${text}\u0000${marks}`,
        isWord: !isSpace && /[\p{L}\p{N}]/u.test(text),
        node: node.type.schema.text(text, node.marks),
        size: text.length,
      });
    }
  });
  return tokens;
}

/** Word-level changes that turn `before` into `after`. */
export function diffInline(before: Fragment, after: Fragment): Hunk[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const whole: Hunk[] = [{ from: 0, to: before.size, insert: after }];
  if (!a.length || !b.length) return before.eq(after) ? [] : whole;

  let head = 0;
  while (head < a.length && head < b.length && a[head].key === b[head].key) head += 1;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail].key === b[b.length - 1 - tail].key
  ) {
    tail += 1;
  }
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  if (n === 0 && m === 0) return [];
  if (n * m > MAX_CELLS) return whole;

  const kept = longestCommon(a, b, head, n, m);
  const ops: Array<{ aFrom: number; aTo: number; bFrom: number; bTo: number }> = [];
  let ai = head;
  let bi = head;
  for (const [ka, kb] of [...kept, [head + n, head + m] as const]) {
    if (ka > ai || kb > bi) {
      const last = ops[ops.length - 1];
      // Join changes separated only by spaces or punctuation: easier to read.
      if (last && !a.slice(last.aTo, ai).some((token) => token.isWord)) {
        last.aTo = ka;
        last.bTo = kb;
      } else {
        ops.push({ aFrom: ai, aTo: ka, bFrom: bi, bTo: kb });
      }
    }
    ai = ka + 1;
    bi = kb + 1;
  }

  const removedWords = ops.reduce((sum, op) => sum + countWords(a, op.aFrom, op.aTo), 0);
  const totalWords = countWords(a, 0, a.length);
  if (totalWords > 3 && (totalWords - removedWords) / totalWords < MIN_KEPT) return whole;

  const offsets = [0];
  for (const token of a) offsets.push(offsets[offsets.length - 1] + token.size);
  return ops.map((op) => ({
    from: offsets[op.aFrom],
    to: offsets[op.aTo],
    insert: Fragment.fromArray(b.slice(op.bFrom, op.bTo).map((token) => token.node)),
  }));
}

function countWords(tokens: Token[], from: number, to: number): number {
  let count = 0;
  for (let i = from; i < to; i += 1) if (tokens[i].isWord) count += 1;
  return count;
}

function longestCommon(a: Token[], b: Token[], head: number, n: number, m: number) {
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[head + i].key === b[head + j].key
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const pairs: Array<readonly [number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[head + i].key === b[head + j].key) {
      pairs.push([head + i, head + j]);
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i += 1;
    else j += 1;
  }
  return pairs;
}

/** Applies hunks to the original, keeping untouched nodes exactly as they were. */
export function applyHunks(before: Fragment, hunks: Hunk[]): Fragment {
  let result = Fragment.empty;
  let at = 0;
  for (const hunk of hunks) {
    result = result.append(before.cut(at, hunk.from)).append(hunk.insert);
    at = hunk.to;
  }
  return result.append(before.cut(at));
}
