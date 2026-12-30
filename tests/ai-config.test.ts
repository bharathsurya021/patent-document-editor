import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ANTHROPIC_MODEL, resolveAiConfig } from '@/server/ai/config';

afterEach(() => vi.unstubAllEnvs());

describe('resolveAiConfig', () => {
  it('names the variables to set when nothing is configured', () => {
    const config = resolveAiConfig({});
    expect(config).toMatchObject({ kind: 'unconfigured' });
    expect(JSON.stringify(config)).toMatch(/AI_PROVIDER.*ANTHROPIC_API_KEY.*OPENAI_API_KEY/);
  });

  it('never picks a provider, or the mock, without AI_PROVIDER', () => {
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: 'k', NODE_ENV: 'development' }).kind).toBe('unconfigured');
  });

  it('defaults the Anthropic model but not the OpenAI one', () => {
    expect(resolveAiConfig({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' })).toMatchObject({
      kind: 'anthropic',
      model: DEFAULT_ANTHROPIC_MODEL,
    });
    expect(resolveAiConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'k' })).toEqual({
      kind: 'unconfigured',
      message: expect.stringContaining('OPENAI_MODEL'),
    });
    expect(resolveAiConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'k', OPENAI_MODEL: 'm' })).toMatchObject({
      kind: 'openai',
      model: 'm',
    });
  });

  it('treats a blank key as missing', () => {
    expect(resolveAiConfig({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: '  ' }).kind).toBe('unconfigured');
  });

  it('does not echo a key pasted into AI_PROVIDER', () => {
    expect(JSON.stringify(resolveAiConfig({ AI_PROVIDER: 'sk-secret' }))).not.toContain('sk-secret');
  });

  it('runs the mock outside production only', () => {
    expect(resolveAiConfig({ AI_PROVIDER: 'mock', NODE_ENV: 'development' }).kind).toBe('mock');
    expect(resolveAiConfig({ AI_PROVIDER: 'mock', NODE_ENV: 'production' }).kind).toBe('unconfigured');
    vi.stubEnv('NODE_ENV', 'production');
    expect(resolveAiConfig({ AI_PROVIDER: 'mock' }).kind).toBe('unconfigured');
  });
});
