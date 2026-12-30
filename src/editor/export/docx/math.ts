import { ImageRun, ImportedXmlComponent, TextRun, type ParagraphChild } from 'docx';
import { parseTex, renderTex } from '../math/tex';
import { toOmml, UnsupportedMathError } from '../math/omml';
import { decode, toPng } from '../shared/raster';
import type { RasterImage } from '../shared/images';
import { latexOf, walk, type Node } from '../shared/nodes';
import { excerpt, type Warnings } from '../shared/warnings';
import { CODE_FONT, halfPoints } from './styles';

type Formula =
  | { kind: 'omml'; xml: string }
  /** Size in em. */
  | { kind: 'picture'; image: RasterImage; width: number; height: number; descent: number }
  | { kind: 'source' };

const PX_PER_POINT = 96 / 72;

/** Every formula of the document, converted ahead of the synchronous build. */
export class Formulas {
  private readonly byKey = new Map<string, Formula>();

  static async prepare(doc: Node, warnings: Warnings): Promise<Formulas> {
    const formulas = new Formulas();
    const found: Array<[string, boolean]> = [];
    walk(doc, (node) => {
      if (node.type === 'inlineMath' || node.type === 'blockMath') {
        found.push([latexOf(node), node.type === 'blockMath']);
      }
    });
    for (const [latex, display] of found) {
      const key = keyOf(latex, display);
      if (!formulas.byKey.has(key)) formulas.byKey.set(key, await convert(latex, display, warnings));
    }
    return formulas;
  }

  /**
   * `maxWidth` is in px. `size` is what the text around it has, in pt; `ownSize`
   * is set when the formula differs from its paragraph style.
   */
  render(node: Node, display: boolean, maxWidth: number, size: number, ownSize: number | null = null): ParagraphChild {
    const latex = latexOf(node);
    const formula = this.byKey.get(keyOf(latex, display)) ?? { kind: 'source' };
    switch (formula.kind) {
      case 'omml':
        // The library types paragraph children by class but accepts any XML component.
        return ImportedXmlComponent.fromXmlString(
          ownSize ? withSize(formula.xml, halfPoints(ownSize)) : formula.xml,
        ) as unknown as ParagraphChild;
      case 'picture': {
        const scale = Math.min((ownSize ?? size) * PX_PER_POINT, maxWidth / formula.width);
        return new ImageRun({
          type: 'png',
          data: formula.image.data,
          transformation: { width: formula.width * scale, height: formula.height * scale },
          altText: { name: 'Formula', description: latex },
          run: display ? undefined : { position: `${-Math.round(formula.descent * scale * 0.75)}pt` },
        });
      }
      case 'source':
        return new TextRun({ text: latex, font: CODE_FONT, noProof: true });
    }
  }
}

/** Formula runs always carry Word properties; the size goes last, where the schema expects it. */
function withSize(xml: string, size: number): string {
  const sized = `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`;
  const font = '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>';
  return xml
    .replaceAll('</w:rPr>', sized)
    // Sum and integral signs belong to no run and take their size from here.
    .replaceAll('</m:naryPr>', `<m:ctrlPr><w:rPr>${font}${sized}</m:ctrlPr></m:naryPr>`);
}

function keyOf(latex: string, display: boolean): string {
  return `${display ? 'block' : 'inline'}:${latex}`;
}

async function convert(latex: string, display: boolean, warnings: Warnings): Promise<Formula> {
  if (!latex.trim()) return { kind: 'source' };
  try {
    return { kind: 'omml', xml: toOmml(parseTex(latex, display), display) };
  } catch (error) {
    if (!(error instanceof UnsupportedMathError)) {
      warnings.add(`Formula "${excerpt(latex)}" is not valid LaTeX and was exported as source text.`);
      return { kind: 'source' };
    }
    const picture = await drawPicture(latex, display);
    warnings.add(
      picture
        ? `Formula "${excerpt(latex)}" is not editable in Word and was exported as a picture (${error.message}).`
        : `Formula "${excerpt(latex)}" was exported as LaTeX source (${error.message}).`,
    );
    return picture ?? { kind: 'source' };
  }
}

async function drawPicture(latex: string, display: boolean): Promise<Formula | null> {
  const { svg, width, ascent, descent } = renderTex(latex, display);
  const height = ascent + descent;
  const sized = svg
    .replace(/ width="[^"]*"/, ` width="${width * 100}"`)
    .replace(/ height="[^"]*"/, ` height="${height * 100}"`);
  const decoded = await decode(new TextEncoder().encode(sized), 'image/svg+xml');
  const image = decoded && (await toPng(decoded, false));
  return image ? { kind: 'picture', image, width, height, descent } : null;
}
