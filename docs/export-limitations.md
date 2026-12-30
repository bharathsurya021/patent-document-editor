# Export limitations

Anything marked "warns" is also reported in `ExportResult.warnings`.

## Both formats

- Pages are A4 with one-inch margins; there is no page-setup option.
- Remote images need CORS permission from their server. Blocked, unreachable or damaged images become `[Image: alt]` (warns).
- GIFs export their first frame. SVG, WebP and other formats are converted to PNG.
- Links other than http, https, mailto and tel, including relative links, become plain text (warns).
- Automatic equation numbers (`equation`, `align`) are omitted; `\tag` is kept, next to the formula rather than at the margin.
- MathJax parses the exported formulas while the editor uses KaTeX. LaTeX that MathJax rejects is exported as source text (warns).
- An item that does not start with a paragraph or heading gets an empty numbered line above its content.

## Word

- Zero padding is native up to five digits. For wider padding the extra zeros are fixed text, so a number added past 99999 in Word has one digit too many.
- Letters beyond 780, Roman numerals beyond 3999, and 0 in either style have no Word format. The labels are right, but a separate Word list starts there (warns).
- A list that continues another in a different format has the right numbers but is not linked to it (warns).
- Where a label has `%` directly before a digit, an invisible character is added after the `%` (warns).
- Applications that do not know Word's zero-padded formats show plain decimals.
- Ruled arrays and unusual enclosures become pictures (warns).
- Nested quotes show only the innermost bar, and the bar can break between different kinds of content.
- Word ignores page breaks inside table cells.
- Fonts are not embedded. A computer without the document's fonts, Consolas (code) or Cambria Math (formulas) shows others.

## PDF

- Office fonts cannot be embedded, so free fonts with the same letter widths stand in: Arimo for Arial, Tinos for
  Times New Roman, Carlito for Calibri, Caladea for Cambria, Gelasio for Georgia and Cousine for Courier New. Any other
  font is replaced by the most similar of these, and lines may break differently (warns). Code is always set in Courier.
- The fonts are downloaded at the first PDF export that uses them: 0.1 to 1 MB per style, before compression.
- The fonts cover Latin, Greek and Cyrillic; a character missing from one is taken from Roboto. Common arrows and math symbols are drawn as vectors, so they cannot be searched or copied. Other scripts and emoji appear as empty boxes (warns).
- Formulas are vector drawings: they cannot be searched or copied, and a link on one is lost.
- An inline formula wider than the line is shrunk to fit; it does not wrap.
- The file is not tagged for accessibility, so image alt text is not included.
- Table rows can split across pages.
- Documents with inline formulas or drawn symbols are laid out twice. A 50-page test took about one second.
- Inline formulas rely on pdfmake's internal page layout (`_pdfMakePages`). Re-run the export tests when upgrading pdfmake.
