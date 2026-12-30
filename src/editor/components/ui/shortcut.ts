/** Shortcuts are written "Mod+Shift+S"; `Mod` is Command on Apple devices, Ctrl elsewhere. */

/** Display text for the current platform. Only call after hydration. */
export function formatShortcut(shortcut: string): string {
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) return shortcut.replace('Mod', 'Ctrl');
  return shortcut
    .replace('Mod', '\u2318')
    .replace('Shift', '\u21e7')
    .replace('Alt', '\u2325')
    .replaceAll('+', '');
}

/** Value for `aria-keyshortcuts`, naming both variants so server and client markup agree. */
export function ariaShortcut(shortcut: string | undefined): string | undefined {
  if (!shortcut) return undefined;
  if (!shortcut.includes('Mod')) return shortcut;
  return `${shortcut.replace('Mod', 'Control')} ${shortcut.replace('Mod', 'Meta')}`;
}
