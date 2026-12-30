# Document model

Documents are Tiptap/ProseMirror JSON (`JSONContent`), rooted at `{ "type": "doc", "content": [...] }`.
Hosts store this JSON as is. The shapes below are the persistence and export contract.

## Block nodes

| Type | Attributes | Content |
|---|---|---|
| `paragraph` | `textAlign: 'left'\|'center'\|'right'\|'justify'\|null`, `indent: 0-8` | inline |
| `heading` | `level: 1-4`, `textAlign`, `indent` | inline |
| `blockquote` | none | blocks |
| `codeBlock` | `language: string\|null` | plain text (`\n` for lines) |
| `bulletList` | none | `listItem+` |
| `orderedList` | see Numbering | `listItem+` |
| `listItem` | none | `paragraph` then any blocks (including nested lists) |
| `table` | none | `tableRow+` |
| `tableRow` | none | `tableHeader` or `tableCell` |
| `tableHeader`, `tableCell` | `colspan`, `rowspan`, `colwidth: number[]\|null` (CSS px per spanned column) | blocks |
| `figure` | `src`, `alt: string`, `width: 10-100` (percent of the text width) | inline caption, may be empty |
| `blockMath` | `latex` | leaf |
| `horizontalRule` | none | leaf |
| `pageBreak` | none | leaf |

## Inline nodes

`text` (with marks), `hardBreak`, and `inlineMath` (`latex`, leaf).

## Marks

`bold`, `italic`, `underline`, `strike`, `superscript`, `subscript`, `code`, and `link` (`href`).
`superscript` and `subscript` exclude each other.

Fonts: `doc` has `fontFamily` and `fontSize` (points, default Times New Roman 12). Heading and caption
sizes are in proportion to it. Text that differs carries a `textStyle` mark with `fontFamily` and
`fontSize`, each `null` when it is the block's own. [`src/editor/fonts.ts`](../src/editor/fonts.ts)
holds the rules for the canvas, the exporters and Word import.

## Numbering

`orderedList` attributes: `start`, `numStyle` (`auto`, `decimal`, `lower-alpha`, `upper-alpha`,
`lower-roman`, `upper-roman`), `prefix`, `suffix`, `pad`, `continued`.

Labels are never stored in the document. `resolveLists` in
[`src/editor/numbering/numbering.ts`](../src/editor/numbering/numbering.ts) computes them for the
canvas and both exporters. `[0001]` is `{ prefix: '[', suffix: ']', pad: 4, numStyle: 'decimal' }`.

A list with `continued: true` picks up from an earlier ordered list at the same nesting depth: the
last one with the same format, or else the last one of any format. Without one, it starts at `start`.
Page breaks and headings never affect numbering.

The "Numbered paragraph" style (`setNumberedParagraph`) is an ordinary top-level `orderedList` in the
`[0001]` format. Applying it continues the sequence already in the document. Across several selected
blocks it leaves out headings, empty paragraphs, tables, other lists and lines ending in an equation
number such as `Equation (1)`. Numbers typed as `[0001]` are replaced.

## Suggestions

Pending AI suggestions are **not** part of the document JSON. They travel beside it in
`EditorSnapshot.suggestions`, so the JSON is always the accepted state. Positions (`from`, `to`)
refer to the document in the same snapshot; store and restore the two together.
