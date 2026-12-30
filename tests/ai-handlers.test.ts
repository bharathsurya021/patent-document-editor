import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpAiAdapter } from '@/editor/ai';
import type { AiRequest } from '@/editor/types';
import { createAiRouteHandlers, RequestError, type AiProvider, type AiRouteOptions } from '@/server/ai';

const request: AiRequest = {
  mode: 'ask',
  instruction: 'What is this about?',
  history: [],
  context: { scope: 'selection', blocks: [{ id: 'a', type: 'paragraph', text: 'It is **very** short. The end.' }] },
};
const mockEnv = { AI_PROVIDER: 'mock', NODE_ENV: 'test' };
const post = (body: unknown = request, headers: Record<string, string> = {}, signal?: AbortSignal) =>
  new Request('http://app.test/api/ai', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin: 'http://app.test', ...headers },
    signal,
  });
const handlers = (options: Partial<AiRouteOptions> = {}) =>
  createAiRouteHandlers({ authorize: () => true, env: mockEnv, ...options });
const provider = (overrides: Partial<AiProvider>): AiProvider => ({
  name: 'Test',
  model: 'test',
  mock: false,
  ask: async () => 'ok',
  edit: async () => ({ summary: '', edits: [] }),
  ...overrides,
});
const lines = async (response: Response) =>
  (await response.text()).split('\n').filter(Boolean).map((line) => JSON.parse(line));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('GET', () => {
  const get = async (options: Partial<AiRouteOptions>) =>
    (await handlers(options).GET(new Request('http://app.test/api/ai'))).json();

  it('reports the mock, and refuses it in production', async () => {
    expect(await get({})).toEqual({ configured: true, provider: 'Mock AI', model: 'mock', mock: true });
    expect(await get({ env: { ...mockEnv, NODE_ENV: 'production' } })).toMatchObject({ configured: false, mock: false });
  });

  it('never includes the key', async () => {
    const status = await get({ env: { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-ant-secret' } });
    expect(status).toEqual({ configured: true, provider: 'Anthropic Claude', model: 'claude-opus-5-6', mock: false });
  });
});

describe('POST', () => {
  it('checks authorization on both methods', async () => {
    const { GET, POST } = handlers({ authorize: async () => false });
    expect((await GET(new Request('http://app.test/api/ai'))).status).toBe(401);
    const response = await POST(post());
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ type: 'error', code: 'auth' });
  });

  it('fails closed when authorize throws', async () => {
    const onError = vi.fn();
    const response = await handlers({ authorize: () => { throw new Error('db secret'); }, onError }).POST(post());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('db secret');
    expect(JSON.stringify(onError.mock.calls)).not.toContain('db secret');
  });

  it('answers with the reason that authorize gives', async () => {
    const onError = vi.fn();
    const authorize = () => { throw new RequestError(429, 'rate_limited', 'Come back tomorrow.'); };
    const response = await handlers({ authorize, onError }).POST(post());
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ type: 'error', code: 'rate_limited', message: 'Come back tomorrow.' });
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([
    ['cross-origin', post(request, { origin: 'http://evil.test' }), {}, 403],
    ['invalid', post({ ...request, mode: 'x' }), {}, 400],
    ['oversized', post(), { limits: { maxTotalChars: 5 } }, 413],
    ['unconfigured', post(), { env: {} }, 503],
  ])('answers a %s request with a JSON error', async (_, input, options, status) => {
    const response = await handlers(options).POST(input);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ type: 'error', message: expect.any(String) });
  });

  it('hides unexpected errors from the client and the log', async () => {
    const onError = vi.fn();
    const failing = provider({ ask: async () => { throw new Error('document text'); } });
    const [error] = await lines(await handlers({ provider: failing, onError }).POST(post()));
    expect(error).toMatchObject({ type: 'error', code: 'provider' });
    expect(JSON.stringify([error, onError.mock.calls])).not.toContain('document text');
  });

  it('times out', async () => {
    const hanging = provider({
      ask: (_, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    });
    const response = await handlers({ provider: hanging, limits: { timeoutMs: 5 }, onError: () => undefined }).POST(post());
    expect(await lines(response)).toEqual([expect.objectContaining({ code: 'provider', message: expect.stringContaining('too long') })]);
  });

  it.each(['request signal', 'stream cancel'])('aborts the provider call on client disconnect (%s)', async (via) => {
    const aborted = vi.fn();
    const onError = vi.fn();
    const hanging = provider({
      ask: (_, { signal, onDelta }) =>
        new Promise((_resolve, reject) => {
          onDelta('a');
          signal.addEventListener('abort', () => { aborted(); reject(signal.reason); });
        }),
    });
    const client = new AbortController();
    const response = await handlers({ provider: hanging, onError }).POST(post(request, {}, client.signal));
    const reader = response.body!.getReader();
    await reader.read();
    if (via === 'request signal') client.abort();
    else await reader.cancel();
    await vi.waitFor(() => expect(aborted).toHaveBeenCalledOnce());
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('handler and adapter together, with the mock', () => {
  const connect = () => {
    const { GET, POST } = handlers();
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      const input = new Request(new URL(url, 'http://app.test'), init);
      return init.method === 'POST' ? POST(input) : GET(input);
    });
    return createHttpAiAdapter({ endpoint: '/api/ai' });
  };

  it('reads the status', async () => {
    expect(await connect().getStatus()).toMatchObject({ configured: true, mock: true });
  });

  it('streams an answer', async () => {
    const deltas: string[] = [];
    const response = await connect().run(request, { onDelta: (text) => deltas.push(text) });
    expect(response).toEqual({ kind: 'answer', text: deltas.join('') });
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join('')).toMatch(/^Mock answer: /);
  });

  it('returns edits without deltas', async () => {
    const onDelta = vi.fn();
    const response = await connect().run({ ...request, mode: 'edit', instruction: 'Shorten' }, { onDelta });
    expect(response).toMatchObject({ kind: 'edit', edits: [{ op: 'replace', blockId: 'a', text: 'It is **very** short.' }] });
    expect(onDelta).not.toHaveBeenCalled();
  });

  it('passes validation errors through, and aborts mid-stream', async () => {
    const adapter = connect();
    await expect(adapter.run({ ...request, instruction: '' })).rejects.toMatchObject({ name: 'AiError', code: 'provider' });
    const controller = new AbortController();
    const run = adapter.run(request, { signal: controller.signal, onDelta: () => controller.abort() });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });
});
