'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import { ariaShortcut, formatShortcut } from './shortcut';
import { showBeside } from './topLayer';

const HOVER_DELAY_MS = 450;

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Accessible name, also shown as the tooltip. */
  label: string;
  icon: ReactNode;
  /** Set on toggles only: renders `aria-pressed`. */
  active?: boolean;
  /** For example "Mod+B". */
  shortcut?: string;
}

export function IconButton({
  label,
  icon,
  active,
  shortcut,
  type = 'button',
  className = '',
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: IconButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [tipOpen, setTipOpen] = useState(false);

  const hide = () => {
    clearTimeout(timer.current);
    setTipOpen(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <>
      <button
        {...props}
        ref={buttonRef}
        type={type}
        className={`aie-icon-btn ${className}`.trim()}
        aria-label={label}
        aria-pressed={active}
        aria-keyshortcuts={ariaShortcut(shortcut)}
        onPointerEnter={(event) => {
          onPointerEnter?.(event);
          if (event.pointerType === 'mouse') {
            timer.current = setTimeout(() => setTipOpen(true), HOVER_DELAY_MS);
          }
        }}
        onPointerLeave={(event) => {
          onPointerLeave?.(event);
          hide();
        }}
        onPointerDown={(event) => {
          onPointerDown?.(event);
          hide();
        }}
        onFocus={(event) => {
          onFocus?.(event);
          if (event.currentTarget.matches(':focus-visible')) setTipOpen(true);
        }}
        onBlur={(event) => {
          onBlur?.(event);
          hide();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') hide();
          onKeyDown?.(event);
        }}
      >
        {icon}
      </button>
      {tipOpen && <Tooltip anchorRef={buttonRef} label={label} shortcut={shortcut} />}
    </>
  );
}

interface TooltipProps {
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  shortcut?: string;
}

/** Repeats the accessible name for sighted users, so it is hidden from assistive tech. */
function Tooltip({ anchorRef, label, shortcut }: TooltipProps) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(
    () => showBeside(ref.current!, anchorRef, { align: 'center', gap: 6 }),
    [anchorRef],
  );
  return (
    <span ref={ref} popover="manual" className="aie-tooltip" aria-hidden="true">
      {label}
      {shortcut && <kbd className="aie-kbd">{formatShortcut(shortcut)}</kbd>}
    </span>
  );
}
