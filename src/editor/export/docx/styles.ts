import type { IStylesOptions } from 'docx';
import { captionSize, headingSize, type FontStyle } from '../../fonts';

export const CODE_FONT = 'Consolas';

export const COLORS = {
  heading: '1F2937',
  link: '1D4ED8',
  muted: '4B5563',
  rule: '9CA3AF',
  border: 'BFC5CE',
  headerFill: 'F1F3F6',
  codeFill: 'F4F5F7',
} as const;

export const STYLE = { quote: 'Quote', code: 'CodeBlock', table: 'TableText' } as const;

/** Space after a body paragraph, in twips. */
export const PARAGRAPH_GAP = 140;

/** Word counts sizes in half-points. */
export const halfPoints = (size: number) => Math.round(size * 2);

export function stylesFor({ family, size }: FontStyle): IStylesOptions {
  const heading = (level: number, before: number, after: number) => ({
    run: { size: halfPoints(headingSize(level, size)), bold: true, italics: false, color: COLORS.heading, font: family },
    paragraph: { spacing: { before, after, line: 252 }, keepNext: true, keepLines: true },
  });
  return {
    default: {
      document: {
        run: { font: family, size: halfPoints(size) },
        paragraph: { spacing: { after: PARAGRAPH_GAP, line: 276 } },
      },
      heading1: heading(1, 320, 120),
      heading2: heading(2, 280, 100),
      heading3: heading(3, 240, 80),
      heading4: heading(4, 200, 60),
      listParagraph: { paragraph: { spacing: { after: 60 } } },
      hyperlink: { run: { color: COLORS.link, underline: { type: 'single' } } },
      caption: {
        run: { size: halfPoints(captionSize(size)), italics: false, color: COLORS.muted },
        paragraph: { spacing: { before: 60, after: 200 } },
      },
    },
    paragraphStyles: [
      {
        id: STYLE.quote,
        name: 'Quote',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { color: COLORS.muted },
      },
      {
        id: STYLE.code,
        name: 'Code Block',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font: CODE_FONT, size: 19, noProof: true },
        paragraph: { spacing: { before: 160, after: 180, line: 252 } },
      },
      {
        id: STYLE.table,
        name: 'Table Text',
        basedOn: 'Normal',
        quickFormat: true,
        paragraph: { spacing: { before: 20, after: 20, line: 259 } },
      },
    ],
  };
}
