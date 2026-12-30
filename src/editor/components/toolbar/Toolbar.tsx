'use client';

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import {
  Bold,
  Code,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  Redo2,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
  Undo2,
} from 'lucide-react';
import { useState, type MouseEvent, type ReactNode } from 'react';
import type { EditorFeatures } from '../../types';
import { AltTextDialog } from '../dialogs/AltTextDialog';
import type { DialogRequest } from '../dialogs/Dialogs';
import { Menu } from '../ui/Menu';
import { FigureControls, TableControls, type RunCommand } from './ContextControls';
import { FontControls } from './FontControls';
import { align, ALIGNMENTS, BLOCK_STYLE_LABELS, blockStyleItems, numberingItems } from './menus';
import { ToolButton } from './ToolButton';
import { readToolbarState } from './toolbarState';
import { useLinkShortcut } from './useLinkShortcut';
import { useRovingFocus } from './useRovingFocus';
import { useSettledContext } from './useSettledContext';

export interface ToolbarProps {
  editor: Editor;
  features: EditorFeatures;
  disabled: boolean;
  onOpenDialog: (request: DialogRequest) => void;
}

export function Toolbar({ editor, features, disabled, onOpenDialog }: ToolbarProps) {
  const state = useEditorState({ editor, selector: ({ editor: current }) => readToolbarState(current) });
  const roving = useRovingFocus();
  const context = useSettledContext(editor, state.context, roving.ref);
  useLinkShortcut(editor, features.links && !disabled, () => onOpenDialog({ type: 'link' }));
  const [altOpen, setAltOpen] = useState(false);

  /**
   * Mouse users return to the text. Keyboard users stay on the button, so they
   * can press several in a row; a keyboard click has a `detail` of 0.
   */
  const run: RunCommand = (command) => (event: MouseEvent) => {
    const chain = editor.chain();
    command(event.detail > 0 ? chain.focus(null, { scrollIntoView: false }) : chain).run();
  };

  const menuContext = { editor, features, state, onOpenDialog };
  const styleItems = blockStyleItems(menuContext);

  return (
    <>
      <div
        {...roving}
        role="toolbar"
        aria-label="Formatting"
        className="aie-toolbar"
        // Pressing a control must not take the selection away from the text.
        onMouseDown={(event) => event.preventDefault()}
      >
        <div className="aie-toolbar__row">
          <Group name="History">
            <ToolButton
              label="Undo"
              shortcut="Mod+Z"
              icon={<Undo2 />}
              disabled={disabled || !state.canUndo}
              onClick={run((c) => c.undo())}
            />
            <ToolButton
              label="Redo"
              shortcut="Mod+Shift+Z"
              icon={<Redo2 />}
              disabled={disabled || !state.canRedo}
              onClick={run((c) => c.redo())}
            />
          </Group>

          {styleItems.length > 0 && (
            <Group name="Blocks">
              <Menu
                className="aie-toolbar__style"
                label={`Text style: ${BLOCK_STYLE_LABELS[state.blockStyle]}`}
                trigger={<span>{BLOCK_STYLE_LABELS[state.blockStyle]}</span>}
                items={styleItems}
                disabled={disabled}
              />
            </Group>
          )}

          {features.fonts && (
            <Group name="Font">
              <FontControls editor={editor} state={state} disabled={disabled} />
            </Group>
          )}

          <Group name="Text">
            <ToolButton
              label="Bold"
              shortcut="Mod+B"
              icon={<Bold />}
              active={state.bold}
              disabled={disabled}
              onClick={run((c) => c.toggleBold())}
            />
            <ToolButton
              label="Italic"
              shortcut="Mod+I"
              icon={<Italic />}
              active={state.italic}
              disabled={disabled}
              onClick={run((c) => c.toggleItalic())}
            />
            <ToolButton
              label="Underline"
              shortcut="Mod+U"
              icon={<Underline />}
              active={state.underline}
              disabled={disabled}
              onClick={run((c) => c.toggleUnderline())}
            />
            <ToolButton
              label="Strikethrough"
              shortcut="Mod+Shift+S"
              icon={<Strikethrough />}
              active={state.strike}
              disabled={disabled}
              onClick={run((c) => c.toggleStrike())}
            />
            <ToolButton
              label="Superscript"
              shortcut="Mod+."
              icon={<Superscript />}
              active={state.superscript}
              disabled={disabled}
              onClick={run((c) => c.toggleSuperscript())}
            />
            <ToolButton
              label="Subscript"
              shortcut="Mod+,"
              icon={<Subscript />}
              active={state.subscript}
              disabled={disabled}
              onClick={run((c) => c.toggleSubscript())}
            />
            {features.code && (
              <ToolButton
                label="Inline code"
                shortcut="Mod+E"
                icon={<Code />}
                active={state.code}
                disabled={disabled}
                onClick={run((c) => c.toggleCode())}
              />
            )}
            {features.links && (
              <ToolButton
                label="Link"
                shortcut="Mod+K"
                icon={<Link />}
                active={state.link}
                disabled={disabled}
                onClick={() => onOpenDialog({ type: 'link' })}
              />
            )}
          </Group>

          {features.lists && (
            <Group name="Lists">
              <ToolButton
                label="Bulleted list"
                shortcut="Mod+Shift+8"
                icon={<List />}
                active={state.list === 'bulletList'}
                disabled={disabled}
                onClick={run((c) => c.toggleBulletList())}
              />
              <ToolButton
                label="Numbered list"
                shortcut="Mod+Shift+7"
                icon={<ListOrdered />}
                active={state.list === 'orderedList'}
                disabled={disabled}
                onClick={run((c) => c.toggleOrderedList())}
              />
              {features.customNumbering && (
                <Menu
                  label="Numbering: format and sequence"
                  trigger={<span className="aie-toolbar__numbering">[01]</span>}
                  items={numberingItems(menuContext)}
                  disabled={disabled}
                />
              )}
            </Group>
          )}

          {features.alignment && (
            <Group name="Alignment">
              {ALIGNMENTS.map(({ value, label, shortcut, icon }) => (
                <ToolButton
                  key={value}
                  label={label}
                  shortcut={shortcut}
                  icon={icon}
                  active={state.alignment === value}
                  disabled={disabled}
                  onClick={run((c) => align(c, value))}
                />
              ))}
            </Group>
          )}

          <Group name="Indentation">
            <ToolButton
              label="Decrease indent"
              shortcut="Mod+["
              icon={<IndentDecrease />}
              disabled={disabled || !state.canOutdent}
              onClick={run((c) => c.outdentBlock())}
            />
            <ToolButton
              label="Increase indent"
              shortcut="Mod+]"
              icon={<IndentIncrease />}
              disabled={disabled || !state.canIndent}
              onClick={run((c) => c.indentBlock())}
            />
          </Group>
        </div>

        {!disabled && context === 'table' && state.table && (
          <div className="aie-toolbar__row aie-toolbar__row--context">
            <TableControls state={state.table} run={run} />
          </div>
        )}
        {!disabled && context === 'figure' && state.figure && (
          <div className="aie-toolbar__row aie-toolbar__row--context">
            <FigureControls state={state.figure} run={run} onEditAlt={() => setAltOpen(true)} />
          </div>
        )}
      </div>
      {altOpen && <AltTextDialog editor={editor} onClose={() => setAltOpen(false)} />}
    </>
  );
}

function Group({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={name} className="aie-toolbar__group">
      {children}
    </div>
  );
}
