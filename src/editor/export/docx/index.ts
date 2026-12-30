import { AlignmentType, Document, Footer, PageNumber, Packer, Paragraph, TextRun } from 'docx';
import JSZip from 'jszip';
import { documentFont } from '../../fonts';
import { loadImages } from '../shared/images';
import { children, type Node } from '../shared/nodes';
import type { Warnings } from '../shared/warnings';
import { cleanText } from '../shared/xml';
import { BlockBuilder } from './blocks';
import { Formulas } from './math';
import { applyZeroPadding, NumberingPlan } from './numbering';
import { COLORS, stylesFor } from './styles';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** A4 with one-inch margins, in twips. */
const PAGE = { width: 11_906, height: 16_838, margin: 1440 };

/** Builds the Word file. `doc` must be a private copy of the document. */
export async function buildDocx(title: string, doc: Node, warnings: Warnings): Promise<Uint8Array> {
  const font = documentFont(doc.attrs);
  const [images, formulas] = await Promise.all([loadImages(doc, warnings), Formulas.prepare(doc, warnings)]);
  const numbering = new NumberingPlan(doc, warnings);
  const content = new BlockBuilder({ numbering, formulas, images, warnings, size: font.size }).blocks(children(doc), {
    left: 0,
    width: PAGE.width - 2 * PAGE.margin,
    listDepth: 0,
    isList: false,
    isHeader: false,
    inTable: false,
  });

  const file = new Document({
    title: cleanText(title),
    creator: '',
    lastModifiedBy: '',
    styles: stylesFor(font),
    numbering: numbering.options(),
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height },
            margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin },
          },
        },
        footers: { default: pageNumberFooter() },
        children: content.length ? content : [new Paragraph({})],
      },
    ],
  });

  const zip = await JSZip.loadAsync(await Packer.toArrayBuffer(file));
  const numberingXml = await zip.file('word/numbering.xml')?.async('string');
  if (numberingXml) zip.file('word/numbering.xml', applyZeroPadding(numberingXml));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function pageNumberFooter(): Footer {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: COLORS.muted })],
      }),
    ],
  });
}
