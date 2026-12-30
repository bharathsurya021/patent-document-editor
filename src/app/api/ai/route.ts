import { createAiRouteHandlers } from '@/server/ai';
import { isLocalRequest } from '@/server/local';

export const maxDuration = 300;

export const { GET, POST } = createAiRouteHandlers({
  // Used by one person on this computer. A host with accounts checks its session here.
  authorize: isLocalRequest,
});
