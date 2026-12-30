'use client';

import type { Editor } from '@tiptap/core';
import katex from 'katex';
import { useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Choice } from './Choice';
import { FormDialog } from './FormDialog';
import { insertAfterSelection } from '../../extensions/insertion';

/** `|` marks where the cursor lands. */
const SNIPPETS = [
  { label: 'Fraction', latex: '\\frac{|}{}' },
  { label: 'Root', latex: '\\sqrt{|}' },
  { label: 'Power', latex: '^{|}' },
  { label: 'Subscript', latex: '_{|}' },
  { label: 'Sum', latex: '\\sum_{i=1}^{n} |' },
  { label: 'Integral', latex: '\\int_{a}^{b} |' },
  { label: 'Matrix', latex: '\\begin{bmatrix} | & \\\\ & \\end{bmatrix}' },
];

const PLACEMENTS = [
  { value: 'inline', label: 'In the text' },
  { value: 'block', label: 'On its own line' },
] as const;

interface MathDialogProps {
  editor: Editor;
  onClose: () => void;
  /** Position of the formula being edited. */
  pos?: number;
  initialLatex?: string;
  initialDisplay?: boolean;
}

export function MathDialog({
  editor,
  onClose,
  pos,
  initialLatex = '',
  initialDisplay = false,
}: MathDialogProps) {
  const [latex, setLatex] = useState(initialLatex);
  const [display, setDisplay] = useState(initialDisplay);
  const [showEmptyError, setShowEmptyError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isEditing = pos !== undefined;
  const source = latex.trim();
  const preview = renderPreview(source, display);

  const insertSnippet = (snippet: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { selectionStart, selectionEnd } = textarea;
    const selected = latex.slice(selectionStart, selectionEnd);
    const [before, after] = snippet.split('|');
    textarea.focus();
    textarea.setRangeText(before + selected + after, selectionStart, selectionEnd);
    const caret = selectionStart + before.length + selected.length;
    textarea.setSelectionRange(caret, caret);
    setLatex(textarea.value);
  };

  const submit = () => {
    if (!source) {
      setShowEmptyError(true);
      return;
    }
    if (preview.error) return;
    const done = isEditing
      ? updateFormula(editor, pos, source, display)
      : insertFormula(editor, source, display);
    if (done) onClose();
    else if (isEditing) setError('This formula is no longer in the document.');
    else setError('A formula cannot be placed here. Close this and move the cursor to normal text.');
  };

  const remove = () => {
    editor.chain().focus().command(({ tr }) => {
      const node = tr.doc.nodeAt(pos!);
      if (node && isFormula(node.type.name)) tr.delete(pos!, pos! + node.nodeSize);
      return true;
    }).run();
    onClose();
  };

  return (
    <FormDialog
      title={isEditing ? 'Edit formula' : 'Insert formula'}
      submitLabel={isEditing ? 'Save' : 'Insert formula'}
      onSubmit={submit}
      onClose={onClose}
      error={error}
      secondaryAction={
        isEditing && (
          <Button variant="ghost" onClick={remove}>
            Remove formula
          </Button>
        )
      }
    >
      <Field
        label="Formula (LaTeX)"
        hint="Enter to finish, Shift+Enter for a new line."
        error={preview.error ?? (showEmptyError && !source ? 'Enter a formula.' : null)}
      >
        {(control) => (
          <textarea
            {...control}
            ref={textareaRef}
            data-autofocus
            className="aie-input aie-input--code"
            rows={3}
            spellCheck={false}
            autoCapitalize="none"
            placeholder="E = mc^2"
            value={latex}
            onChange={(event) => setLatex(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
          />
        )}
      </Field>
      <div className="aie-snippets" role="group" aria-label="Insert into formula">
        {SNIPPETS.map((snippet) => (
          <Button key={snippet.label} size="sm" onClick={() => insertSnippet(snippet.latex)}>
            {snippet.label}
          </Button>
        ))}
      </div>
      <div className="aie-math-preview" role="group" aria-label="Preview">
        {preview.html ? (
          // KaTeX escapes its input, and `trust: false` blocks links and raw HTML.
          <div dangerouslySetInnerHTML={{ __html: preview.html }} />
        ) : (
          <span className="aie-math-preview__empty">
            {preview.error ? 'Fix the formula to see it here' : 'The formula appears here'}
          </span>
        )}
      </div>
      <Choice
        legend="Placement"
        value={display ? 'block' : 'inline'}
        options={PLACEMENTS}
        onChange={(value) => setDisplay(value === 'block')}
      />
    </FormDialog>
  );
}

function renderPreview(latex: string, displayMode: boolean): { html?: string; error?: string } {
  if (!latex) return {};
  try {
    return {
      html: katex.renderToString(latex, {
        displayMode,
        throwOnError: true,
        strict: 'ignore',
        trust: false,
      }),
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { error: message.replace(/^KaTeX parse error: /, '') };
  }
}

function isFormula(type: string): boolean {
  return type === 'inlineMath' || type === 'blockMath';
}

function insertFormula(editor: Editor, latex: string, display: boolean): boolean {
  const { $to } = editor.state.selection;
  const { inlineMath } = editor.schema.nodes;
  if (!display && $to.parent.inlineContent && !$to.parent.type.contentMatch.matchType(inlineMath)) {
    return false;
  }
  return insertAfterSelection(editor, display ? 'block' : 'inline')
    .insertContent({ type: display ? 'blockMath' : 'inlineMath', attrs: { latex } })
    .run();
}

function updateFormula(editor: Editor, pos: number, latex: string, display: boolean): boolean {
  const type = editor.state.doc.nodeAt(pos)?.type.name;
  if (!type || !isFormula(type)) return false;
  const chain = editor.chain().focus();
  if (type === 'blockMath') {
    if (display) return chain.updateBlockMath({ pos, latex }).run();
    const paragraph = { type: 'paragraph', content: [{ type: 'inlineMath', attrs: { latex } }] };
    return chain.insertContentAt({ from: pos, to: pos + 1 }, paragraph).run();
  }
  if (!display) return chain.updateInlineMath({ pos, latex }).run();
  return chain.deleteInlineMath({ pos }).insertBlockMath({ pos, latex }).run();
}
