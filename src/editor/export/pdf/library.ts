/** Typed access to the parts of pdfmake 0.3 the exporter uses; the package ships no types. */
// @ts-expect-error untyped module
import pdfMakeModule from 'pdfmake/build/pdfmake';
// @ts-expect-error untyped module
import robotoModule from 'pdfmake/build/fonts/Roboto';
// @ts-expect-error untyped module
import courierModule from 'pdfmake/build/standard-fonts/Courier';

interface PdfMake {
  addFontContainer(container: unknown): void;
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
  localAccessPolicy: ((path: string) => boolean) | undefined;
  createPdf(definition: object): {
    getStream(): Promise<unknown>;
    getBuffer(): Promise<Uint8Array>;
  };
}

export const pdfMake = pdfMakeModule as PdfMake & { constructor: new () => PdfMake };
export const roboto = robotoModule as { vfs: Record<string, { data: string }> };
export const courier = courierModule as unknown;
