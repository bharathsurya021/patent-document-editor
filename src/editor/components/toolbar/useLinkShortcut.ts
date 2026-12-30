import type { Editor } from '@tiptap/core';
import { useEffect, useEffectEvent } from 'react';

/** Mod+K in the text. The link extension has no shortcut of its own. */
export function useLinkShortcut(editor: Editor, enabled: boolean, onLink: () => void) {
  const openLink = useEffectEvent(onLink);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return;
      if (event.shiftKey || event.altKey || event.defaultPrevented) return;
      if (!isInEditor(editor, event)) return;
      event.preventDefault();
      openLink();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editor, enabled]);
}

/** Safe to call before the editor is mounted and after it is destroyed. */
export function isInEditor(editor: Editor, event: Event): boolean {
  return editor.isInitialized && !editor.isDestroyed && event.composedPath().includes(editor.view.dom);
}
