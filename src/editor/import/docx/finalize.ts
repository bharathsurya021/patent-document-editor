/** Checks the result against the editor's real schema. */
import { getSchema, type JSONContent } from '@tiptap/core';
import { Node, type Schema } from '@tiptap/pm/model';
import { createExtensions } from '../../extensions';

export function finalizeDocument(content: JSONContent[]): JSONContent {
  const schema = getSchema(createExtensions());
  const doc: JSONContent = { type: 'doc', content };
  tidy(doc, schema);
  const node = Node.fromJSON(schema, doc);
  node.check();
  return node.toJSON() as JSONContent;
}

/** Puts marks in schema order, joins equal neighbours and drops characters no document may hold. */
function tidy(node: JSONContent, schema: Schema): void {
  if (!node.content) return;
  const out: JSONContent[] = [];
  for (const child of node.content) {
    if (child.type === 'text') {
      child.text = child.text?.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
      if (!child.text) continue;
      child.marks?.sort((a, b) => rank(schema, a.type) - rank(schema, b.type));
      const last = out.at(-1);
      if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(child.marks ?? [])) {
        last.text = `${last.text ?? ''}${child.text}`;
        continue;
      }
    }
    tidy(child, schema);
    out.push(child);
  }
  node.content = out;
}

function rank(schema: Schema, mark: string): number {
  return Object.keys(schema.marks).indexOf(mark);
}
