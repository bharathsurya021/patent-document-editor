import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpAiAdapter } from '@/editor/ai';
import type { AiRequest } from '@/editor/types';

const ask: AiRequest = { mode: 'ask', instruction: 'Q', history: [], context: { scope: 'none', blocks: [] } };
const adapter = createHttpAiAdapter({ endpoint: '/api/ai', headers: async () => ({ 'x-token': 't' }) });

const stubFetch = (respond: (url: string, init: RequestInit) => Response | Promise<Response>) => {
  const mock = vi.fn(respond);
  vi.stubGlobal('fetch', mock);
  return mock;
};
const streamOf = (chunks: Uint8Array[], end: 'close' | 'error' = 'close') =>
  new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks.shift();
        if (chunk) controller.enqueue(chunk);
        else if (end === 'close') controller.close();
        else controller.error(new TypeError('terminated'));
      },
    }),
  );
const bytes = (text: string) => new TextEncoder().encode(text);
const line = (value: unknown) => `${JSON.stringify(value)}\n`;

afterEach(() => vi.unstubAllGlobals());

describe('createHttpAiAdapter', () => {
  it('parses lines split anywhere, even inside a character', async () => {
    const text = 'Zażółć 日本 👍';
    const body = bytes(
      `\n${line({ type: 'delta', text })}${line({ type: 'future' })}${JSON.stringify({ type: 'result', response: { kind: 'answer', text } })}`,
    );
    const mock = stubFetch(() => streamOf(Array.from(body, (byte) => Uint8Array.of(byte))));
    const onDelta = vi.fn();
    await expect(adapter.run(ask, { onDelta })).resolves.toEqual({ kind: 'answer', text });
    expect(onDelta.mock.calls).toEqual([[text]]);
    expect(mock.mock.calls[0]?.[1].headers).toMatchObject({ 'x-token': 't' });
  });

  it('throws the error line it receives', async () => {
    stubFetch(() => streamOf([bytes(line({ type: 'error', code: 'refused', message: 'No.' }))]));
    await expect(adapter.run(ask)).rejects.toMatchObject({ name: 'AiError', code: 'refused', message: 'No.' });
  });

  it.each([
    ['ends without a result', () => streamOf([bytes(line({ type: 'delta', text: 'a' }))]), 'network'],
    ['breaks off', () => streamOf([bytes(line({ type: 'delta', text: 'a' }))], 'error'), 'network'],
    ['is an HTML page', () => new Response('<!doctype html>\n<p>Sign in</p>'), 'invalid_response'],
    [
      'returns edits for a question',
      () => streamOf([bytes(line({ type: 'result', response: { kind: 'edit', summary: '', edits: [] } }))]),
      'invalid_response',
    ],
  ])('fails when the stream %s', async (_, respond, code) => {
    stubFetch(respond);
    await expect(adapter.run(ask)).rejects.toMatchObject({ name: 'AiError', code });
  });

  it.each([
    [401, 'auth'],
    [404, 'not_configured'],
    [413, 'too_large'],
    [429, 'rate_limited'],
    [500, 'provider'],
    [502, 'network'],
  ])('maps an HTML %i page to %s without showing it', async (status, code) => {
    stubFetch(() => new Response('<html>nginx</html>', { status }));
    const error = await adapter.run(ask).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ name: 'AiError', code });
    expect(String(error)).not.toContain('nginx');
  });

  it('maps a network failure', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(adapter.run(ask)).rejects.toMatchObject({ name: 'AiError', code: 'network' });
    await expect(adapter.getStatus()).rejects.toMatchObject({ name: 'AiError', code: 'network' });
  });

  it('surfaces aborts as AbortError, whatever the reason', async () => {
    stubFetch((_url, init) => Promise.reject(init.signal?.reason));
    await expect(adapter.run(ask, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(adapter.run(ask, { signal: AbortSignal.abort('stop') })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects a malformed status', async () => {
    stubFetch(() => Response.json({ configured: 'yes' }));
    await expect(adapter.getStatus()).rejects.toMatchObject({ code: 'invalid_response' });
  });
});
