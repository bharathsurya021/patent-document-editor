/** Text transforms for the mock provider: crude, deterministic, and safe for inline markdown. */

const PROTECTED = /`[^`]*`|\$[^$]+\$|\[[^\]]*\]\([^)]*\)/g;
const PLACEHOLDER = /\uE000(\d+)\uE001/g;
const SENTENCE_BREAK = /(?<=[.!?])\s+/;

const FILLER = /\b(very|really|just|quite|basically|actually|simply|essentially|literally|perhaps),?\s+(\w)/gi;

const PHRASES: [RegExp, string][] = [
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bat this point in time\b/gi, 'now'],
  [/\ba number of\b/gi, 'several'],
  [/\bprior to\b/gi, 'before'],
  [/\bwith regard to\b/gi, 'about'],
  [/\butili[sz]e\b/gi, 'use'],
  [/\bleverage\b/gi, 'use'],
  [/\bfacilitate\b/gi, 'help'],
  [/\bcommence\b/gi, 'start'],
  [/\bsubsequently\b/gi, 'then'],
  [/\bapproximately\b/gi, 'about'],
  [/\bnumerous\b/gi, 'many'],
  [/\bhowever\b/gi, 'but'],
];

/** Hides code, math and links while `transform` runs, so it cannot alter them. */
function outsideProtected(text: string, transform: (masked: string) => string): string {
  const saved: string[] = [];
  const masked = text.replace(PROTECTED, (match) => `\uE000${saved.push(match) - 1}\uE001`);
  return transform(masked).replace(PLACEHOLDER, (_, index: string) => saved[Number(index)] ?? '');
}

/** True when cutting `text` here leaves no mark open. */
function isBalanced(text: string): boolean {
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  return (
    count(/\*\*/g) % 2 === 0 &&
    count(/\*/g) % 2 === 0 &&
    count(/~~/g) % 2 === 0 &&
    count(/<(u|sup|sub)>/g) === count(/<\/(u|sup|sub)>/g)
  );
}

const matchCase = (source: string, text: string) =>
  /^[A-Z]/.test(source) ? text.charAt(0).toUpperCase() + text.slice(1) : text;

function dropFiller(text: string): string {
  let result = text;
  for (let previous = ''; previous !== result; ) {
    previous = result;
    result = result.replace(FILLER, (_, filler: string, next: string) => matchCase(filler, next));
  }
  return result;
}

function dropLastSentence(text: string): string {
  const sentences = text.split(SENTENCE_BREAK);
  const kept = sentences.slice(0, -1).join(' ');
  return sentences.length > 1 && isBalanced(kept) ? kept : text;
}

function dropLastWords(text: string): string {
  const words = text.split(' ');
  for (let count = Math.ceil(words.length * 0.7); count > 0 && count < words.length; count -= 1) {
    const kept = words.slice(0, count).join(' ').replace(/[,;:]$/, '');
    if (isBalanced(kept)) return kept + (/[.!?]$/.exec(text)?.[0] ?? '');
  }
  return text;
}

export function shorten(text: string): string {
  return outsideProtected(text, (masked) => {
    const result = dropLastSentence(dropFiller(masked));
    return result === masked ? dropLastWords(masked) : result;
  });
}

export function clarify(text: string): string {
  return outsideProtected(text, (masked) =>
    PHRASES.reduce((result, [pattern, plain]) => result.replace(pattern, (match) => matchCase(match, plain)), masked),
  );
}

export function appendSentence(text: string, sentence: string): string {
  const trimmed = text.trimEnd();
  const stop = trimmed && !/[.!?:](\*{1,3}|~~|<\/(u|sup|sub)>)*$/.test(trimmed) ? '.' : '';
  return `${trimmed}${stop} ${sentence}`.trimStart();
}
