import 'server-only';
import { betterAuth } from 'better-auth';
import { databasePool } from '../db';
import { appUrl } from '../requestOrigin';

const DAY = 24 * 60 * 60;

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set. Add a long random value to .env, see .env.example.');
  return betterAuth({
    appName: 'Documents',
    baseURL: appUrl(),
    secret,
    database: databasePool(),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    // A fixed time: server pages read the session but cannot send the browser a renewed cookie.
    session: { expiresIn: 30 * DAY, disableSessionRefresh: true },
    rateLimit: { enabled: true, storage: 'database' },
    advanced: {
      // Next.js passes on an X-Forwarded-For that the client made up, so a new value per try would avoid the
      // rate limit. Without a trusted header all clients share one limit. A host behind a proxy names here
      // the header that its proxy always overwrites.
      ipAddress: { ipAddressHeaders: [] },
    },
    telemetry: { enabled: false },
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

/** Created on first use, so that a build needs no settings. */
export const auth = () => (instance ??= createAuth());
