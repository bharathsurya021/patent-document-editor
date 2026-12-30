import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import type { AiRequest } from '@/editor/types';
import { createAnthropicProvider } from '@/server/ai/anthropic';
import { createOpenAiProvider } from '@/server/ai/openai';

const ask: AiRequest = {
  mode: 'ask',
  instruction: 'What is this?',
  history: [],
  context: { scope: 'selection', blocks: [{ id: 'a', type: 'paragraph', text: 'Text' }] },
};
const edit: AiRequest = { ...ask, mode: 'edit' };
const RAW = 'raw provider detail';

type Event = { type: string } & Record<string, unknown>;

/** A real SDK client over a fake network, so the SDK's own parsing and error classes are exercised. */
function fakeNetwork(respond: () => Response) {
  const bodies: Record<string, unknown>[] = [];
  const headers: Headers[] = [];
  const fetch = async (_url: unknown, init?: RequestInit) => {
    init?.signal?.throwIfAborted();
    bodies.push(JSON.parse(String(init?.body)));
    headers.push(new Headers(init?.headers));
    return respond();
  };
  return { fetch, bodies, headers };
}

const sse = (events: Event[]) =>
  new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const httpError = (status: number, error: Record<string, unknown> = {}) => () =>
  Response.json({ type: 'error', error: { message: RAW, ...error } }, { status });

async function collect(provider: ReturnType<typeof createAnthropicProvider>, request: AiRequest) {
  const deltas: string[] = [];
  const signal = new AbortController().signal;
  const result =
    request.mode === 'ask'
      ? await provider.ask(request, { signal, onDelta: (text) => deltas.push(text) })
      : await provider.edit(request, { signal });
  return { deltas, result };
}

describe('Anthropic provider', () => {
  const setup = (respond: () => Response) => {
    const network = fakeNetwork(respond);
    const client = new Anthropic({ apiKey: 'test', maxRetries: 0, fetch: network.fetch });
    return { ...network, provider: createAnthropicProvider({ apiKey: 'test', model: 'claude-opus-5-6', client }) };
  };
  const reply = (texts: string[], stopReason = 'end_turn') => () =>
    sse([
      {
        type: 'message_start',
        message: {
          id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [],
          stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
      ...texts.flatMap((text, index): Event[] => [
        { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index, delta: { type: 'text_delta', text } },
        { type: 'content_block_stop', index },
      ]),
      { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ]);

  it('streams an answer and sends the expected request', async () => {
    const { provider, bodies, headers } = setup(reply(['Hel', 'lo']));
    expect(await collect(provider, ask)).toEqual({ deltas: ['Hel', 'lo'], result: 'Hello' });
    expect(bodies[0]).toMatchObject({
      model: 'claude-opus-5-6',
      stream: true,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      fallbacks: 'default',
    });
    expect(bodies[0]?.output_config).not.toHaveProperty('format');
    expect(headers[0]?.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
  });

  it('requests a schema for edits and parses the last text block', async () => {
    const { provider, bodies } = setup(reply(['ignored', '{"summary":"S","edits":[]}']));
    expect((await collect(provider, edit)).result).toEqual({ summary: 'S', edits: [] });
    expect(bodies[0]).toMatchObject({ output_config: { format: { type: 'json_schema' } } });
  });

  it.each([
    ['refusal', 'refused'],
    ['max_tokens', 'too_large'],
    ['model_context_window_exceeded', 'too_large'],
    ['schema_enforcement_failed', 'invalid_response'],
  ])('maps stop reason %s to %s without using the output', async (reason, code) => {
    await expect(collect(setup(reply(['{"summary":"S"'], reason)).provider, edit)).rejects.toMatchObject({ code });
  });

  it('rejects unparseable JSON', async () => {
    await expect(collect(setup(reply(['{'])).provider, edit)).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it.each([
    [400, 'provider'],
    [401, 'auth'],
    [402, 'provider'],
    [403, 'auth'],
    [404, 'provider'],
    [413, 'too_large'],
    [429, 'rate_limited'],
    [500, 'provider'],
    [529, 'rate_limited'],
  ])('maps HTTP %i to %s and hides the raw message', async (status, code) => {
    const error = await collect(setup(httpError(status)).provider, ask).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ name: 'AiError', code, details: { status } });
    expect(String(error)).not.toContain(RAW);
  });

  it('maps an error event inside the stream', async () => {
    const respond = () => sse([{ type: 'error', error: { type: 'overloaded_error', message: RAW } }]);
    await expect(collect(setup(respond).provider, ask)).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('maps connection failures and leaves aborts alone', async () => {
    const down = setup(() => { throw new TypeError('fetch failed'); });
    await expect(collect(down.provider, ask)).rejects.toMatchObject({ code: 'network' });
    const { provider } = setup(reply(['x']));
    await expect(provider.edit(edit, { signal: AbortSignal.abort() })).rejects.toBeInstanceOf(Anthropic.APIUserAbortError);
  });
});

describe('OpenAI provider', () => {
  const setup = (respond: () => Response) => {
    const network = fakeNetwork(respond);
    const client = new OpenAI({ apiKey: 'test', maxRetries: 0, fetch: network.fetch });
    return { ...network, provider: createOpenAiProvider({ apiKey: 'test', model: 'test-model', client }) };
  };
  const message = (content: Record<string, unknown>[]) => [{ type: 'message', id: 'm', role: 'assistant', content }];
  const finish = (status: string, response: Record<string, unknown>, deltas: string[] = []) => () =>
    sse([
      ...deltas.map((delta): Event => ({ type: 'response.output_text.delta', delta })),
      { type: `response.${status}`, response: { id: 'r', status, output: [], ...response } },
    ]);

  it('streams an answer without storing it', async () => {
    const { provider, bodies } = setup(
      finish('completed', { output: message([{ type: 'output_text', text: 'Hello' }]) }, ['Hel', 'lo']),
    );
    expect(await collect(provider, ask)).toEqual({ deltas: ['Hel', 'lo'], result: 'Hello' });
    expect(bodies[0]).toMatchObject({ model: 'test-model', stream: true, store: false });
  });

  it('requests a strict schema for edits', async () => {
    const text = '{"summary":"S","edits":[]}';
    const { provider, bodies } = setup(finish('completed', { output: message([{ type: 'output_text', text }]) }));
    expect((await collect(provider, edit)).result).toEqual({ summary: 'S', edits: [] });
    expect(bodies[0]).toMatchObject({ text: { format: { type: 'json_schema', strict: true } } });
  });

  it.each([
    ['a refusal', finish('completed', { output: message([{ type: 'refusal', refusal: RAW }]) }), 'refused'],
    ['a content filter', finish('incomplete', { incomplete_details: { reason: 'content_filter' } }), 'refused'],
    ['a cut-off', finish('incomplete', { incomplete_details: { reason: 'max_output_tokens' } }), 'too_large'],
    ['a failure', finish('failed', { error: { code: 'server_error', message: RAW } }), 'provider'],
    ['a stream with no result', () => sse([]), 'provider'],
    ['HTTP 401', httpError(401), 'auth'],
    ['HTTP 404', httpError(404), 'provider'],
    ['HTTP 429', httpError(429), 'rate_limited'],
    ['an empty balance', httpError(429, { code: 'insufficient_quota' }), 'provider'],
    ['a long prompt', httpError(400, { code: 'context_length_exceeded' }), 'too_large'],
    ['HTTP 500', httpError(500), 'provider'],
    ['no connection', () => { throw new TypeError('fetch failed'); }, 'network'],
  ])('maps %s', async (_, respond, code) => {
    const error = await collect(setup(respond).provider, edit).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ name: 'AiError', code });
    expect(String(error)).not.toContain(RAW);
  });
});
