import { useCallback, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';

/**
 * Keyboard model of an ARIA toolbar: one Tab stop, arrow keys within.
 * Tab indexes are set on the DOM so controls need not know their position.
 */
export function useRovingFocus() {
  const ref = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLElement | null>(null);

  const syncTabStop = useCallback(() => {
    const controls = toolbarControls(ref.current);
    if (!current.current || !controls.includes(current.current)) current.current = controls[0] ?? null;
    for (const control of controls) control.tabIndex = control === current.current ? 0 : -1;
  }, []);

  // Runs after every render because any render may add or remove controls.
  useLayoutEffect(syncTabStop);

  const onFocus = (event: FocusEvent) => {
    if (!toolbarControls(ref.current).includes(event.target as HTMLElement)) return;
    current.current = event.target as HTMLElement;
    syncTabStop();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const controls = toolbarControls(ref.current);
    const index = controls.indexOf(event.target as HTMLElement);
    if (index < 0) return;
    const target = {
      ArrowRight: controls[(index + 1) % controls.length],
      ArrowLeft: controls.at(index - 1),
      Home: controls[0],
      End: controls.at(-1),
    }[event.key];
    if (!target) return;
    event.preventDefault();
    target.focus();
  };

  return { ref, onFocus, onKeyDown };
}

function toolbarControls(toolbar: HTMLElement | null): HTMLElement[] {
  if (!toolbar) return [];
  return [...toolbar.querySelectorAll<HTMLElement>('button:not([role^="menuitem"]), input')];
}
