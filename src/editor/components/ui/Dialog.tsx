'use client';

import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './IconButton';

export interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/**
 * Modal on the native `<dialog>`. Mount it to open, unmount it to close.
 * Focus goes to the element marked `data-autofocus`, else the first form field,
 * and returns to where it was on close.
 */
export function Dialog({ title, onClose, children, footer, className = '' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    // Missing in jsdom.
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    const target =
      dialog.querySelector<HTMLElement>('[data-autofocus]') ??
      dialog.querySelector<HTMLElement>('.aie-dialog__body :is(input, textarea, select, button)');
    target?.focus();
    if (target instanceof HTMLInputElement) target.select();

    return () => {
      if (typeof dialog.close === 'function') dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`aie-dialog ${className}`.trim()}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Also bubbles from file inputs when their picker is dismissed.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        // The browser can close a dialog without a cancelable `cancel` event.
        if (event.target === event.currentTarget && !event.currentTarget.open) onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header className="aie-dialog__header">
        <h2 id={titleId} className="aie-dialog__title">
          {title}
        </h2>
        <IconButton label="Close" icon={<X />} onClick={onClose} />
      </header>
      <div className="aie-dialog__body">{children}</div>
      {footer && <footer className="aie-dialog__footer">{footer}</footer>}
    </dialog>
  );
}
