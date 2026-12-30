/**
 * The inline markdown dialect exchanged with AI providers (see AiContextBlock).
 * It is deliberately small so that every construct round-trips through the
 * editor schema. Backslash escapes any of the special characters.
 */
import { Fragment, type Mark, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { isSafeLink } from '../urls';

const SPECIAL = /[\\*~`$[\]<]/g;

// Outermost first, so that overlapping marks always nest the same way.
const MARK_ORDER = ['link', 'bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'code'];

const DELIMITERS: Record<string, { open: string; close: (mark: Mark) => string }> = {
  link: { open: '[', close: (mark) => `](${mark.attrs.href})` },
  bold: { open: '**', close: () => '**' },
  italic: { open: '*', close: () => '*' },
  underline: { open: '<u>', close: () => '</u>' },
  strike: { open: '~~', close: () => '~~' },
  superscript: { open: '<sup>', close: () => '</sup>' },
  subscript: { open: '<sub>', close: () => '</sub>' },
  code: { open: '`', close: () => '`' },
};

export function serializeInline(content: Fragment): string {
  let out = '';
  let open: Mark[] = [];

  const moveTo = (target: Mark[]) => {
    let shared = 0;
    while (shared < open.length && shared < target.length && open[shared].eq(target[shared])) shared += 1;
    for (let i = open.length - 1; i >= shared; i -= 1) out += DELIMITERS[open[i].type.name].close(open[i]);
    for (let i = shared; i < target.length; i += 1) out += DELIMITERS[target[i].type.name].open;
    open = target;
  };

  const marksOf = (node: PMNode) =>
    node.marks
      .filter((mark) => mark.type.name in DELIMITERS)
      .sort((a, b) => MARK_ORDER.indexOf(a.type.name) - MARK_ORDER.indexOf(b.type.name));

  content.forEach((node, _offset, index) => {
    if (node.type.name === 'hardBreak') {
      out += '\n';
      return;
    }
    if (node.type.name === 'inlineMath') {
      moveTo(marksOf(node));
      out += `$${node.attrs.latex}$`;
      return;
    }
    if (!node.isText) return;

    // Emphasis cannot start or end with a space, so keep edge spaces outside
    // delimiters unless the neighbouring node shares the marks.
    const text = node.text ?? '';
    const marks = marksOf(node);
    const isCode = marks.some((mark) => mark.type.name === 'code');
    const lead = text.length - text.trimStart().length;
    const trail = text.trim() ? text.length - text.trimEnd().length : 0;
    const next = index + 1 < content.childCount ? marksOf(content.child(index + 1)) : [];

    if (!isCode && lead) {
      moveTo(sharedPrefix(open, marks));
      out += text.slice(0, lead);
    }
    const body = text.slice(isCode ? 0 : lead, isCode || !trail ? undefined : -trail);
    if (body) {
      moveTo(marks);
      out += isCode ? body.replace(/[\\`]/g, '\\$&') : body.replace(SPECIAL, '\\$&');
    }
    if (!isCode && trail) {
      moveTo(sharedPrefix(marks, next));
      out += text.slice(-trail);
    }
  });
  moveTo([]);
  return out;
}

function sharedPrefix(a: Mark[], b: Mark[]): Mark[] {
  let i = 0;
  while (i < a.length && i < b.length && a[i].eq(b[i])) i += 1;
  return a.slice(0, i);
}

/** Parses the dialect. Unbalanced delimiters stay literal text. */
export function parseInline(source: string, schema: Schema): Fragment {
  return Fragment.fromArray(mergeText(parseRange(source, schema, [])));
}

function parseRange(source: string, schema: Schema, marks: readonly Mark[]): PMNode[] {
  const nodes: PMNode[] = [];
  let buffer = '';
  let i = 0;

  const flush = () => {
    if (buffer) nodes.push(schema.text(buffer, marks));
    buffer = '';
  };
  const withMark = (inner: string, mark: Mark | null) => {
    flush();
    nodes.push(...parseRange(inner, schema, mark ? mark.addToSet(marks) : marks));
  };

  while (i < source.length) {
    const char = source[i];

    if (char === '\\' && i + 1 < source.length && /[^\w\s]/.test(source[i + 1])) {
      buffer += source[i + 1];
      i += 2;
      continue;
    }
    if (char === '\n') {
      flush();
      nodes.push(schema.nodes.hardBreak.create());
      i += 1;
      continue;
    }

    const emphasis = matchEmphasis(source, i);
    if (emphasis) {
      withMark(source.slice(emphasis.from, emphasis.to), schema.marks[emphasis.mark].create());
      i = emphasis.end;
      continue;
    }
    if (char === '`') {
      const end = findUnescaped(source, '`', i + 1);
      if (end > i + 1) {
        flush();
        const code = source.slice(i + 1, end).replace(/\\([\\`])/g, '$1');
        nodes.push(schema.text(code, schema.marks.code.create().addToSet(marks)));
        i = end + 1;
        continue;
      }
    }
    if (char === '$') {
      const end = findUnescaped(source, '$', i + 1);
      const latex = source.slice(i + 1, end);
      // "$5 and $10" is money: math has no space inside its delimiters.
      if (end > i + 1 && latex === latex.trim() && !latex.includes('\n') && !/\d/.test(source[end + 1] ?? '')) {
        flush();
        nodes.push(schema.nodes.inlineMath.create({ latex }, null, marks));
        i = end + 1;
        continue;
      }
    }
    if (char === '[') {
      const link = matchLink(source, i);
      if (link) {
        withMark(link.label, isSafeLink(link.href) ? schema.marks.link.create({ href: link.href }) : null);
        i = link.end;
        continue;
      }
    }

    buffer += char;
    i += 1;
  }
  flush();
  return nodes;
}

const EMPHASIS = [
  { open: '**', close: '**', mark: 'bold' },
  { open: '~~', close: '~~', mark: 'strike' },
  { open: '<u>', close: '</u>', mark: 'underline' },
  { open: '<sup>', close: '</sup>', mark: 'superscript' },
  { open: '<sub>', close: '</sub>', mark: 'subscript' },
  { open: '*', close: '*', mark: 'italic' },
];

function matchEmphasis(source: string, at: number) {
  for (const { open, close, mark } of EMPHASIS) {
    if (!source.startsWith(open, at)) continue;
    const from = at + open.length;
    if (from >= source.length || /\s/.test(source[from])) return null;
    const to = findClosing(source, close, from);
    return to > from ? { from, to, end: to + close.length, mark } : null;
  }
  return null;
}

function findClosing(source: string, close: string, from: number): number {
  let i = from;
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (close === '*' && source.startsWith('**', i)) {
      // "***" closes italic and then bold (or the reverse); "**" is nested bold.
      if (source.startsWith('***', i) && !/\s/.test(source[i - 1])) {
        const inner = source.slice(from, i);
        return (inner.match(/\*\*/g)?.length ?? 0) % 2 === 1 ? i + 2 : i;
      }
      i += 2;
      continue;
    }
    if (source.startsWith(close, i) && !/\s/.test(source[i - 1])) {
      // In "**a *b***" the bold delimiter is the last two of the three stars.
      if (close === '**' && source[i + 2] === '*') return i + 1;
      return i;
    }
    i += 1;
  }
  return -1;
}

function findUnescaped(source: string, char: string, from: number): number {
  for (let i = from; i < source.length; i += 1) {
    if (source[i] === '\\') i += 1;
    else if (source[i] === char) return i;
  }
  return -1;
}

function matchLink(source: string, at: number) {
  const labelEnd = findUnescaped(source, ']', at + 1);
  if (labelEnd <= at + 1 || source[labelEnd + 1] !== '(') return null;
  let depth = 1;
  for (let i = labelEnd + 2; i < source.length; i += 1) {
    if (/\s/.test(source[i])) return null;
    if (source[i] === '(') depth += 1;
    if (source[i] === ')') depth -= 1;
    if (depth === 0) {
      return { label: source.slice(at + 1, labelEnd), href: source.slice(labelEnd + 2, i), end: i + 1 };
    }
  }
  return null;
}

function mergeText(nodes: PMNode[]): PMNode[] {
  const merged: PMNode[] = [];
  for (const node of nodes) {
    const last = merged[merged.length - 1];
    if (last?.isText && node.isText && last.sameMarkup(node)) {
      merged[merged.length - 1] = node.type.schema.text((last.text ?? '') + (node.text ?? ''), node.marks);
    } else {
      merged.push(node);
    }
  }
  return merged;
}
