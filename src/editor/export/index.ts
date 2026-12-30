/**
 * Client-side export. The document never leaves the browser, and the format
 * libraries are only downloaded when the user exports.
 */
import type { ExportRequest, ExportResult, JSONContent } from '../types';
import { exportFileName } from './shared/file-name';
import { Warnings } from './shared/warnings';

export async function exportDocument(request: ExportRequest): Promise<ExportResult> {
  // A private tree: nodes are used as map keys, so none may be shared, and
  // edits made while the export runs must not affect it.
  const doc = JSON.parse(JSON.stringify(request.doc)) as JSONContent;
  const warnings = new Warnings();
  const { bytes, type } = await build(request, doc, warnings);
  return {
    blob: new Blob([bytes as BlobPart], { type }),
    fileName: exportFileName(request.title, request.format),
    warnings: warnings.list(),
  };
}

async function build(request: ExportRequest, doc: JSONContent, warnings: Warnings) {
  if (request.format === 'docx') {
    const { buildDocx, DOCX_TYPE } = await import('./docx');
    return { bytes: await buildDocx(request.title, doc, warnings), type: DOCX_TYPE };
  }
  const { buildPdf } = await import('./pdf');
  return { bytes: await buildPdf(request.title, doc, warnings), type: 'application/pdf' };
}
