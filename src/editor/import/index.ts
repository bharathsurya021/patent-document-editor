/**
 * Word import. The file is read in the browser and never uploaded, and the
 * parser is only downloaded when the user imports something.
 */
import { ImportError } from './errors';
import type { ImportOptions, ImportResult } from './types';

export { ImportError };
export type { ImportOptions, ImportResult };

export async function importDocx(file: Blob, options: ImportOptions = {}): Promise<ImportResult> {
  const { convertDocx } = await loadConverter();
  try {
    return await convertDocx(file, options);
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('This Word file could not be read. It may be damaged; try opening and saving it in Word first.', {
      cause: error,
    });
  }
}

async function loadConverter() {
  try {
    return await import('./docx');
  } catch (error) {
    throw new ImportError('The Word importer could not be loaded. Check your connection and try again.', { cause: error });
  }
}
