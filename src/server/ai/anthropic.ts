import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import type { AiRequest } from '../../editor/types';
import { EDIT_SCHEMA, parseEditJson } from './editResult';
import { ProviderError, messages } from './errors';
import { buildSystemPrompt, buildTurns } from './prompt';
import type { AiProvider } from './provider';

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  /** Includes thinking tokens. */
  maxOutputTokens?: number;
  /** For tests or a customised SDK client. */
  client?: Anthropic;
}

const DEFAULT_MAX_TOKENS = 64_000;

export function createAnthropicProvider(options: AnthropicProviderOptions): AiProvider {
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey });

  async function run(
    request: AiRequest,
    signal: AbortSignal,
    onDelta?: (text: string) => void,
  ): Promise<string[]> {
    try {
      const stream = client.beta.messages.stream(
        {
          model: options.model,
          max_tokens: options.maxOutputTokens ?? DEFAULT_MAX_TOKENS,
          thinking: { type: 'adaptive' },
          output_config: {
            effort: 'medium',
            ...(request.mode === 'edit' && { format: { type: 'json_schema', schema: EDIT_SCHEMA } }),
          },
          // On a safety-classifier decline, the API retries on the model Anthropic recommends.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: buildSystemPrompt(request.mode),
          messages: buildTurns(request),
        },
        { signal },
      );
      if (onDelta) stream.on('text', (delta) => onDelta(delta));
      const message = await stream.finalMessage();
      assertComplete(message.stop_reason);
      return message.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
    } catch (error) {
      throw mapAnthropicError(error);
    }
  }

  return {
    name: 'Anthropic Claude',
    model: options.model,
    mock: false,
    // After a mid-answer fallback, the second model continues the text of the first.
    ask: async (request, { signal, onDelta }) => (await run(request, signal, onDelta)).join(''),
    edit: async (request, { signal }) => parseEditJson((await run(request, signal)).at(-1)),
  };
}

function assertComplete(reason: Anthropic.Beta.BetaStopReason | null): void {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return;
    case 'refusal':
      throw new ProviderError('refused', messages.refused);
    case 'max_tokens':
      throw new ProviderError('too_large', messages.cutOff);
    case 'model_context_window_exceeded':
      throw new ProviderError('too_large', messages.tooLarge);
    case 'schema_enforcement_failed':
    default:
      throw new ProviderError('invalid_response', messages.invalidResponse);
  }
}

/** Returns the error to throw. Abort errors and our own errors pass through unchanged. */
export function mapAnthropicError(error: unknown): unknown {
  if (error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.APIConnectionError) return new ProviderError('network', messages.network);
  if (!(error instanceof Anthropic.APIError)) {
    // The SDK wraps a connection that drops mid-stream in a plain AnthropicError.
    return error instanceof Anthropic.AnthropicError ? new ProviderError('provider', messages.unavailable) : error;
  }

  const details = { status: error.status, requestId: error.requestID ?? undefined };
  // `type` is checked too: an error sent inside a stream has no HTTP status, hence no specific class.
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error.type === 'authentication_error' ||
    error.type === 'permission_error'
  ) {
    return new ProviderError('auth', messages.auth, details);
  }
  if (error.status === 402 || error.type === 'billing_error') {
    return new ProviderError('provider', messages.billing, details);
  }
  if (
    error instanceof Anthropic.RateLimitError ||
    error.status === 529 ||
    error.type === 'rate_limit_error' ||
    error.type === 'overloaded_error'
  ) {
    return new ProviderError('rate_limited', messages.rateLimited, details);
  }
  if (error.status === 413) return new ProviderError('too_large', messages.tooLarge, details);
  if (error instanceof Anthropic.NotFoundError) return new ProviderError('provider', messages.model, details);
  if (error instanceof Anthropic.BadRequestError) return new ProviderError('provider', messages.badRequest, details);
  return new ProviderError('provider', messages.unavailable, details);
}
