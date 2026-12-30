import {
  AiError,
  type AiAdapter,
  type AiErrorCode,
  type AiRequest,
  type AiResponse,
  type AiRunOptions,
  type AiStatus,
} from '../types';

export interface HttpAiAdapterOptions {
  /** URL of the host's AI route, e.g. "/api/ai". */
  endpoint: string;
  /** Extra headers, e.g. a CSRF or session token. Never a provider key. A function is called per request. */
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
}

const NETWORK_MESSAGE = 'Could not reach the AI service. Check your connection and try again.';
const INVALID_MESSAGE = 'The AI service returned an unexpected response. Try again, or reload the page to sign in again.';
const INTERRUPTED_MESSAGE = 'The AI response was interrupted before it finished. Try again.';

const ERROR_CODES: readonly AiErrorCode[] = [
  'not_configured',
  'auth',
  'rate_limited',
  'too_large',
  'refused',
  'invalid_response',
  'network',
  'provider',
];

export function createHttpAiAdapter({ endpoint, headers }: HttpAiAdapterOptions): AiAdapter {
  async function send(init: RequestInit & { headers: Record<string, string> }): Promise<Response> {
    const extra = typeof headers === 'function' ? await headers() : headers;
    let response: Response;
    try {
      response = await fetch(endpoint, { ...init, cache: 'no-store', headers: { ...extra, ...init.headers } });
    } catch (error) {
      throw toNetworkError(error, init.signal, NETWORK_MESSAGE);
    }
    if (!response.ok) throw await readHttpError(response, init.signal);
    return response;
  }

  return {
    async getStatus() {
      const response = await send({ headers: { Accept: 'application/json' } });
      const status = parseJson(await readText(response));
      if (!isStatus(status)) throw new AiError('invalid_response', INVALID_MESSAGE);
      return status;
    },

    async run(request: AiRequest, { signal, onDelta }: AiRunOptions = {}) {
      const response = await send({
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
        body: JSON.stringify(request),
        signal,
      });

      for await (const line of readLines(response, signal)) {
        const message = parseJson(line);
        if (!isRecord(message)) throw new AiError('invalid_response', INVALID_MESSAGE);
        if (message.type === 'delta' && typeof message.text === 'string') {
          if (request.mode === 'ask') onDelta?.(message.text);
        } else if (message.type === 'error') {
          throw toAiError(message) ?? new AiError('provider', INTERRUPTED_MESSAGE);
        } else if (message.type === 'result') {
          if (!isResponseFor(request, message.response)) throw new AiError('invalid_response', INVALID_MESSAGE);
          return message.response;
        }
      }
      throw toNetworkError(null, signal, INTERRUPTED_MESSAGE);
    },
  };
}

/** Yields non-empty lines. Leaving the loop early cancels the response body. */
async function* readLines(response: Response, signal?: AbortSignal): AsyncGenerator<string> {
  const reader = response.body?.getReader();
  if (!reader) return;
  // One streaming decoder for the whole body, because a chunk can end inside a character.
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await readChunk(reader, signal);
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : (lines.pop() ?? '');
      for (const line of lines) if (line.trim()) yield line;
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>, signal?: AbortSignal) {
  try {
    return await reader.read();
  } catch (error) {
    throw toNetworkError(error, signal, INTERRUPTED_MESSAGE);
  }
}

async function readText(response: Response, signal?: AbortSignal | null): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    throw toNetworkError(error, signal, INTERRUPTED_MESSAGE);
  }
}

/** Aborts always surface with the name "AbortError", even when the caller gave a custom reason. */
function toNetworkError(error: unknown, signal: AbortSignal | null | undefined, message: string): Error {
  if (error instanceof Error && error.name === 'AbortError') return error;
  if (signal?.aborted) return new DOMException('The AI request was cancelled.', 'AbortError');
  return new AiError('network', message);
}

async function readHttpError(response: Response, signal?: AbortSignal | null): Promise<Error> {
  // Proxies and login pages answer with HTML, so only our own JSON shape is shown to the user.
  let body: unknown;
  try {
    body = JSON.parse(await readText(response, signal));
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return error;
  }
  return toAiError(body) ?? errorForStatus(response.status);
}

function errorForStatus(status: number): AiError {
  switch (status) {
    case 401:
    case 403:
      return new AiError('auth', 'You do not have access to AI here. Sign in and try again.');
    case 404:
    case 405:
      return new AiError('not_configured', 'The AI service was not found. Ask your administrator to check its address.');
    case 413:
      return new AiError('too_large', 'Too much text was sent to the AI. Select less text or start a new chat.');
    case 429:
      return new AiError('rate_limited', 'Too many AI requests. Wait a minute and try again.');
    case 502:
    case 503:
    case 504:
      return new AiError('network', 'The AI service is not available right now. Try again in a moment.');
    default:
      return new AiError('provider', 'The AI service had a problem. Try again in a moment.');
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError('invalid_response', INVALID_MESSAGE);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toAiError(value: unknown): AiError | null {
  if (!isRecord(value) || value.type !== 'error' || typeof value.message !== 'string') return null;
  return new AiError(ERROR_CODES.find((code) => code === value.code) ?? 'provider', value.message);
}

function isStatus(value: unknown): value is AiStatus {
  const isNullableString = (item: unknown) => item === null || typeof item === 'string';
  return (
    isRecord(value) &&
    typeof value.configured === 'boolean' &&
    typeof value.mock === 'boolean' &&
    isNullableString(value.provider) &&
    isNullableString(value.model)
  );
}

function isEdit(value: unknown): boolean {
  if (!isRecord(value) || typeof value.blockId !== 'string') return false;
  switch (value.op) {
    case 'delete':
      return true;
    case 'replace':
      return typeof value.text === 'string';
    case 'insert_after':
      return typeof value.text === 'string' && (value.blockType === 'paragraph' || value.blockType === 'heading');
    default:
      return false;
  }
}

/** Also enforces the mode: an `ask` request can never yield edits. */
function isResponseFor(request: AiRequest, value: unknown): value is AiResponse {
  if (!isRecord(value)) return false;
  if (request.mode === 'ask') return value.kind === 'answer' && typeof value.text === 'string';
  return (
    value.kind === 'edit' &&
    typeof value.summary === 'string' &&
    Array.isArray(value.edits) &&
    value.edits.every(isEdit)
  );
}
