import { describe, expect, it } from 'vitest';
import type { AiContextBlock, AiEdit, AiRequest } from '@/editor/types';
import { sanitizeEditResult } from '@/server/ai/editResult';
import { createMockProvider } from '@/server/ai/mock';
import { appendSentence, clarify, shorten } from '@/server/ai/mockTransforms';

const blocks: AiContextBlock[] = [
  { id: 'a', type: 'paragraph', text: 'Alpha' },
  { id: 'b', type: 'paragraph', text: 'Beta' },
  { id: 'm', type: 'blockMath', text: '$$x$$' },
];
const sanitize = (edits: unknown[], summary = 'Done') => sanitizeEditResult({ summary, edits }, blocks);

describe('sanitizeEditResult', () => {
  it('keeps valid edits, including several inserts after one block', () => {
    const edits: AiEdit[] = [
      { op: 'replace', blockId: 'a', text: 'Alpha 2' },
      { op: 'insert_after', blockId: 'a', blockType: 'paragraph', text: 'One' },
      { op: 'insert_after', blockId: 'a', blockType: 'heading', text: 'Two' },
      { op: 'delete', blockId: 'b' },
    ];
    expect(sanitize(edits)).toEqual({ kind: 'edit', summary: 'Done', edits });
  });

  it('drops unknown blocks, block math, malformed edits and repeats', () => {
    const good = { op: 'replace', blockId: 'a', text: 'New' };
    const result = sanitize([
      good,
      { op: 'delete', blockId: 'a' },
      { op: 'delete', blockId: 'zzz' },
      { op: 'replace', blockId: 'm', text: '$$y$$' },
      { op: 'insert_after', blockId: 'm', blockType: 'paragraph', text: 'x' },
      { op: 'insert_after', blockId: 'b', blockType: 'table', text: 'x' },
      { op: 'replace', blockId: 'b' },
      { op: 'move', blockId: 'b' },
      null,
    ]);
    expect(result.edits).toEqual([good]);
  });

  it('drops no-ops, and does not claim changes when only no-ops were given', () => {
    const result = sanitize([
      { op: 'replace', blockId: 'a', text: 'Alpha\r\n' },
      { op: 'insert_after', blockId: 'a', blockType: 'paragraph', text: ' ' },
    ]);
    expect(result).toEqual({ kind: 'edit', summary: 'No changes are needed.', edits: [] });
  });

  it('accepts an empty list but fails when every edit was invalid', () => {
    expect(sanitize([], 'Already clear')).toEqual({ kind: 'edit', summary: 'Already clear', edits: [] });
    expect(() => sanitize([{ op: 'delete', blockId: 'zzz' }])).toThrow(
      expect.objectContaining({ code: 'invalid_response' }),
    );
  });

  it.each([null, 'text', {}, { summary: 1, edits: [] }, { summary: 'x', edits: {} }])('rejects %j', (raw) => {
    expect(() => sanitizeEditResult(raw, blocks)).toThrow(expect.objectContaining({ code: 'invalid_response' }));
  });
});

describe('mock transforms', () => {
  it('shortens without touching code, math or links', () => {
    const text = 'Actually, the **very fast** `really slow` [just link](http://x.test/a.b) $very x$ works. Drop this.';
    expect(shorten(text)).toBe('The **fast** `really slow` [just link](http://x.test/a.b) $very x$ works.');
  });

  it('never cuts through a mark', () => {
    expect(shorten('**One two. Three four five.** Six')).not.toMatch(/^\*\*[^*]*$/);
    expect(shorten('Alpha **beta gamma delta epsilon zeta**').match(/\*\*/g)?.length ?? 0).toBeOneOf([0, 2]);
  });

  it('swaps phrases and keeps capitals', () => {
    expect(clarify('Prior to launch, utilize it in order to test.')).toBe('Before launch, use it to test.');
  });

  it('adds a full stop before an appended sentence only when needed', () => {
    expect(appendSentence('Hello', 'More.')).toBe('Hello. More.');
    expect(appendSentence('**Hello.**', 'More.')).toBe('**Hello.** More.');
  });
});

describe('mock edits', () => {
  const provider = createMockProvider({ delayMs: 0, chunkDelayMs: 0 });
  const edit = async (instruction: string, context: AiContextBlock[] = blocks) => {
    const request: AiRequest = { mode: 'edit', instruction, history: [], context: { scope: 'document', blocks: context } };
    const raw = await provider.edit(request, { signal: new AbortController().signal });
    return sanitizeEditResult(raw, context).edits;
  };

  it('varies the operation with the instruction', async () => {
    expect((await edit('Add a paragraph'))[0]).toMatchObject({ op: 'insert_after', blockType: 'paragraph' });
    expect((await edit('Insert a heading'))[0]).toMatchObject({ op: 'insert_after', blockType: 'heading' });
    expect((await edit('Remove the last one'))[0]).toEqual({ op: 'delete', blockId: 'b' });
  });

  it.each(['shorten', 'expand', 'clarify', 'rewrite', 'xyz'])('always yields an edit for "%s"', async (instruction) => {
    for (const text of ['Word', '', 'A plain sentence without filler.', '**Bold**', '$x$']) {
      expect(await edit(instruction, [{ id: 'p', type: 'paragraph', text }])).not.toHaveLength(0);
    }
    expect(await edit(instruction, [{ id: 'c', type: 'codeBlock', text: 'x = 1' }])).not.toHaveLength(0);
  });

  it('is deterministic and leaves block math alone', async () => {
    expect(await edit('clarify')).toEqual(await edit('clarify'));
    expect(await edit('clarify', [blocks[2]!])).toEqual([]);
  });
});
