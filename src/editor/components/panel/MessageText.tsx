import { Fragment, type ReactNode } from 'react';

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Renders the light markdown that answers use: paragraphs, lists, bold, code. */
export function MessageText({ text }: { text: string }) {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((block, i) => {
      const lines = block.split('\n');
      if (lines.every((line) => /^\s*[-*•]\s+/.test(line))) {
        return (
          <ul key={i}>
            {lines.map((line, j) => (
              <li key={j}>{inline(line.replace(/^\s*[-*•]\s+/, ''))}</li>
            ))}
          </ul>
        );
      }
      return <p key={i}>{inline(block.replace(/^#{1,6}\s+/, ''))}</p>;
    });
}
