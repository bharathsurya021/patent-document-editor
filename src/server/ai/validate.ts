import type { AiChatTurn, AiContextBlock, AiContextScope, AiErrorCode, AiMode, AiRequest } from '../../editor/types';

export interface AiLimits {
  /** Instruction, history and context text together, in UTF-16 units. */
  maxTotalChars: number;
  maxInstructionChars: number;
  maxBlocks: number;
  /** Earlier chat turns, user and assistant together. */
  maxHistoryTurns: number;
}

export const DEFAULT_AI_LIMITS: AiLimits = {
  maxTotalChars: 200_000,
  maxInstructionChars: 8_000,
  maxBlocks: 2_000,
  maxHistoryTurns: 50,
};

/** Refuses a request. The browser receives the status, code and message as they are. */
export class RequestError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 413 | 429,
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

const MAX_ID_CHARS = 128;
const MAX_TYPE_CHARS = 64;
const MODES: readonly AiMode[] = ['ask', 'edit'];
const SCOPES: readonly AiContextScope[] = ['selection', 'document', 'none'];
const ROLES: readonly AiChatTurn['role'][] = ['user', 'assistant'];

const invalid = (detail: string) => new RequestError(400, 'provider', `The AI request was not valid: ${detail}.`);
const tooLarge = (message: string) => new RequestError(413, 'too_large', message);

function asObject(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function asArray(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw invalid(`${name} must be an array`);
  return value;
}

function asString(value: unknown, name: string): string {
  if (typeof value !== 'string') throw invalid(`${name} must be a string`);
  return value;
}

function asShortString(value: unknown, name: string, max: number): string {
  const text = asString(value, name);
  if (!text || text.length > max) throw invalid(`${name} must have 1 to ${max} characters`);
  return text;
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  const match = allowed.find((item) => item === value);
  if (match === undefined) throw invalid(`${name} must be one of ${allowed.join(', ')}`);
  return match;
}

/** Returns a copy holding only the known fields, or throws `RequestError`. */
export function parseAiRequest(body: unknown, limits: AiLimits = DEFAULT_AI_LIMITS): AiRequest {
  const root = asObject(body, 'the body');
  const mode = asEnum(root.mode, MODES, 'mode');

  const instruction = asString(root.instruction, 'instruction');
  if (!instruction.trim()) throw invalid('instruction must not be empty');
  if (instruction.length > limits.maxInstructionChars) {
    throw tooLarge(`Your message is too long. The limit is ${limits.maxInstructionChars} characters.`);
  }

  const rawHistory = asArray(root.history, 'history');
  if (rawHistory.length > limits.maxHistoryTurns) {
    throw tooLarge('This chat is too long to continue. Start a new chat.');
  }
  const history = rawHistory.map((item, index): AiChatTurn => {
    const turn = asObject(item, `history[${index}]`);
    return {
      role: asEnum(turn.role, ROLES, `history[${index}].role`),
      content: asString(turn.content, `history[${index}].content`),
    };
  });

  const context = asObject(root.context, 'context');
  const scope = asEnum(context.scope, SCOPES, 'context.scope');
  const rawBlocks = asArray(context.blocks, 'context.blocks');
  if (scope === 'none' && rawBlocks.length > 0) throw invalid('context.blocks must be empty when the scope is none');
  if (rawBlocks.length > limits.maxBlocks) {
    throw tooLarge(`Too much text was sent to the AI. The limit is ${limits.maxBlocks} blocks. Select less text.`);
  }
  const ids = new Set<string>();
  const blocks = rawBlocks.map((item, index): AiContextBlock => {
    const name = `context.blocks[${index}]`;
    const block = asObject(item, name);
    const id = asShortString(block.id, `${name}.id`, MAX_ID_CHARS);
    if (ids.has(id)) throw invalid('context.blocks must have unique ids');
    ids.add(id);
    return {
      id,
      type: asShortString(block.type, `${name}.type`, MAX_TYPE_CHARS),
      text: asString(block.text, `${name}.text`),
    };
  });

  const total =
    instruction.length +
    history.reduce((sum, turn) => sum + turn.content.length, 0) +
    blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (total > limits.maxTotalChars) {
    throw tooLarge(
      `Too much text was sent to the AI. The limit is ${limits.maxTotalChars} characters. Select less text or start a new chat.`,
    );
  }

  return { mode, instruction, history, context: { scope, blocks } };
}

/** Upper bound for the JSON body, so an oversized one is never fully buffered. */
export function maxBodyBytes(limits: AiLimits): number {
  // Up to 4 bytes per character covers UTF-8 and common escapes; the rest is JSON structure and ids.
  return limits.maxTotalChars * 4 + limits.maxBlocks * 512 + limits.maxHistoryTurns * 64 + 4_096;
}

export async function readJsonBody(request: Request, limits: AiLimits): Promise<unknown> {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    throw invalid('the content type must be application/json');
  }
  const max = maxBodyBytes(limits);
  const oversized = () => tooLarge('Too much text was sent to the AI. Select less text or start a new chat.');
  if (Number(request.headers.get('content-length')) > max) throw oversized();

  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw oversized();
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();

  try {
    return JSON.parse(text);
  } catch {
    throw invalid('the body must be JSON');
  }
}
