/** Characters that Word stores as positions in a symbol font. */

const range = (from: number, characters: string): [number, string][] =>
  [...characters].map((character, i) => [from + i, character]);

const SYMBOL = new Map<number, string>([
  ...range(0x41, 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'),
  ...range(0x61, 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'),
  ...range(0xa1, 'ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…'),
  ...range(0xc0, 'ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊'),
  [0x22, '∀'], [0x24, '∃'], [0x27, '∋'], [0x2d, '−'], [0x40, '≅'], [0x5c, '∴'], [0x5e, '⊥'], [0x7e, '∼'],
  [0xe5, '∑'], [0xf2, '∫'],
]);

const WINGDINGS = new Map<number, string>([
  [0x6c, '●'], [0x6e, '■'], [0x6f, '□'], [0x71, '❑'], [0x75, '◆'], [0x76, '❖'], [0x9f, '•'], [0xa7, '▪'],
  [0xa8, '◻'], [0xd8, '➢'], [0xdf, '←'], [0xe0, '→'], [0xe1, '↑'], [0xe2, '↓'], [0xe8, '➔'], [0xf0, '⇨'],
  [0xfb, '✗'], [0xfc, '✓'], [0xfd, '☒'], [0xfe, '☑'], [0x4a, '☺'],
]);

export function symbolCharacter(code: number, font: string): string {
  const table = /wingdings/i.test(font) ? WINGDINGS : /symbol/i.test(font) ? SYMBOL : null;
  // Symbol fonts are addressed through a private range as well as directly.
  const position = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  const mapped = table?.get(position);
  if (mapped) return mapped;
  if (table && position >= 0x80) return '□';
  return position > 0x1f && position <= 0x10ffff && !(position >= 0xd800 && position <= 0xdfff)
    ? String.fromCodePoint(position)
    : '';
}

/** Replaces private-range characters typed in a symbol font. */
export function decodeSymbols(text: string, font: string): string {
  return text.replace(/[\uF020-\uF0FF]/g, (character) => symbolCharacter(character.charCodeAt(0), font || 'Symbol'));
}
