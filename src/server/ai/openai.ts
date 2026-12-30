import 'server-only';
import OpenAI from 'openai';
import type { AiRequest } from '../../editor/types';
import { EDIT_SCHEMA, parseEditJson } from './editResult';
import { ProviderError, messages } from './errors';
import { buildSystemPrompt, buildTurns } from './prompt';
import type { AiProvider } from './provider';

export interface OpenAiProviderOptions {
  apiKey: string;
  model: string;
  /** Includes reasoning tokens. Omit to use the model's own maximum. */
  maxOutputTokens?: number;
  /** For tests or a customised SDK client. */
  client?: OpenAI;
}

type OpenAiResponse = OpenAI.Responses.Response;

export function createOpenAiProvider(options: OpenAiProviderOptions): AiProvider {
  const client = options.client ?? new OpenAI({ apiKey: options.apiKey });

  async function run(
    request: AiRequest,
    signal: AbortSignal,
    onDelta?: (text: string) => void,
  ): Promise<string> {
    try {
      const stream = await client.responses.create(
        {
          model: options.model,
          instructions: buildSystemPrompt(request.mode),
          input: buildTurns(request),
          stream: true,
          // Documents are the host's data: do not keep them in OpenAI's response storage.
          store: false,
          ...(options.maxOutputTokens && { max_output_tokens: options.maxOutputTokens }),
          ...(request.mode === 'edit' && {
            text: { format: { type: 'json_schema', name: 'document_edits', strict: true, schema: EDIT_SCHEMA } },
          }),
        },
        { signal },
      );

      let final: OpenAiResponse | undefined;
      for await (const event of stream) {
        if (event.type === 'response.output_text.delta') onDelta?.(event.delta);
        else if (event.type === 'error') throw codeToError(event.code);
        else if (
          event.type === 'response.completed' ||
          event.type === 'response.incomplete' ||
          event.type === 'response.failed'
        ) {
          final = event.response;
        }
      }
      // The SDK ends the iteration quietly when the request is aborted.
      signal.throwIfAborted();
      if (!final) throw new ProviderError('provider', messages.unavailable);
      return readText(final);
    } catch (error) {
      throw mapOpenAiError(error);
    }
  }

  return {
    name: 'OpenAI',
    model: options.model,
    mock: false,
    ask: (request, { signal, onDelta }) => run(request, signal, onDelta),
    edit: async (request, { signal }) => parseEditJson(await run(request, signal)),
  };
}

function readText(response: OpenAiResponse): string {
  if (response.status === 'failed') throw codeToError(response.error?.code);
  if (response.status === 'incomplete') {
    switch (response.incomplete_details?.reason) {
      case 'content_filter':
        throw new ProviderError('refused', messages.refused);
      case 'max_output_tokens':
        throw new ProviderError('too_large', messages.cutOff);
      default:
        throw new ProviderError('invalid_response', messages.invalidResponse);
    }
  }
  const parts = response.output.flatMap((item) => (item.type === 'message' ? item.content : []));
  if (parts.some((part) => part.type === 'refusal')) throw new ProviderError('refused', messages.refused);
  return parts.map((part) => (part.type === 'output_text' ? part.text : '')).join('');
}

function codeToError(code: string | null | undefined, details = {}): ProviderError {
  switch (code) {
    case 'rate_limit_exceeded':
      return new ProviderError('rate_limited', messages.rateLimited, details);
    case 'insufficient_quota':
      return new ProviderError('provider', messages.billing, details);
    case 'context_length_exceeded':
      return new ProviderError('too_large', messages.tooLarge, details);
    case 'bio_policy':
    case 'misalignment_policy_violation':
      return new ProviderError('refused', messages.refused, details);
    default:
      return new ProviderError('provider', messages.unavailable, details);
  }
}

/** Returns the error to throw. Abort errors and our own errors pass through unchanged. */
export function mapOpenAiError(error: unknown): unknown {
  if (error instanceof OpenAI.APIUserAbortError) return error;
  if (error instanceof OpenAI.APIConnectionError) return new ProviderError('network', messages.network);
  if (!(error instanceof OpenAI.APIError)) {
    return error instanceof OpenAI.OpenAIError ? new ProviderError('provider', messages.unavailable) : error;
  }

  const details = { status: error.status, requestId: error.requestID ?? undefined };
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return new ProviderError('auth', messages.auth, details);
  }
  if (error instanceof OpenAI.RateLimitError) {
    // An exhausted balance is also a 429, but waiting does not fix it.
    return codeToError(error.code === 'insufficient_quota' ? error.code : 'rate_limit_exceeded', details);
  }
  if (error.status === 413) return new ProviderError('too_large', messages.tooLarge, details);
  if (error instanceof OpenAI.NotFoundError) return new ProviderError('provider', messages.model, details);
  if (error instanceof OpenAI.BadRequestError && error.code !== 'context_length_exceeded') {
    return new ProviderError('provider', messages.badRequest, details);
  }
  return codeToError(error.code, details);
}
