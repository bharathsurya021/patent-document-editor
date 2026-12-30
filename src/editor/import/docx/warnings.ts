/** What an import could not keep. Each category is reported once, however often it occurs. */
const MESSAGES = {
  headingLevels: 'Headings below level 4 were imported as level 4.',
  headingNumbers: 'Automatic numbers on headings were kept as ordinary text and will not update.',
  labelText: 'Some automatic paragraph labels without a number were kept as ordinary text.',
  multiLevel:
    'Some lists use multi-level numbers such as "1.2". The labels look the same, but the part from the upper level will not update.',
  numberFormat: 'Some lists use a number format the editor does not have. They were changed to 1, 2, 3.',
  labelShortened: 'Some list labels were too long and were shortened.',
  trackedChanges: 'The file has tracked changes. They were imported as if accepted: insertions kept, deletions left out.',
  comments: 'Comments were not imported.',
  notes: 'Footnotes and endnotes were moved to the end of the document as ordinary text.',
  headers: 'Headers and footers were not imported.',
  textBoxes: 'Text boxes were imported as ordinary paragraphs.',
  fields: 'Automatic fields, such as cross-references, dates and tables of contents, were imported as plain text and will not update.',
  formatting: 'Fonts, text sizes, colours and highlighting were not kept.',
  scripts: 'Superscript and subscript text was imported as normal text. Check values such as "10²".',
  hidden: 'Hidden text was not imported.',
  unsafeLinks: 'Some links were removed because only web, email and phone links are supported. Their text was kept.',
  internalLinks: 'Links to places inside the document were changed to plain text.',
  inlineImages: 'Pictures placed within a line of text were moved to their own line.',
  croppedImages: 'Cropped pictures are shown in full, including the parts that were cropped away in Word.',
  linkedImages: 'Pictures stored outside the file were not downloaded. Their descriptions are shown instead.',
  brokenImages: 'Some pictures were missing, damaged or in a format browsers cannot show. Their descriptions are shown instead.',
  uploadFailed: 'Some pictures could not be uploaded and were embedded in the document instead.',
  drawings: 'Charts, diagrams and drawn shapes were not imported.',
  objects: 'Embedded objects were not imported, except for their preview pictures where possible.',
  equations: 'Some equations could not be converted and were imported as plain text.',
  externalContent: 'Content embedded from another file was not imported.',
} as const;

export type WarningKind = keyof typeof MESSAGES;

export class Warnings {
  private readonly kinds = new Set<WarningKind>();

  add(kind: WarningKind): void {
    this.kinds.add(kind);
  }

  list(): string[] {
    return [...this.kinds].map((kind) => MESSAGES[kind]);
  }
}
