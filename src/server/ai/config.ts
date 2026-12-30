import 'server-only';

export type AiEnv = Record<string, string | undefined>;

export type AiConfig =
  | { kind: 'anthropic'; apiKey: string; model: string }
  | { kind: 'openai'; apiKey: string; model: string }
  | { kind: 'mock' }
  | { kind: 'unconfigured'; message: string };

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-6';

const unconfigured = (message: string): AiConfig => ({ kind: 'unconfigured', message });

/** Messages name variables only. They never echo a value, which could be a misplaced key. */
export function resolveAiConfig(env: AiEnv = process.env): AiConfig {
  const read = (name: string) => env[name]?.trim() || undefined;

  switch (read('AI_PROVIDER')?.toLowerCase()) {
    case undefined:
      return unconfigured(
        'AI is not configured. On the server, set AI_PROVIDER to "anthropic" (with ANTHROPIC_API_KEY) ' +
          'or "openai" (with OPENAI_API_KEY and OPENAI_MODEL), then restart. See .env.example.',
      );
    case 'anthropic': {
      const apiKey = read('ANTHROPIC_API_KEY');
      if (!apiKey) return unconfigured('AI is not configured. Set ANTHROPIC_API_KEY on the server, then restart.');
      return { kind: 'anthropic', apiKey, model: read('ANTHROPIC_MODEL') ?? DEFAULT_ANTHROPIC_MODEL };
    }
    case 'openai': {
      const apiKey = read('OPENAI_API_KEY');
      const model = read('OPENAI_MODEL');
      if (!apiKey || !model) {
        const missing = [!apiKey && 'OPENAI_API_KEY', !model && 'OPENAI_MODEL'].filter(Boolean).join(' and ');
        return unconfigured(`AI is not configured. Set ${missing} on the server, then restart.`);
      }
      return { kind: 'openai', apiKey, model };
    }
    case 'mock':
      // Also check the real environment, so an injected `env` cannot enable the mock in production.
      if (env.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') {
        return unconfigured(
          'AI is not configured. The mock provider does not run in production. ' +
            'Set AI_PROVIDER to "anthropic" or "openai" on the server.',
        );
      }
      return { kind: 'mock' };
    default:
      return unconfigured('AI is not configured. AI_PROVIDER must be "anthropic", "openai" or "mock" (development only).');
  }
}
