'use client';

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useCallback, useId, useRef, useState } from 'react';
import type { EditorFeatures, InsertAction } from '../../types';
import type { DialogRequest } from '../dialogs/Dialogs';
import { MenuPopup, type MenuItem, type OpenAt } from '../ui/Menu';
import { editItems, formatItems, insertItems } from './menus';
import { readToolbarState } from './toolbarState';

export interface MenuBarProps {
  editor: Editor;
  features: EditorFeatures;
  insertActions: InsertAction[];
  onOpenDialog: (request: DialogRequest) => void;
  fileItems: MenuItem[];
  /** The View menu is left out when this is empty. */
  viewItems: MenuItem[];
  /** Turns off Edit, Insert and Format. File and View items carry their own state. */
  disabled: boolean;
}

interface BarMenu {
  id: string;
  label: string;
  items: MenuItem[];
  disabled?: boolean;
}

/** ARIA menu bar: one Tab stop, left and right arrows move between menus, also open ones. */
export function MenuBar({
  editor,
  features,
  insertActions,
  onOpenDialog,
  fileItems,
  viewItems,
  disabled,
}: MenuBarProps) {
  const state = useEditorState({ editor, selector: ({ editor: current }) => readToolbarState(current) });
  const context = { editor, features, state, onOpenDialog };
  const helpItems: MenuItem[] = [
    {
      id: 'shortcuts',
      label: 'Keyboard shortcuts',
      shortcut: 'Mod+/',
      onSelect: () => onOpenDialog({ type: 'shortcuts' }),
    },
  ];
  const menus = [
    { id: 'file', label: 'File', items: fileItems },
    { id: 'edit', label: 'Edit', items: editItems(context), disabled },
    { id: 'view', label: 'View', items: viewItems },
    { id: 'insert', label: 'Insert', items: insertItems(context, insertActions), disabled },
    { id: 'format', label: 'Format', items: formatItems(context), disabled },
    { id: 'help', label: 'Help', items: helpItems },
  ].filter((menu: BarMenu) => menu.items.length > 0);

  const barRef = useRef<HTMLDivElement>(null);
  const [currentId, setCurrentId] = useState('file');
  const [openAt, setOpenAt] = useState<OpenAt | null>(null);
  const tabStop = menus.some((menu) => menu.id === currentId) ? currentId : menus[0]?.id;

  const focusTrigger = (id: string) =>
    barRef.current?.querySelector<HTMLElement>(`[data-menu="${id}"]`)?.focus({ preventScroll: true });

  const move = (from: string, delta: 1 | -1) => {
    const index = menus.findIndex((menu) => menu.id === from);
    const next = menus.at((index + delta) % menus.length);
    if (!next) return;
    setCurrentId(next.id);
    if (openAt && next.disabled) setOpenAt(null);
    // An open menu focuses its own first item once it is on screen.
    if (!openAt || next.disabled) focusTrigger(next.id);
    else setOpenAt('first');
  };

  return (
    <div
      ref={barRef}
      role="menubar"
      aria-label="Document"
      className="aie-menubar"
      // Pressing a menu must not take the selection away from the text.
      onMouseDown={(event) => event.preventDefault()}
    >
      {menus.map((menu: BarMenu) => (
        <BarMenuButton
          key={menu.id}
          menu={menu}
          isTabStop={menu.id === tabStop}
          openAt={menu.id === currentId && !menu.disabled ? openAt : null}
          isBarOpen={openAt !== null}
          onFocus={() => setCurrentId(menu.id)}
          onOpen={(at) => {
            setCurrentId(menu.id);
            setOpenAt(at);
          }}
          onClose={() => setOpenAt(null)}
          onMove={(delta) => move(menu.id, delta)}
          onJump={(edge) => {
            const target = menus.at(edge === 'first' ? 0 : -1);
            if (target) focusTrigger(target.id);
          }}
        />
      ))}
    </div>
  );
}

interface BarMenuButtonProps {
  menu: BarMenu;
  isTabStop: boolean;
  openAt: OpenAt | null;
  isBarOpen: boolean;
  onFocus: () => void;
  onOpen: (openAt: OpenAt) => void;
  onClose: () => void;
  onMove: (delta: 1 | -1) => void;
  onJump: (edge: 'first' | 'last') => void;
}

function BarMenuButton({
  menu,
  isTabStop,
  openAt,
  isBarOpen,
  onFocus,
  onOpen,
  onClose,
  onMove,
  onJump,
}: BarMenuButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const isOpen = openAt !== null;

  const close = useCallback(
    (restoreFocus: boolean) => {
      onClose();
      if (restoreFocus) ref.current?.focus({ preventScroll: true });
    },
    [onClose],
  );

  return (
    <div role="none">
      <button
        ref={ref}
        type="button"
        role="menuitem"
        data-menu={menu.id}
        className="aie-menu-btn"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? popupId : undefined}
        aria-disabled={menu.disabled || undefined}
        tabIndex={isTabStop ? 0 : -1}
        onFocus={onFocus}
        onClick={(event) => {
          if (menu.disabled) return;
          if (isOpen) onClose();
          else onOpen(event.detail > 0 ? 'menu' : 'first');
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse' && isBarOpen && !isOpen && !menu.disabled) onOpen('menu');
        }}
        onKeyDown={(event) => {
          const action = {
            ArrowRight: () => onMove(1),
            ArrowLeft: () => onMove(-1),
            Home: () => onJump('first'),
            End: () => onJump('last'),
            ArrowDown: () => !menu.disabled && onOpen('first'),
            ArrowUp: () => !menu.disabled && onOpen('last'),
          }[event.key];
          if (!action) return;
          event.preventDefault();
          action();
        }}
      >
        {menu.label}
      </button>
      {isOpen && (
        <MenuPopup
          id={popupId}
          label={menu.label}
          items={menu.items}
          align="start"
          openAt={openAt}
          anchorRef={ref}
          onClose={close}
          onSideArrow={onMove}
        />
      )}
    </div>
  );
}
