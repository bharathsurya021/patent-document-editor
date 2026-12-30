import type { AiContextBlock, AiEdit, AiRequest } from '../../editor/types';
import { appendSentence, clarify, shorten } from './mockTransforms';
import type { AiProvider } from './provider';

export interface MockProviderOptions {
  /** Pause before the first output. */
  delayMs?: number;
  /** Pause between streamed words. */
  chunkDelayMs?: number;
}

/** Keeps a whole-document request reviewable. */
const MAX_REPLACED_BLOCKS = 3;
const EXTRA_SENTENCE = 'For example, this applies to everyday use as well as to unusual cases.';
const CLARIFYING_SENTENCE = 'In short, this is the main point.';

/** Development stand-in: deterministic, offline, and never a real answer. */
export function createMockProvider({ delayMs = 300, chunkDelayMs = 20 }: MockProviderOptions = {}): AiProvider {
  return {
    name: 'Mock AI',
    model: 'mock',
    mock: true,
    async ask(request, { signal, onDelta }) {
      await sleep(delayMs, signal);
      const answer = mockAnswer(request);
      for (const chunk of answer.match(/\S+\s*/g) ?? []) {
        onDelta(chunk);
        await sleep(chunkDelayMs, signal);
      }
      return answer;
    },
    async edit(request, { signal }) {
      await sleep(delayMs, signal);
      return mockEdit(request);
    },
  };
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function mockAnswer({ instruction, history, context }: AiRequest): string {
  const { scope, blocks } = context;
  const words = blocks.reduce((sum, block) => sum + (block.text.match(/\S+/g)?.length ?? 0), 0);
  const source =
    scope === 'none'
      ? 'No document text was shared with this message.'
      : `The ${scope === 'selection' ? 'selected text' : 'document'} has ${words} words in ${blocks.length} block(s).`;
  const followUp = history.length > 0 ? ` This is a follow-up to ${history.length} earlier message(s).` : '';
  return `Mock answer: you asked "${instruction.trim().slice(0, 200)}". ${source}${followUp} No AI model was called.`;
}

function mockEdit({ instruction, context }: AiRequest): { summary: string; edits: AiEdit[] } {
  const editable = context.blocks.filter((block) => block.type !== 'blockMath');
  const last = editable.at(-1);
  if (!last) return { summary: 'Mock edit: there is no editable text in this request.', edits: [] };

  if (/\b(add|insert)\b/i.test(instruction)) return insertAfter(last, instruction);
  if (/\b(delete|remove)\b/i.test(instruction)) {
    return { summary: 'Mock edit: removed the last block.', edits: [{ op: 'delete', blockId: last.id }] };
  }

  const prose = editable.filter((block) => block.type !== 'codeBlock' && block.text.trim());
  const first = prose.find((block) => block.type !== 'heading') ?? prose[0];
  if (!first) return insertAfter(last, instruction);

  const append = (sentence: string): AiEdit[] => [
    { op: 'replace', blockId: first.id, text: appendSentence(first.text, sentence) },
  ];

  if (/\b(expand|longer|elaborate|detail)/i.test(instruction)) {
    return { summary: 'Mock edit: added a sentence.', edits: append(EXTRA_SENTENCE) };
  }
  const shortening = /\b(short|concise|condense|trim|brief)/i.test(instruction);
  const edits = replaceEach(prose, shortening ? shorten : clarify);
  if (edits.length > 0) {
    return { summary: `Mock edit: ${shortening ? 'shortened the text' : 'used plainer wording'}.`, edits };
  }
  return { summary: 'Mock edit: added a clarifying sentence.', edits: append(CLARIFYING_SENTENCE) };
}

function insertAfter(block: AiContextBlock, instruction: string): { summary: string; edits: AiEdit[] } {
  const heading = /\b(heading|title)\b/i.test(instruction);
  const edit: AiEdit = heading
    ? { op: 'insert_after', blockId: block.id, blockType: 'heading', text: 'Mock heading' }
    : {
        op: 'insert_after',
        blockId: block.id,
        blockType: 'paragraph',
        text: 'This paragraph was added by the **mock** provider as placeholder text.',
      };
  return { summary: `Mock edit: added a ${edit.blockType}.`, edits: [edit] };
}

function replaceEach(blocks: AiContextBlock[], transform: (text: string) => string): AiEdit[] {
  return blocks
    .map((block) => ({ block, text: transform(block.text) }))
    .filter(({ block, text }) => text !== block.text)
    .slice(0, MAX_REPLACED_BLOCKS)
    .map(({ block, text }) => ({ op: 'replace', blockId: block.id, text }));
}
