import { createAiRouteHandlers, RequestError } from '@/server/ai';
import { aiDailyLimit, aiLimitMessage, countAiRequest } from '@/server/auth/aiLimit';
import { currentUser } from '@/server/auth/session';
import { database } from '@/server/db';

export const maxDuration = 300;

export const { GET, POST } = createAiRouteHandlers({ authorize });

async function authorize(request: Request): Promise<boolean> {
  const user = await currentUser(request.headers);
  if (!user) return false;
  const limit = aiDailyLimit();
  if (request.method === 'POST' && !(await countAiRequest(database(), user.id, limit))) {
    throw new RequestError(429, 'rate_limited', aiLimitMessage(limit));
  }
  return true;
}
