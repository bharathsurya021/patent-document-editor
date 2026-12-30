import type { AiContextBlock, AiEdit, AiResponse } from '../../editor/types';
import { ProviderError, messages } from './errors';

const editVariant = (op: AiEdit['op'], extra: Record<string, unknown> = {}) => ({
  type: 'object',
  properties: { op: { type: 'string', enum: [op] }, blockId: { type: 'string' }, ...extra },
  required: ['op', 'blockId', ...Object.keys(extra)],
  additionalProperties: false,
});

/** Stays within the JSON Schema subset that both providers enforce. */
export const EDIT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    edits: {
      type: 'array',
      items: {
        anyOf: [
          editVariant('replace', { text: { type: 'string' } }),
          editVariant('insert_after', {
            blockType: { type: 'string', enum: ['paragraph', 'heading'] },
            text: { type: 'string' },
          }),
          editVariant('delete'),
        ],
      },
    },
  },
  required: ['summary', 'edits'],
  additionalProperties: false,
};

export function parseEditJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? '');
  } catch {
    throw new ProviderError('invalid_response', messages.invalidResponse);
  }
}

const normalize = (text: string) => text.replace(/\r\n?/g, '\n').trimEnd();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseEdit(value: unknown): AiEdit | null {
  if (!isRecord(value) || typeof value.blockId !== 'string') return null;
  const { op, blockId, blockType } = value;
  if (op === 'delete') return { op, blockId };
  if (typeof value.text !== 'string') return null;
  const text = normalize(value.text);
  if (op === 'replace') return { op, blockId, text };
  if (op === 'insert_after' && (blockType === 'paragraph' || blockType === 'heading')) {
    return { op, blockId, blockType, text };
  }
  return null;
}

function isNoOp(edit: AiEdit, block: AiContextBlock): boolean {
  if (edit.op === 'insert_after') return !edit.text.trim();
  return edit.op === 'replace' && edit.text === normalize(block.text);
}

/** Turns untrusted model output into edits that are safe to apply to the blocks the user sent. */
export function sanitizeEditResult(raw: unknown, blocks: AiContextBlock[]): Extract<AiResponse, { kind: 'edit' }> {
  if (!isRecord(raw) || typeof raw.summary !== 'string' || !Array.isArray(raw.edits)) {
    throw new ProviderError('invalid_response', messages.invalidResponse);
  }

  const byId = new Map(blocks.map((block) => [block.id, block]));
  const changed = new Set<string>();
  const edits: AiEdit[] = [];
  let noOps = 0;

  for (const item of raw.edits) {
    const edit = parseEdit(item);
    const block = edit && byId.get(edit.blockId);
    if (!edit || !block || block.type === 'blockMath') continue;
    if (isNoOp(edit, block)) {
      noOps += 1;
      continue;
    }
    if (edit.op !== 'insert_after') {
      if (changed.has(edit.blockId)) continue;
      changed.add(edit.blockId);
    }
    edits.push(edit);
  }

  if (edits.length === 0 && raw.edits.length > 0) {
    if (noOps === 0) throw new ProviderError('invalid_response', messages.invalidResponse);
    // The model's summary would describe changes that do not exist.
    return { kind: 'edit', summary: 'No changes are needed.', edits };
  }
  const summary = raw.summary.trim() || (edits.length > 0 ? 'Suggested changes are ready to review.' : 'No changes are needed.');
  return { kind: 'edit', summary, edits };
}
