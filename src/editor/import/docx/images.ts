/** Pictures: read from the file, checked by content, then uploaded or embedded. */
import type { JSONContent } from '@tiptap/core';
import type { ImageUploadResult } from '../../types';
import { isSafeImageSrc } from '../../urls';
import type { DocxPackage, Relationships } from './package';
import type { Warnings } from './warnings';
import { attr, child, descendants, flag, path, relationshipId, toInt } from './xml';

const EMU_PER_TWIP = 635;
const MIN_WIDTH = 10;
const CONCURRENCY = 4;

type Upload = (file: File) => Promise<ImageUploadResult>;

interface Pending {
  figure: JSONContent;
  /** Part name, or null when the picture is not in the file. */
  part: string | null;
}

export class Images {
  private readonly pending: Pending[] = [];

  constructor(
    private readonly file: DocxPackage,
    private readonly warnings: Warnings,
    private readonly upload: Upload | undefined,
  ) {}

  /** Figures for a modern drawing. `available` is the text width in twips. */
  fromDrawing(drawing: Element, relationships: Relationships, available: number): JSONContent[] {
    const frame = child(drawing, 'inline') ?? child(drawing, 'anchor');
    const props = child(frame, 'docPr');
    if (flag(props, 'hidden') || attr(props, 'hidden') === '1') return [];
    const alt = attr(props, 'descr') || attr(props, 'title') || '';
    const pictures = descendants(frame, 'pic', 'txbxContent').filter((node) => node.localName === 'pic');
    return pictures.map((picture) => {
      const own = path(picture, 'nvPicPr', 'cNvPr');
      const size = pictures.length > 1 ? path(picture, 'spPr', 'xfrm', 'ext') : child(frame, 'extent');
      const crop = path(picture, 'blipFill', 'srcRect');
      if (['l', 't', 'r', 'b'].some((side) => (toInt(attr(crop, side)) ?? 0) > 0)) this.warnings.add('croppedImages');
      const blip = path(picture, 'blipFill', 'blip');
      const id = relationshipId(blip, 'embed') ?? relationshipId(blip, 'link');
      const width = (toInt(attr(size, 'cx')) ?? 0) / EMU_PER_TWIP;
      return this.figure(id, relationships, alt || attr(own, 'descr') || '', width, available);
    });
  }

  /** A figure for a picture in Word's older drawing format. */
  fromShape(imageData: Element, relationships: Relationships, available: number): JSONContent {
    const shape = imageData.parentElement;
    const alt = attr(shape, 'alt') || attr(imageData, 'title') || '';
    const id = relationshipId(imageData, 'id') ?? relationshipId(imageData, 'href');
    return this.figure(id, relationships, alt, styleWidth(attr(shape, 'style')), available);
  }

  private figure(id: string | null, relationships: Relationships, alt: string, width: number, available: number): JSONContent {
    const percent = width > 0 && available > 0 ? Math.round((width / available) * 100) : 100;
    const figure: JSONContent = {
      type: 'figure',
      attrs: { src: '', alt: alt.trim(), width: Math.min(100, Math.max(MIN_WIDTH, percent)) },
    };
    const target = relationships.get(id ?? '');
    if (target?.isExternal) this.warnings.add('linkedImages');
    else if (!target) this.warnings.add('brokenImages');
    this.pending.push({ figure, part: target && !target.isExternal ? target.target : null });
    return figure;
  }

  /** Fills in every figure's address. A picture that fails becomes a line of text. */
  async resolve(): Promise<void> {
    const sources = new Map<string, Promise<ImageUploadResult | null>>();
    const queue = [...this.pending];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { figure, part } = next;
        let source: ImageUploadResult | null = null;
        if (part !== null) {
          const loading = sources.get(part) ?? this.load(part);
          sources.set(part, loading);
          source = await loading;
        }
        if (source) figure.attrs = { ...figure.attrs, src: source.src, alt: figure.attrs?.alt || source.alt || '' };
        else replaceByText(figure);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }

  private async load(part: string): Promise<ImageUploadResult | null> {
    const bytes = await this.file.bytes(part);
    const type = bytes && imageType(bytes);
    if (!type) {
      this.warnings.add('brokenImages');
      return null;
    }
    if (this.upload) {
      try {
        const name = part.split('/').pop() || 'image';
        const uploaded = await this.upload(new File([bytes as BlobPart], name, { type }));
        if (isSafeImageSrc(uploaded.src)) return uploaded;
      } catch {
        // Reported below; the picture is still worth keeping.
      }
      this.warnings.add('uploadFailed');
    }
    return { src: `data:${type};base64,${base64(bytes)}` };
  }
}

function replaceByText(figure: JSONContent): void {
  const alt = String(figure.attrs?.alt ?? '');
  const caption = figure.content ?? [];
  figure.type = 'paragraph';
  figure.attrs = {};
  figure.content = [
    { type: 'text', text: `[Image: ${alt || 'no description'}]${caption.length ? ' ' : ''}` },
    ...caption,
  ];
}

/** Identifies formats every browser shows. SVG is left out because it can carry scripts. */
function imageType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length < 16) return null;
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return ascii(0, 2) === 'BM' ? 'image/bmp' : null;
}

function base64(bytes: Uint8Array): string {
  const STEP = 0x8000;
  let binary = '';
  for (let at = 0; at < bytes.length; at += STEP) binary += String.fromCharCode(...bytes.subarray(at, at + STEP));
  return btoa(binary);
}

/** Width in twips from a CSS-like style attribute. */
function styleWidth(style: string | null): number {
  const match = /(?:^|;)\s*width:\s*([\d.]+)(pt|in|px|cm|mm)?/i.exec(style ?? '');
  const perUnit: Record<string, number> = { pt: 20, in: 1440, px: 15, cm: 567, mm: 56.7 };
  return match ? Number(match[1]) * perUnit[match[2]?.toLowerCase() ?? 'px'] : 0;
}
