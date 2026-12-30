import { createAiRouteHandlers } from '@/server/ai';

export const maxDuration = 300;

export const { GET, POST } = createAiRouteHandlers({
  // The demo has no accounts, so a production build stays closed unless it is opened on purpose.
  // A real host checks its own session here.
  authorize: () => process.env.NODE_ENV !== 'production' || process.env.AI_DEMO_ALLOW_PUBLIC === 'true',
});
