import type { Editor } from '@tiptap/core';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ContextKind } from './toolbarState';
import { isInEditor } from './useLinkShortcut';

/**
 * Which contextual row to show. Showing it makes the toolbar taller, so:
 * - it waits for the pointer to be released, or the text would move under a
 *   drag and select the wrong words;
 * - the document is scrolled by the same amount, so the text stays in place.
 */
export function useSettledContext(
  editor: Editor,
  context: ContextKind | null,
  toolbarRef: RefObject<HTMLElement | null>,
): ContextKind | null {
  const [pointerDown, setPointerDown] = useState(false);
  const [shown, setShown] = useState(context);
  if (!pointerDown && shown !== context) setShown(context);

  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (isInEditor(editor, event)) setPointerDown(true);
    };
    const onUp = () => setPointerDown(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, [editor]);

  const height = useRef<number | null>(null);
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const previous = height.current;
    height.current = toolbar.offsetHeight;
    if (previous === null || !editor.isInitialized || editor.isDestroyed) return;
    const scroller = scrollParent(editor.view.dom);
    if (scroller && !scroller.contains(toolbar)) scroller.scrollTop += height.current - previous;
  }, [editor, shown, toolbarRef]);

  return shown;
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}
