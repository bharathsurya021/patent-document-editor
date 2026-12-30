import type { AiRequest } from '../../editor/types';

export interface AiProviderCallOptions {
  signal: AbortSignal;
}

export interface AiProviderAskOptions extends AiProviderCallOptions {
  onDelta: (text: string) => void;
}

/**
 * One AI backend. Implementations throw `AiError` (or `ProviderError`) for
 * expected failures and let abort errors propagate.
 */
export interface AiProvider {
  /** Display name, e.g. "Anthropic Claude". */
  readonly name: string;
  readonly model: string;
  readonly mock: boolean;
  /** Streams answer text through `onDelta` and resolves to the full answer. */
  ask(request: AiRequest, options: AiProviderAskOptions): Promise<string>;
  /**
   * Resolves to the model's `{ summary, edits }` JSON. The caller treats it as
   * untrusted: see `sanitizeEditResult`.
   */
  edit(request: AiRequest, options: AiProviderCallOptions): Promise<unknown>;
}
