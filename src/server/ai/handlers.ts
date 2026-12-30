import 'server-only';
import { AiError, type AiErrorCode, type AiRequest, type AiResponse, type AiStatus } from '../../editor/types';
import { createAnthropicProvider } from './anthropic';
import { resolveAiConfig, type AiConfig, type AiEnv } from './config';
import { sanitizeEditResult } from './editResult';
import { ProviderError, messages, type ProviderErrorDetails } from './errors';
import { createMockProvider } from './mock';
import { createOpenAiProvider } from './openai';
import { isAllowedOrigin } from './origin';
import type { AiProvider } from './provider';
import { DEFAULT_AI_LIMITS, RequestError, parseAiRequest, readJsonBody, type AiLimits } from './validate';

export interface AiRouteLimits extends AiLimits {
  /** Output cap per request, including the model's reasoning. */
  maxOutputTokens?: number;
  timeoutMs: number;
}

/** Safe to log: holds no document text, prompt, credential or raw provider message. */
export interface AiErrorReport extends ProviderErrorDetails {
  code: AiErrorCode;
  errorName: string;
}

export interface AiRouteOptions {
  /**
   * Decides whether the caller may use AI, for GET and POST. Return false for a
   * 401. This is also the place for per-user rate limits and budgets: throw a
   * `RequestError` to answer with your own status, code and message, e.g.
   * `new RequestError(429, 'rate_limited', 'You can continue tomorrow.')`.
   */
  authorize: (request: Request) => boolean | Promise<boolean>;
  limits?: Partial<AiRouteLimits>;
  /** Extra origins that may POST, e.g. "https://app.example.com". The host must add its own CORS headers. */
  allowedOrigins?: readonly string[];
  /** Replaces the provider chosen by environment variables. */
  provider?: AiProvider;
  /** Defaults to `process.env`, read on every request. */
  env?: AiEnv;
  /** Defaults to `console.error`. */
  onError?: (report: AiErrorReport) => void;
}

export interface AiRouteHandlers {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
}

const logError = (details: AiErrorReport) => console.error('[ai] request failed', details);

type StreamLine =
  | { type: 'delta'; text: string }
  | { type: 'result'; response: AiResponse }
  | { type: 'error'; code: AiErrorCode; message: string };

const DEFAULT_TIMEOUT_MS = 300_000;
/** Blank lines keep idle proxies from closing the connection while the model thinks. */
const KEEP_ALIVE_MS = 15_000;

export function createAiRouteHandlers(options: AiRouteOptions): AiRouteHandlers {
  const limits: AiRouteLimits = { ...DEFAULT_AI_LIMITS, timeoutMs: DEFAULT_TIMEOUT_MS, ...options.limits };
  const report = (details: AiErrorReport) => {
    try {
      (options.onError ?? logError)(details);
    } catch {
      // A failing logger must not cost the user the error message.
    }
  };

  function resolveProvider(): AiProvider | { unconfigured: string } {
    if (options.provider) return options.provider;
    const config = resolveAiConfig(options.env);
    return config.kind === 'unconfigured'
      ? { unconfigured: config.message }
      : createProvider(config, limits.maxOutputTokens);
  }

  async function assertAuthorized(request: Request): Promise<void> {
    if (!(await options.authorize(request))) {
      throw new RequestError(401, 'auth', 'You do not have access to AI here. Sign in and try again.');
    }
  }

  async function GET(request: Request): Promise<Response> {
    try {
      await assertAuthorized(request);
      const provider = resolveProvider();
      const status: AiStatus =
        'unconfigured' in provider
          ? { configured: false, provider: null, model: null, mock: false, message: provider.unconfigured }
          : { configured: true, provider: provider.name, model: provider.model, mock: provider.mock };
      return json(200, status);
    } catch (error) {
      return errorResponse(error, report);
    }
  }

  async function POST(request: Request): Promise<Response> {
    try {
      if (!isAllowedOrigin(request, options.allowedOrigins)) {
        throw new RequestError(403, 'auth', 'AI requests from another website are not allowed.');
      }
      await assertAuthorized(request);
      const provider = resolveProvider();
      if ('unconfigured' in provider) {
        return json(503, { type: 'error', code: 'not_configured', message: provider.unconfigured });
      }
      const aiRequest = parseAiRequest(await readJsonBody(request, limits), limits);
      return streamResponse(provider, aiRequest, request.signal, limits.timeoutMs, report);
    } catch (error) {
      return errorResponse(error, report);
    }
  }

  return { GET, POST };
}

function createProvider(config: Exclude<AiConfig, { kind: 'unconfigured' }>, maxOutputTokens?: number): AiProvider {
  switch (config.kind) {
    case 'anthropic':
      return createAnthropicProvider({ apiKey: config.apiKey, model: config.model, maxOutputTokens });
    case 'openai':
      return createOpenAiProvider({ apiKey: config.apiKey, model: config.model, maxOutputTokens });
    case 'mock':
      return createMockProvider();
  }
}

async function runProvider(
  provider: AiProvider,
  request: AiRequest,
  signal: AbortSignal,
  onDelta: (text: string) => void,
): Promise<AiResponse> {
  if (request.mode === 'edit') {
    return sanitizeEditResult(await provider.edit(request, { signal }), request.context.blocks);
  }
  const text = await provider.ask(request, { signal, onDelta });
  if (!text.trim()) throw new ProviderError('invalid_response', messages.invalidResponse);
  return { kind: 'answer', text };
}

function streamResponse(
  provider: AiProvider,
  request: AiRequest,
  clientSignal: AbortSignal,
  timeoutMs: number,
  report: (details: AiErrorReport) => void,
): Response {
  const encoder = new TextEncoder();
  const disconnect = new AbortController();
  const timeout = new AbortController();
  const signal = AbortSignal.any([clientSignal, disconnect.signal, timeout.signal]);
  const clientGone = () => clientSignal.aborted || disconnect.signal.aborted;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (line: string) => {
        if (!clientGone()) controller.enqueue(encoder.encode(`${line}\n`));
      };
      const send = (line: StreamLine) => write(JSON.stringify(line));
      const keepAlive = setInterval(() => write(''), KEEP_ALIVE_MS);
      const timer = setTimeout(() => timeout.abort(), timeoutMs);

      runProvider(provider, request, signal, (text) => send({ type: 'delta', text }))
        .then((response) => send({ type: 'result', response }))
        .catch((cause: unknown) => {
          if (clientGone()) return;
          const error = timeout.signal.aborted ? new ProviderError('provider', messages.timeout) : cause;
          send({ type: 'error', ...describeError(error, report) });
        })
        .finally(() => {
          clearInterval(keepAlive);
          clearTimeout(timer);
          if (!disconnect.signal.aborted) controller.close();
        });
    },
    cancel() {
      disconnect.abort();
    },
  });

  return new Response(body, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      // Stops nginx from holding back streamed lines.
      'X-Accel-Buffering': 'no',
    },
  });
}

function describeError(
  error: unknown,
  report: (details: AiErrorReport) => void,
): { code: AiErrorCode; message: string } {
  const known = error instanceof AiError ? error : new ProviderError('provider', messages.unavailable);
  report({
    code: known.code,
    errorName: error instanceof Error ? error.name : typeof error,
    ...(error instanceof ProviderError && error.details),
  });
  return { code: known.code, message: known.message };
}

function errorResponse(error: unknown, report: (details: AiErrorReport) => void): Response {
  if (error instanceof RequestError) {
    return json(error.status, { type: 'error', code: error.code, message: error.message });
  }
  return json(500, { type: 'error', ...describeError(error, report) });
}

function json(status: number, body: AiStatus | StreamLine): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
