import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { aiDailyLimit, aiLimitMessage, countAiRequest } from '@/server/auth/aiLimit';
import type { Database } from '@/server/db';
import { memoryDatabase } from './stubs/database';

describe('the daily AI limit', () => {
  let database: Database;
  const count = (user: string, limit: number, at = '2026-06-30T12:00:00Z') => countAiRequest(database, user, limit, new Date(at));

  beforeAll(async () => {
    database = await memoryDatabase();
    await database.query(`insert into "user" (id, name, email, "emailVerified") values ('a', 'A', 'a@x.test', false), ('b', 'B', 'b@x.test', false)`);
  }, 60_000);
  afterEach(() => vi.unstubAllEnvs());

  it('counts per user and UTC day', async () => {
    expect([await count('a', 2), await count('a', 2), await count('a', 2)]).toEqual([true, true, false]);
    expect(await count('b', 2)).toBe(true);
    expect(await count('a', 2, '2026-06-30T23:59:59Z')).toBe(false);
    expect(await count('a', 2, '2026-07-01T00:00:00Z')).toBe(true);
  });

  it('allows nothing with a limit of zero', async () => {
    expect(await count('b', 0, '2026-07-02T12:00:00Z')).toBe(false);
  });

  it.each([['', 100], ['7', 7], ['0', 0], ['-1', 100], ['many', 100]])('reads AI_DAILY_LIMIT "%s" as %i', (value, limit) => {
    vi.stubEnv('AI_DAILY_LIMIT', value);
    expect(aiDailyLimit()).toBe(limit);
  });

  it('says when it starts again', () => {
    expect(aiLimitMessage(5, new Date('2026-06-30T18:30:00Z'))).toContain('5 AI requests for today');
    expect(aiLimitMessage(5, new Date('2026-06-30T18:30:00Z'))).toContain('in less than 6 hours.');
    expect(aiLimitMessage(5, new Date('2026-06-30T23:30:00Z'))).toContain('in less than 1 hour.');
  });
});
