import type { Extensions } from '@tiptap/core';
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { TableKit } from '@tiptap/extension-table';
import { TextAlign } from '@tiptap/extension-text-align';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { SuggestionExtension, type EngineEvent } from '../suggestions/extension';
import { isSafeLink } from '../urls';
import { BlockIndent, Figure, PageBreak } from './blocks';
import { BlockStyleKeys } from './blockStyle';
import { DocumentWithFont, FontMark, FontStyles } from './fontStyle';
import { NumberedList } from './numberedList';

export interface ExtensionOptions {
  placeholder?: string;
  onEditMath?: (math: { pos: number; latex: string; display: boolean }) => void;
  onSuggestionEvent?: (event: EngineEvent) => void;
}

/** Text is raised or lowered, never both: setting one replaces the other. */
const scripts = { excludes: 'superscript subscript' };

const katexOptions = { throwOnError: false, strict: 'ignore', trust: false } as const;

/**
 * The full schema. It does not vary with enabled features: dropping a node type
 * would make existing host documents that use it fail to load.
 */
export function createExtensions({ placeholder, onEditMath, onSuggestionEvent }: ExtensionOptions = {}): Extensions {
  return [
    DocumentWithFont,
    StarterKit.configure({
      document: false,
      heading: { levels: [1, 2, 3, 4] },
      orderedList: false,
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        protocols: ['mailto', 'tel'],
        isAllowedUri: (url) => isSafeLink(url) || (!/^[a-z][a-z\d+.-]*:/i.test(url) && /^[\w-]+\./.test(url)),
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    FontMark,
    FontStyles,
    Superscript.extend(scripts),
    Subscript.extend(scripts),
    BlockStyleKeys,
    NumberedList,
    BlockIndent,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TableKit.configure({ table: { resizable: true, cellMinWidth: 48 } }),
    Figure,
    PageBreak,
    InlineMath.configure({
      katexOptions,
      onClick: (node, pos) => onEditMath?.({ pos, latex: node.attrs.latex, display: false }),
    }),
    BlockMath.configure({
      katexOptions: { ...katexOptions, displayMode: true },
      onClick: (node, pos) => onEditMath?.({ pos, latex: node.attrs.latex, display: true }),
    }),
    Placeholder.configure({ placeholder: placeholder ?? 'Start writing' }),
    SuggestionExtension.configure({ onEvent: onSuggestionEvent }),
  ];
}
