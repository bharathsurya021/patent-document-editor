import { loadImages, type ImageMap } from '../shared/images';
import type { Node } from '../shared/nodes';
import { cleanText } from '../shared/xml';
import type { Warnings } from '../shared/warnings';
import { BlockBuilder, imageKey } from './blocks';
import { BODY_FONT, fontContainers, Fonts } from './fonts';
import { pdfMake } from './library';
import { Overlays } from './overlays';
import { BODY, COLORS, PAGE } from './theme';

/** Builds the PDF. `doc` must be a private copy of the document. */
export async function buildPdf(title: string, doc: Node, warnings: Warnings): Promise<Uint8Array> {
  const images = await loadImages(doc, warnings);
  const fonts = new Fonts();
  const renderer = createRenderer();

  // pdfmake modifies the definition it is given, so each layout needs a new one.
  const first = definePdf(title, doc, { images, fonts, warnings });
  fonts.report(warnings);
  const layout = renderer.createPdf(first.definition);
  if (first.overlays.isEmpty) return layout.getBuffer();

  const drawings = first.overlays.locate(await layout.getStream());
  const second = definePdf(title, doc, { images, fonts, warnings }, drawings);
  return renderer.createPdf(second.definition).getBuffer();
}

/** A private pdfmake instance: the host may be using the shared one. */
function createRenderer() {
  const renderer = new pdfMake.constructor();
  for (const container of fontContainers) renderer.addFontContainer(container);
  // Everything is embedded beforehand; the library has no reason to load anything.
  renderer.setUrlAccessPolicy(() => false);
  renderer.localAccessPolicy = () => true;
  return renderer;
}

interface Resources {
  images: ImageMap;
  fonts: Fonts;
  warnings: Warnings;
}

interface Definition {
  /** A pdfmake document definition. */
  definition: object;
  overlays: Overlays;
}

export function definePdf(title: string, doc: Node, resources: Resources, drawings: object[][] = []): Definition {
  const overlays = new Overlays(resources.fonts);
  const content = new BlockBuilder({ ...resources, overlays }, doc).build();
  const definition = {
    pageSize: { width: PAGE.width, height: PAGE.height },
    pageMargins: PAGE.margin,
    info: { title: cleanText(title) },
    displayTitle: true,
    defaultStyle: {
      font: BODY_FONT,
      fontSize: BODY.size,
      lineHeight: BODY.lineHeight,
      lineHeightMode: 'css',
      color: COLORS.text,
      // Roboto's fi and ffi ligatures lose letters when text is searched, copied or read aloud.
      fontFeatures: { liga: false },
    },
    images: Object.fromEntries(
      [...resources.images].map(([src, { data, type }]) => [
        imageKey(src, resources.images),
        `data:image/${type === 'jpg' ? 'jpeg' : 'png'};base64,${toBase64(data)}`,
      ]),
    ),
    content: content.length ? content : [{ text: '' }],
    footer: (page: number) => ({
      stack: [
        { text: String(page), alignment: 'center', fontSize: 9, color: COLORS.muted, margin: [0, 28, 0, 0] },
        ...(drawings[page - 1] ?? []),
      ],
    }),
  };
  return { definition, overlays };
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
