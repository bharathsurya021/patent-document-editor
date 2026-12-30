/** Browser side of the account routes. Failures reject with an `AccountError` whose message is for the user. */
export type AccountField = 'name' | 'email' | 'password';

export class AccountError extends Error {
  constructor(
    message: string,
    /** The field to correct, if it is one. */
    readonly field?: AccountField,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

export const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

/** By the error code of Better Auth. */
const PROBLEMS: Record<string, [message: string, field?: AccountField]> = {
  INVALID_EMAIL_OR_PASSWORD: ['The e-mail address or the password is not correct.'],
  INVALID_EMAIL: ['Enter a complete e-mail address, like name@example.com.', 'email'],
  PASSWORD_TOO_SHORT: [`The password needs at least ${MIN_PASSWORD} characters.`, 'password'],
  PASSWORD_TOO_LONG: [`The password can have at most ${MAX_PASSWORD} characters.`, 'password'],
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: ['There is already an account with this e-mail address. Sign in instead.', 'email'],
};

async function send(path: string, body: Record<string, string>): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AccountError('The application could not be reached. Check your connection, then try again.');
  }
  if (response.ok) return;
  if (response.status === 429) throw new AccountError('Too many attempts. Wait a little, then try again.');
  const { code } = (await response.json().catch(() => ({}))) as { code?: string };
  const [message, field] = PROBLEMS[code ?? ''] ?? ['Something went wrong on the server. Try again.'];
  throw new AccountError(message, field);
}

export const signUp = (name: string, email: string, password: string) => send('sign-up/email', { name, email, password });
export const signIn = (email: string, password: string) => send('sign-in/email', { email, password });
export const signOut = () => send('sign-out', {});
