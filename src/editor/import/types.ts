import type { ImageUploadResult, JSONContent } from '../types';

export interface ImportOptions {
  /** Stores a picture and returns its address. Without it pictures are embedded in the document. */
  onImageUpload?: (file: File) => Promise<ImageUploadResult>;
}

export interface ImportResult {
  doc: JSONContent;
  /** Title from the file's properties, or from a paragraph in the Title style. */
  title: string | null;
  /** Plain-language notes on content that could not be kept as it was. */
  warnings: string[];
}
