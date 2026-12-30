'use client';

import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { formatShortcut } from './shortcut';
import { showBeside } from './topLayer';

const TYPEAHEAD_RESET_MS = 600;

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** For example "Mod+Enter". */
  shortcut?: string;
  /** CSS value for the label, to show a font in itself. */
  fontFamily?: string;
  onSelect: () => void;
  disabled?: boolean;
  separatorBefore?: boolean;
  /** Set on every item of a one-of-many choice: renders a radio item. */
  checked?: boolean;
  /** Opens a submenu. `onSelect` is not called. */
  submenu?: MenuItem[];
}

export interface MenuProps {
  /** Accessible name, and the button text unless `trigger` is given. */
  label: string;
  icon?: ReactNode;
  /** Replaces the button's visible content. */
  trigger?: ReactNode;
  items: MenuItem[];
  align?: 'start' | 'end';
  disabled?: boolean;
  className?: string;
}

/**
 * Where focus goes on opening. Opened with the pointer, a menu takes focus
 * itself ('menu') so no item looks chosen; a hovered submenu takes none.
 */
export type OpenAt = 'first' | 'last' | 'menu' | 'none';

export function Menu({
  label,
  icon,
  trigger,
  items,
  align = 'start',
  disabled = false,
  className = '',
}: MenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [openAt, setOpenAt] = useState<OpenAt | null>(null);
  const menuId = useId();
  const open = openAt !== null && !disabled;

  const close = (restoreFocus: boolean) => {
    setOpenAt(null);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`aie-menu-btn ${className}`.trim()}
        aria-label={trigger ? label : undefined}
        title={trigger && !open ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={disabled || undefined}
        onClick={(event) => {
          if (!disabled) setOpenAt(open ? null : event.detail > 0 ? 'menu' : 'first');
        }}
        onKeyDown={(event) => {
          if (disabled || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          event.stopPropagation();
          setOpenAt(event.key === 'ArrowDown' ? 'first' : 'last');
        }}
      >
        {trigger ?? (
          <>
            {icon}
            <span>{label}</span>
          </>
        )}
        <ChevronDown className="aie-menu-btn__chevron" />
      </button>
      {open && (
        <MenuPopup
          id={menuId}
          label={label}
          items={items}
          align={align}
          openAt={openAt}
          anchorRef={triggerRef}
          onClose={close}
        />
      )}
    </>
  );
}

const SUBMENU_HOVER_MS = 140;

interface MenuPopupProps {
  id: string;
  label: string;
  items: MenuItem[];
  align: 'start' | 'end';
  openAt: OpenAt;
  /** The control that opened the menu. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Closes the whole menu, submenus included. */
  onClose: (restoreFocus: boolean) => void;
  /** Submenus only: closes this level and returns to the item that opened it. */
  onBack?: () => void;
  /** Left (-1) or right (1) arrow with no submenu to close or open. Used by menu bars. */
  onSideArrow?: (delta: 1 | -1) => void;
}

/** The open menu. Use `Menu` unless you are building another kind of trigger. */
export function MenuPopup({
  id,
  label,
  items,
  align,
  openAt,
  anchorRef,
  onClose,
  onBack,
  onSideArrow,
}: MenuPopupProps) {
  const ref = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [submenu, setSubmenu] = useState<{ id: string; openAt: OpenAt } | null>(null);
  const isSubmenu = onBack !== undefined;

  useLayoutEffect(() => {
    const popup = ref.current!;
    const stop = showBeside(popup, anchorRef, isSubmenu ? { align: 'side', gap: 0 } : { align, gap: 4 });
    if (openAt === 'menu') {
      popup.focus({ preventScroll: true });
    } else if (openAt !== 'none') {
      const buttons = itemButtons(popup);
      const checked = buttons.find((button) => button.getAttribute('aria-checked') === 'true');
      (checked ?? buttons.at(openAt === 'first' ? 0 : -1))?.focus();
    }
    return stop;
  }, [align, anchorRef, isSubmenu, openAt]);

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  useEffect(() => {
    // Submenus are DOM descendants of the root menu, whose listener covers them.
    if (isSubmenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(ref.current!) && !path.includes(anchorRef.current!)) onClose(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [anchorRef, isSubmenu, onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Neither a parent menu nor a toolbar around the menu must see these keys.
    event.stopPropagation();
    delete event.currentTarget.dataset.pointer;
    const buttons = itemButtons(event.currentTarget);
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    const focusAt = (index: number) => {
      event.preventDefault();
      setSubmenu(null);
      buttons.at(index % buttons.length)?.focus();
    };

    switch (event.key) {
      case 'ArrowDown':
        return focusAt(current + 1);
      case 'ArrowUp':
        return focusAt(current < 0 ? -1 : current - 1);
      case 'Home':
        return focusAt(0);
      case 'End':
        return focusAt(-1);
      case 'ArrowRight': {
        event.preventDefault();
        const item = items[current];
        if (item?.submenu && !item.disabled) setSubmenu({ id: item.id, openAt: 'first' });
        else onSideArrow?.(1);
        return;
      }
      case 'ArrowLeft':
        event.preventDefault();
        return onBack ? onBack() : onSideArrow?.(-1);
      case 'Escape':
        event.preventDefault();
        return onBack ? onBack() : onClose(true);
      case 'Tab':
        return onClose(true);
    }

    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
    const { text, at } = typed.current;
    const isContinuing = event.timeStamp - at < TYPEAHEAD_RESET_MS && text !== '';
    // Space activates the item unless it is part of a word being typed.
    if (event.key === ' ' && !isContinuing) return;
    event.preventDefault();
    const query = (isContinuing ? text : '') + event.key.toLowerCase();
    typed.current = { text: query, at: event.timeStamp };
    // Repeating one letter steps through the items that start with it.
    const search = [...query].every((char) => char === query[0]) ? query[0] : query;
    const from = search.length === 1 ? current + 1 : Math.max(current, 0);
    const order = [...buttons.slice(from), ...buttons.slice(0, from)];
    order.find((button) => button.dataset.label?.toLowerCase().startsWith(search))?.focus();
  };

  return (
    <div
      ref={ref}
      id={id}
      popover="manual"
      role="menu"
      aria-label={label}
      className="aie-menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <MenuRow
          key={item.id}
          item={item}
          submenuId={`${id}-${item.id}`}
          submenuOpenAt={submenu?.id === item.id ? submenu.openAt : null}
          onOpenSubmenu={(at) => {
            clearTimeout(hoverTimer.current);
            setSubmenu({ id: item.id, openAt: at });
          }}
          onCloseSubmenu={() => setSubmenu(null)}
          // The delay lets the pointer cut across other items on its way to a submenu.
          onHover={(button) => {
            clearTimeout(hoverTimer.current);
            hoverTimer.current = setTimeout(() => {
              // The highlight follows the pointer without the keyboard focus ring.
              if (ref.current) ref.current.dataset.pointer = '';
              button.focus({ preventScroll: true });
              setSubmenu(item.submenu && !item.disabled ? { id: item.id, openAt: 'none' } : null);
            }, submenu ? SUBMENU_HOVER_MS : 0);
          }}
          onHoverSubmenu={() => clearTimeout(hoverTimer.current)}
          onClose={onClose}
          onSideArrow={onSideArrow}
        />
      ))}
    </div>
  );
}

interface MenuRowProps {
  item: MenuItem;
  submenuId: string;
  submenuOpenAt: OpenAt | null;
  onOpenSubmenu: (openAt: OpenAt) => void;
  onCloseSubmenu: () => void;
  onHover: (button: HTMLButtonElement) => void;
  onHoverSubmenu: () => void;
  onClose: (restoreFocus: boolean) => void;
  onSideArrow?: (delta: 1 | -1) => void;
}

function MenuRow({
  item,
  submenuId,
  submenuOpenAt,
  onOpenSubmenu,
  onCloseSubmenu,
  onHover,
  onHoverSubmenu,
  onClose,
  onSideArrow,
}: MenuRowProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const isOpen = submenuOpenAt !== null;
  return (
    <div role="none">
      {item.separatorBefore && <div role="separator" className="aie-menu__separator" />}
      <button
        ref={ref}
        type="button"
        role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
        aria-checked={item.checked}
        aria-disabled={item.disabled || undefined}
        aria-haspopup={item.submenu ? 'menu' : undefined}
        aria-expanded={item.submenu ? isOpen : undefined}
        aria-controls={isOpen ? submenuId : undefined}
        tabIndex={-1}
        data-label={item.label}
        className="aie-menu__item"
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') onHover(event.currentTarget);
        }}
        onClick={(event) => {
          if (item.disabled) return;
          if (item.submenu) {
            onOpenSubmenu(event.detail > 0 ? 'none' : 'first');
            return;
          }
          // Focus goes back first so a dialog opened by the item can restore it.
          onClose(true);
          item.onSelect();
        }}
      >
        {item.checked !== undefined && (
          <span className="aie-menu__check">{item.checked && <Check />}</span>
        )}
        {item.icon && <span className="aie-menu__icon">{item.icon}</span>}
        <span className="aie-menu__label" style={item.fontFamily ? { fontFamily: item.fontFamily } : undefined}>
          {item.label}
        </span>
        {item.shortcut && <kbd className="aie-kbd">{formatShortcut(item.shortcut)}</kbd>}
        {item.submenu && <ChevronRight className="aie-menu__more" />}
      </button>
      {isOpen && item.submenu && (
        <div role="none" onPointerEnter={onHoverSubmenu}>
          <MenuPopup
            id={submenuId}
            label={item.label}
            items={item.submenu}
            align="start"
            openAt={submenuOpenAt}
            anchorRef={ref}
            onClose={onClose}
            onBack={() => {
              onCloseSubmenu();
              ref.current?.focus({ preventScroll: true });
            }}
            onSideArrow={onSideArrow}
          />
        </div>
      )}
    </div>
  );
}

/** Items of this menu only, not of an open submenu. */
function itemButtons(popup: HTMLElement): HTMLButtonElement[] {
  return [...popup.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].filter(
    (button) => button.closest('[role="menu"]') === popup,
  );
}
