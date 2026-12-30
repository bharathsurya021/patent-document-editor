import type { Images } from './images';
import type { Notes } from './inline';
import type { ItemLabels } from './lists';
import type { Numbering } from './numbering';
import type { Styles } from './styles';
import type { Warnings } from './warnings';

/** Everything the converters share during one import. */
export interface ImportContext {
  styles: Styles;
  numbering: Numbering;
  warnings: Warnings;
  images: Images;
  notes: Notes;
  /** Word's label for each numbered list item. */
  labels: ItemLabels;
  /** Written by this editor, whose layout habits are known exactly. */
  isOwnExport: boolean;
}
