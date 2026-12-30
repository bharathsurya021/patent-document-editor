/**
 * Free fonts with the letter widths of the usual office fonts, so that lines
 * break as they do in Word. `scripts/build-fonts.mjs` writes the data.
 */
export type FamilyName = 'Arimo' | 'Tinos' | 'Carlito' | 'Caladea' | 'Gelasio' | 'Cousine';
export type FontStyleName = 'regular' | 'bold' | 'italic' | 'bold-italic';

const EXACT = new Map<string, FamilyName>([
  ['arial', 'Arimo'],
  ['arimo', 'Arimo'],
  ['helvetica', 'Arimo'],
  ['liberation sans', 'Arimo'],
  ['times new roman', 'Tinos'],
  ['times', 'Tinos'],
  ['tinos', 'Tinos'],
  ['liberation serif', 'Tinos'],
  ['calibri', 'Carlito'],
  ['carlito', 'Carlito'],
  ['cambria', 'Caladea'],
  ['caladea', 'Caladea'],
  ['georgia', 'Gelasio'],
  ['gelasio', 'Gelasio'],
  ['courier new', 'Cousine'],
  ['cousine', 'Cousine'],
  ['liberation mono', 'Cousine'],
]);

const MONOSPACE = /mono|courier|consol|\bcode\b|menlo|monaco|terminal|typewriter|fixed/i;
const NARROW_SANS = /aptos|candara|corbel|calibri|lato|carlito/i;
const SANS =
  /sans|arial|helvet|verdana|tahoma|segoe|trebuchet|roboto|gothic|franklin|gill|futura|inter\b|univers|frutiger|myriad|optima|geneva|montserrat|poppins|ubuntu|grotesk|bahnschrift|impact|dejavu(?! serif)/i;

export function hasExactMatch(name: string): boolean {
  return EXACT.has(name.toLowerCase());
}

/** The embedded family for a font name: the exact counterpart, or the most similar one. */
export function matchFamily(name: string): FamilyName {
  const exact = EXACT.get(name.toLowerCase());
  if (exact) return exact;
  if (MONOSPACE.test(name)) return 'Cousine';
  if (NARROW_SANS.test(name)) return 'Carlito';
  return SANS.test(name) ? 'Arimo' : 'Tinos';
}

type FontModule = Promise<{ default: { data: string } }>;

/** Spelled out because bundlers only follow literal paths. */
const FILES: Record<FamilyName, Record<FontStyleName, () => FontModule>> = {
  Arimo: {
    regular: () => import('./font-data/arimo-regular.json'),
    bold: () => import('./font-data/arimo-bold.json'),
    italic: () => import('./font-data/arimo-italic.json'),
    'bold-italic': () => import('./font-data/arimo-bold-italic.json'),
  },
  Tinos: {
    regular: () => import('./font-data/tinos-regular.json'),
    bold: () => import('./font-data/tinos-bold.json'),
    italic: () => import('./font-data/tinos-italic.json'),
    'bold-italic': () => import('./font-data/tinos-bold-italic.json'),
  },
  Carlito: {
    regular: () => import('./font-data/carlito-regular.json'),
    bold: () => import('./font-data/carlito-bold.json'),
    italic: () => import('./font-data/carlito-italic.json'),
    'bold-italic': () => import('./font-data/carlito-bold-italic.json'),
  },
  Caladea: {
    regular: () => import('./font-data/caladea-regular.json'),
    bold: () => import('./font-data/caladea-bold.json'),
    italic: () => import('./font-data/caladea-italic.json'),
    'bold-italic': () => import('./font-data/caladea-bold-italic.json'),
  },
  Gelasio: {
    regular: () => import('./font-data/gelasio-regular.json'),
    bold: () => import('./font-data/gelasio-bold.json'),
    italic: () => import('./font-data/gelasio-italic.json'),
    'bold-italic': () => import('./font-data/gelasio-bold-italic.json'),
  },
  Cousine: {
    regular: () => import('./font-data/cousine-regular.json'),
    bold: () => import('./font-data/cousine-bold.json'),
    italic: () => import('./font-data/cousine-italic.json'),
    'bold-italic': () => import('./font-data/cousine-bold-italic.json'),
  },
};

/** A TrueType file in base64. */
export async function loadFontData(family: FamilyName, style: FontStyleName): Promise<string> {
  return (await FILES[family][style]()).default.data;
}
