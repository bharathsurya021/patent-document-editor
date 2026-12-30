/** Named styles, and what they mean for the editor's block types. */
import type { FontStyle } from '../../fonts';
import { resolveFont, ThemeFonts, type FontSettings } from './fonts';
import { attr, child, children, childVal, flag, isOn, path, toInt } from './xml';

interface Style {
  id: string;
  type: string;
  name: string;
  basedOn: string | null;
  element: Element;
}

/** Properties that flip when both the paragraph and character style set them. */
export type Toggle = 'b' | 'i' | 'strike' | 'dstrike' | 'vanish';

export type BlockRole = 'title' | 'heading' | 'quote' | 'caption' | 'code' | 'listText' | 'body';

export interface ParagraphStyle {
  /** Nearest style first, then the ones it is based on. */
  chain: readonly Style[];
  role: BlockRole;
  /** 1-9 when the role is `heading`. */
  level: number;
}

const HEADING_NAME = /^(?:heading|überschrift|titre|título|titulo|titolo|kop|rubrik|overskrift|otsikko|nagłówek|заголовок|标题|見出し)\s*([1-9])$/i;
const CODE_NAME = /\bcode\b|preformatted|verbatim|source\s?code|listing|macro text/i;
const QUOTE_NAME = /\bquote\b|block\s?text|quotations?|blockquote/i;

export class Styles {
  private readonly byId = new Map<string, Style>();
  private readonly defaults = new Map<string, string>();
  private readonly resolved = new Map<string, ParagraphStyle>();
  private readonly docDefaults: Element | undefined;
  private readonly fonts: ThemeFonts;
  private readonly fontCache = new Map<Style, FontSettings>();

  constructor(root: Element | null, theme: Element | null = null) {
    this.fonts = new ThemeFonts(theme);
    this.docDefaults = child(root, 'docDefaults');
    for (const element of children(root)) {
      const id = attr(element, 'styleId');
      if (element.localName !== 'style' || !id) continue;
      const type = attr(element, 'type') ?? 'paragraph';
      this.byId.set(id, { id, type, name: childVal(element, 'name') ?? id, basedOn: childVal(element, 'basedOn'), element });
      if (['1', 'true', 'on'].includes(attr(element, 'default') ?? '')) this.defaults.set(type, id);
    }
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  chain(id: string | null | undefined, type: string): readonly Style[] {
    const chain: Style[] = [];
    let style = this.byId.get(id ?? '') ?? this.byId.get(this.defaults.get(type) ?? '');
    while (style && !chain.includes(style)) {
      chain.push(style);
      style = this.byId.get(style.basedOn ?? '');
    }
    return chain;
  }

  paragraph(id: string | null): ParagraphStyle {
    const key = id ?? '';
    let style = this.resolved.get(key);
    if (!style) {
      const chain = this.chain(id, 'paragraph');
      style = { chain, ...roleOf(chain) };
      this.resolved.set(key, style);
    }
    return style;
  }

  /** The nearest paragraph property in the chain, then the document's default. */
  paragraphProperty(chain: readonly Style[], name: string): Element | undefined {
    return nearest(chain, 'pPr', name) ?? child(path(this.docDefaults, 'pPrDefault', 'pPr'), name);
  }

  runProperty(chain: readonly Style[], name: string): Element | undefined {
    return nearest(chain, 'rPr', name);
  }

  toggle(chain: readonly Style[], name: Toggle): boolean {
    const property = nearest(chain, 'rPr', name);
    return property ? isOn(property) : false;
  }

  defaultToggle(name: Toggle): boolean {
    return flag(path(this.docDefaults, 'rPrDefault', 'rPr'), name) ?? false;
  }

  /** The font a run is shown in: its own settings, its character style, the paragraph's style, the defaults. */
  font(props: Element | undefined, character: readonly Style[], paragraph: readonly Style[]): FontStyle {
    return resolveFont([
      this.fonts.settings(props),
      ...[...character, ...paragraph].map((style) => this.styleFont(style)),
      this.fonts.settings(path(this.docDefaults, 'rPrDefault', 'rPr')),
    ]);
  }

  private styleFont(style: Style): FontSettings {
    let font = this.fontCache.get(style);
    if (!font) {
      font = this.fonts.settings(child(style.element, 'rPr'));
      this.fontCache.set(style, font);
    }
    return font;
  }

  isCode(chain: readonly Style[]): boolean {
    return chain.some((style) => CODE_NAME.test(style.name));
  }

  /** The numbering behind a list style, for `numStyleLink`. */
  listStyleNumId(id: string): string | null {
    return childVal(path(this.byId.get(id)?.element, 'pPr', 'numPr'), 'numId');
  }

  /** Whether a table style sets its first row apart, as header rows are. */
  hasDistinctFirstRow(id: string | null): boolean {
    return this.chain(id, 'table').some((style) =>
      children(style.element).some(
        (node) => node.localName === 'tblStylePr' && attr(node, 'type') === 'firstRow' && node.childElementCount > 0,
      ),
    );
  }
}

function nearest(chain: readonly Style[], group: 'pPr' | 'rPr', name: string): Element | undefined {
  for (const style of chain) {
    const property = child(child(style.element, group), name);
    if (property) return property;
  }
  return undefined;
}

function roleOf(chain: readonly Style[]): { role: BlockRole; level: number } {
  for (const { name, element } of chain) {
    // An outline level decides first: "TOC Heading" is based on Heading 1 but opts out.
    const outline = toInt(childVal(child(element, 'pPr'), 'outlineLvl'));
    if (outline !== null) return outline < 9 ? { role: 'heading', level: outline + 1 } : { role: 'body', level: 0 };
    const heading = HEADING_NAME.exec(name);
    if (heading) return { role: 'heading', level: Number(heading[1]) };
    if (/^title$/i.test(name)) return { role: 'title', level: 1 };
    if (/^caption$/i.test(name)) return { role: 'caption', level: 0 };
    if (CODE_NAME.test(name)) return { role: 'code', level: 0 };
    if (QUOTE_NAME.test(name)) return { role: 'quote', level: 0 };
    if (/^list\b/i.test(name)) return { role: 'listText', level: 0 };
  }
  return { role: 'body', level: 0 };
}
