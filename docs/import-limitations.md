# Word import: what is kept and what is not

`importDocx(file, { onImageUpload? })` reads `.docx` files in the browser. The file is never
uploaded; only its pictures are, one by one, if the host passes `onImageUpload`. Each kind of loss
below that says "warns" produces one plain-language message in `warnings`, however often it occurs.

## Numbering

Labels are counted the way Word counts them, including shared counters, restarts, start overrides,
skipped levels, style-linked lists and zero-padded formats such as `[0001]`.

- **Multi-level labels** (`1.2`): the label is right, but the upper level's part (`1.`) is stored as
  the list's fixed prefix and does not update when items move. Warns.
- **Formats the editor does not have** (first, 1st, one, other scripts): become 1, 2, 3. Warns.
- **Labels without a number** ("Note:"): become ordinary text at the start of the paragraph. Warns.
- **Numbered headings**: the editor has none, so the number becomes part of the heading's text. Warns.
- **Text before or after the number** is limited to 12 characters; longer text is shortened. Warns.
- **Lettered or Roman lists that start at 0** show `0` where Word shows a blank.
- **Bullets** always use the editor's own symbols.
- `continued` is set only when the editor then shows Word's number. Otherwise the list gets a fixed `start`.
- An unnumbered paragraph joins the list item whose text it lines up with. If the list has no hanging
  indent, position says nothing, so the paragraph ends the list and numbering continues after it.
- Hidden numbered paragraphs are dropped but still counted, as Word's own numbering reports.

## Text and layout

- Colours and highlighting are dropped. Warns.
- The most common font and size of the running text become the document's font. Text that looks
  different, including headings, keeps its own. In files this editor exported, the Normal style decides.
- Fonts and sizes set by a table style, and separate fonts for East Asian or right-to-left text, are not read.
- Symbol fonts such as Wingdings become ordinary characters in the surrounding font.
- Headings 5 to 9 become level 4 (warns). The Title style becomes level 1.
- First-line indents, tab stops, line spacing, columns and page setup are dropped. Indentation is
  rounded to steps of half an inch.
- Text with code formatting loses other marks, because the editor's code mark excludes them.
- Quotes are recognised by style or by a lone left border. Nested quotes become one level, and a
  table, code block or rule inside a quote divides it.
- Bold or italics that a heading, quote or caption style applies to all its text is left to the editor's styling.
- Page breaks inside table cells are dropped. Section breaks become page breaks.

## Tables, pictures and equations

- Merged cells, header rows, column widths and nested tables are kept. Borders, shading and cell
  alignment are not.
- PNG, JPEG, GIF, WebP and BMP pictures are kept. EMF, WMF, TIFF and SVG pictures, and pictures
  linked from outside the file, become `[Image: description]`. Warns.
- Cropped pictures are shown whole, **including parts hidden in Word**. Warns.
- Pictures inside a line of text move to their own line (warns). Floating positions are dropped.
- A paragraph in the Caption style directly below a picture becomes its caption. Captions above a
  picture, or in another style, stay paragraphs.
- Charts, SmartArt and drawn shapes are dropped (warns). Text boxes become paragraphs (warns).
- Equations become LaTeX. One that cannot be converted, or that KaTeX cannot show, becomes plain text. Warns.
  Equations made with the old Equation Editor or MathType are pictures, usually in a format browsers cannot show.

## Everything else

- **Tracked changes** are imported as if accepted. Warns.
- **Comments, headers, footers and hidden text** are dropped. Each warns; a header or footer with only a page number does not.
- **Footnotes and endnotes** become `[1]` and `[i]`, with the notes as text after a rule at the end. Warns.
- **Fields** (dates, cross-references, tables of contents) keep the text they last showed. Warns.
- **Links** keep only `http`, `https`, `mailto` and `tel` addresses. Others, and links within the document, become text. Warns.

## Limits

Files over 25 MB, with more than 4,000 parts, unpacking to more than 200 MB (60 MB for one XML part)
or nested more than 400 levels deep are refused. So are password-protected files, `.doc` and RTF.
The limits are checked on the data as it unpacks, not on the sizes the file claims.
