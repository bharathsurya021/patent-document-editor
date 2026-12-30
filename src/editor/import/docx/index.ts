/** Converts a .docx file to an editor document. Loaded on demand. */
import type { JSONContent } from '@tiptap/core';
import { ImportError } from '../errors';
import type { ImportOptions, ImportResult } from '../types';
import { StoryConverter } from './body';
import type { ImportContext } from './context';
import { commonFont, settleFonts } from './fonts';
import { finalizeDocument } from './finalize';
import { Images } from './images';
import { Notes } from './inline';
import { assignNumbering } from './lists';
import { Numbering } from './numbering';
import { DocxPackage, type Relationships } from './package';
import { DEFAULT_WIDTH, readSections } from './sections';
import { Styles } from './styles';
import { Warnings } from './warnings';
import { attr, child, children, damaged, descendants } from './xml';

export async function convertDocx(file: Blob, options: ImportOptions): Promise<ImportResult> {
  const zip = await DocxPackage.open(file);
  const mainPart = await findMainPart(zip);
  const root = await zip.xml(mainPart);
  const body = child(root, 'body');
  if (!root || root.localName !== 'document' || !body) throw notWord();

  const relationships = await zip.relationships(mainPart);
  const parts = new Parts(zip, relationships);
  const warnings = new Warnings();
  const styles = new Styles(await parts.xml('styles'), await parts.xml('theme'));
  const context: ImportContext = {
    styles,
    numbering: new Numbering(await parts.xml('numbering'), styles),
    warnings,
    images: new Images(zip, warnings, options.onImageUpload),
    notes: new Notes(warnings),
    labels: new WeakMap(),
    isOwnExport: styles.has('CodeBlock') && styles.has('TableText'),
  };

  const sections = readSections(body);
  const content = new StoryConverter(context, relationships).convert(body, { width: DEFAULT_WIDTH, sections });
  const normalFont = styles.font(undefined, [], styles.paragraph(null).chain);
  // Our own files name the document's font in the Normal style. Others often leave that style unused.
  const font = (context.isOwnExport ? null : commonFont(content)) ?? normalFont;
  content.push(...(await convertNotes(parts, context)));
  if (await parts.hasHeaderText()) warnings.add('headers');

  await context.images.resolve();
  const draft: JSONContent = { type: 'doc', content };
  assignNumbering(draft, context.labels);
  settleFonts(draft, font);
  const doc = finalizeDocument(draft);
  return { doc, title: (await fileTitle(zip)) ?? titleParagraph(body, context), warnings: warnings.list() };
}

function notWord(): ImportError {
  return new ImportError('This is not a Word document. Choose a .docx file.');
}

async function findMainPart(zip: DocxPackage): Promise<string> {
  const relationships = await zip.relationships('');
  const main = [...relationships.values()].find(({ type, isExternal }) => type === 'officeDocument' && !isExternal);
  const part = main?.target ?? 'word/document.xml';
  if (zip.has(part)) return part;
  if (!zip.has('[Content_Types].xml')) throw notWord();
  throw damaged();
}

/** Parts that belong to the main document, found by what they are rather than by name. */
class Parts {
  constructor(
    private readonly zip: DocxPackage,
    private readonly relationships: Relationships,
  ) {}

  name(type: string): string | null {
    const found = [...this.relationships.values()].find((part) => part.type === type && !part.isExternal);
    return found?.target ?? null;
  }

  async xml(type: string): Promise<Element | null> {
    const name = this.name(type);
    return name === null ? null : this.zip.xml(name);
  }

  relationshipsOf(part: string): Promise<Relationships> {
    return this.zip.relationships(part);
  }

  /** Page numbers alone are not worth reporting. */
  async hasHeaderText(): Promise<boolean> {
    for (const { type, target, isExternal } of this.relationships.values()) {
      if (isExternal || (type !== 'header' && type !== 'footer')) continue;
      const root = await this.zip.xml(target);
      if (descendants(root, 't').some((text) => /\p{L}/u.test(text.textContent ?? '')) || descendants(root, 'blip').length) return true;
    }
    return false;
  }
}

/** Notes move to the end, each starting with the label its reference shows. */
async function convertNotes(parts: Parts, context: ImportContext): Promise<JSONContent[]> {
  const out: JSONContent[] = [];
  for (const kind of ['footnote', 'endnote'] as const) {
    const part = parts.name(`${kind}s`);
    const root = part === null ? null : await parts.xml(`${kind}s`);
    if (part === null || !root) continue;
    const converter = new StoryConverter(context, await parts.relationshipsOf(part));
    const notes = new Map(children(root).map((note) => [attr(note, 'id'), note]));
    // Converting a note may add references, so the list is read as it grows.
    for (const { kind: found, id, label } of context.notes.references) {
      const note = notes.get(id);
      if (found !== kind || !note) continue;
      const blocks = converter.convert(note, { width: DEFAULT_WIDTH });
      const marker: JSONContent = { type: 'text', text: `${label} ` };
      const [first] = blocks;
      if (first.type === 'paragraph') first.content = [marker, ...trimStart(first.content ?? [])];
      else blocks.unshift({ type: 'paragraph', content: [marker] });
      out.push(...blocks);
    }
  }
  return out.length ? [{ type: 'horizontalRule' }, ...out] : [];
}

/** Word puts a space between a note's number and its text. */
function trimStart([first, ...rest]: JSONContent[]): JSONContent[] {
  if (first?.type !== 'text') return first ? [first, ...rest] : rest;
  const text = first.text?.trimStart();
  return text ? [{ ...first, text }, ...rest] : rest;
}

async function fileTitle(zip: DocxPackage): Promise<string | null> {
  const relationships = await zip.relationships('');
  const part = [...relationships.values()].find(({ type }) => type === 'core-properties');
  const root = part && !part.isExternal ? await zip.xml(part.target) : null;
  return child(root, 'title')?.textContent?.trim() || null;
}

function titleParagraph(body: Element, { styles }: ImportContext): string | null {
  const paragraph = descendants(body, 'p').find(
    (node) => styles.paragraph(attr(child(child(node, 'pPr'), 'pStyle'), 'val')).role === 'title',
  );
  const text = descendants(paragraph, 't').map((node) => node.textContent ?? '').join('').trim();
  return text || null;
}
