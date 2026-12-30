/** Paragraph styles and their keys. The menus and the keyboard share this code, so they always agree. */
import { Extension, type ChainedCommands, type Editor } from '@tiptap/core';

export type BlockStyle = 'paragraph' | 'numbered' | 'heading1' | 'heading2' | 'heading3' | 'heading4' | 'quote' | 'code';

export const BLOCK_STYLE_SHORTCUTS: Record<BlockStyle, string> = {
  paragraph: 'Mod+Alt+0',
  numbered: 'Mod+Alt+7',
  heading1: 'Mod+Alt+1',
  heading2: 'Mod+Alt+2',
  heading3: 'Mod+Alt+3',
  heading4: 'Mod+Alt+4',
  quote: 'Mod+Shift+B',
  code: 'Mod+Alt+C',
};

export const CLEAR_FORMATTING_SHORTCUT = 'Mod+\\';

export function setBlockStyle(editor: Editor, style: BlockStyle): boolean {
  const chain = editor.chain().focus();
  // Styles replace each other, so any other style also ends a quote.
  if (editor.isActive('blockquote')) chain.unsetBlockquote();
  if (style === 'numbered') return chain.setNumberedParagraph().run();
  chain.unsetNumberedParagraph();
  switch (style) {
    case 'paragraph':
      return chain.setParagraph().run();
    case 'quote':
      return chain.setParagraph().setBlockquote().run();
    case 'code':
      return chain.setCodeBlock().run();
    default:
      return chain.setHeading({ level: Number(style.at(-1)) as 1 | 2 | 3 | 4 }).run();
  }
}

export function clearFormatting(chain: ChainedCommands): ChainedCommands {
  return chain
    .unsetBold()
    .unsetItalic()
    .unsetUnderline()
    .unsetStrike()
    .unsetSuperscript()
    .unsetSubscript()
    .unsetCode()
    .unsetFont()
    .unsetTextAlign();
}

export const BlockStyleKeys = Extension.create({
  name: 'blockStyleKeys',
  // Ahead of the nodes' own keys, which know nothing about numbered paragraphs.
  priority: 1100,

  addKeyboardShortcuts() {
    const { editor } = this;
    const styles = Object.entries(BLOCK_STYLE_SHORTCUTS) as Array<[BlockStyle, string]>;
    // Always handled: otherwise a node's own key for the same style would run next and toggle it off.
    const press = (style: BlockStyle) => () => {
      setBlockStyle(editor, style);
      return true;
    };
    return {
      ...Object.fromEntries(styles.map(([style, keys]) => [toKeymap(keys), press(style)])),
      [toKeymap(CLEAR_FORMATTING_SHORTCUT)]: () => clearFormatting(editor.chain().focus()).run(),
    };
  },
});

/** "Mod+Shift+B" as ProseMirror writes it: "Mod-Shift-b". */
function toKeymap(shortcut: string): string {
  const keys = shortcut.split('+');
  return [...keys.slice(0, -1), keys[keys.length - 1].toLowerCase()].join('-');
}
