import type { RefObject } from 'react';

const EDGE = 8;

export interface Placement {
  /** `side` puts the element to the right of its anchor, or the left if it does not fit. */
  align: 'start' | 'center' | 'end' | 'side';
  gap: number;
}

/**
 * Shows a `popover="manual"` element next to its anchor. The top layer keeps it
 * clear of every overflow, transform and z-index between here and the host page.
 * Returns a cleanup function.
 */
export function showBeside(
  element: HTMLElement,
  anchorRef: RefObject<HTMLElement | null>,
  { align, gap }: Placement,
): () => void {
  const place = () => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    element.style.maxHeight = '';
    const { offsetWidth: width, offsetHeight: height } = element;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;

    const fitsRight = anchor.right + gap + width <= viewportWidth - EDGE;
    const left = {
      start: anchor.left,
      center: anchor.left + (anchor.width - width) / 2,
      end: anchor.right - width,
      side: fitsRight ? anchor.right + gap : anchor.left - gap - width,
    }[align];
    element.style.left = `${Math.max(EDGE, Math.min(left, viewportWidth - width - EDGE))}px`;

    if (align === 'side') {
      const top = Math.min(anchor.top - gap, viewportHeight - height - EDGE);
      element.style.top = `${Math.max(EDGE, top)}px`;
      element.style.maxHeight = `${viewportHeight - 2 * EDGE}px`;
      return;
    }

    const below = viewportHeight - anchor.bottom - gap - EDGE;
    const above = anchor.top - gap - EDGE;
    const goesBelow = height <= below || below >= above;
    const room = Math.max(0, goesBelow ? below : above);
    const shown = Math.min(height, room);

    element.style.top = `${goesBelow ? anchor.bottom + gap : anchor.top - gap - shown}px`;
    if (height > room) element.style.maxHeight = `${room}px`;
  };

  // Absent in older browsers and jsdom, where it is an ordinary fixed element.
  if (typeof element.showPopover === 'function') element.showPopover();
  place();
  const onScroll = (event: Event) => {
    if (event.target !== element) place();
  };
  window.addEventListener('resize', place);
  window.addEventListener('scroll', onScroll, true);
  return () => {
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', onScroll, true);
  };
}
