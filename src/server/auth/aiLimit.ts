import type { Queryable } from '../db';

const DEFAULT_LIMIT = 100;
const HOUR = 60 * 60 * 1000;

/** Requests per user and day. Zero turns AI off; anything but a whole number means the default. */
export function aiDailyLimit(): number {
  const value = process.env.AI_DAILY_LIMIT;
  return value && /^\d{1,9}$/.test(value) ? Number(value) : DEFAULT_LIMIT;
}

/** Counts one request, or returns false when the day's limit is used up. Days are UTC. */
export async function countAiRequest(database: Queryable, userId: string, limit: number, now = new Date()): Promise<boolean> {
  // One statement, so that requests at the same moment cannot both take the last place.
  const { rows } = await database.query(
    `insert into ai_usage (user_id, day, requests)
     select $1::text, $2::date, 1 where $3::integer > 0
     on conflict (user_id, day) do update set requests = ai_usage.requests + 1 where ai_usage.requests < $3::integer
     returning requests`,
    [userId, now.toISOString().slice(0, 10), limit],
  );
  return rows.length > 0;
}

export function aiLimitMessage(limit: number, now = new Date()): string {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const hours = Math.ceil((midnight - now.getTime()) / HOUR);
  return `You have used your ${limit} AI requests for today. The count starts again at midnight UTC, in less than ${hours} ${hours === 1 ? 'hour' : 'hours'}.`;
}
