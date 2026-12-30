'use client';

import { useRef, useState, type FormEvent } from 'react';
import { AccountError, MIN_PASSWORD, signIn, signUp, type AccountField } from './api';

interface Problem {
  message: string;
  field?: AccountField;
}

const TEXT = {
  'sign-in': { title: 'Sign in', button: 'Sign in', pending: 'Signing in…' },
  'sign-up': { title: 'Create an account', button: 'Create account', pending: 'Creating account…' },
};

const MISSING: Record<AccountField, string> = {
  name: 'Enter your name.',
  email: 'Enter your e-mail address.',
  password: 'Enter your password.',
};

export function AccountForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const isNew = mode === 'sign-up';
  const text = TEXT[mode];
  const form = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const refuse = (next: Problem) => {
    setProblem(next);
    setPending(false);
    form.current?.querySelector<HTMLInputElement>(`[name="${next.field ?? 'password'}"]`)?.focus();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const value = (field: AccountField) => String(data.get(field) ?? '');
    const name = value('name').trim();
    const email = value('email').trim();
    const password = value('password');

    const missing = isNew && !name ? 'name' : !email ? 'email' : !password ? 'password' : null;
    if (missing) return refuse({ field: missing, message: MISSING[missing] });

    setPending(true);
    setProblem(null);
    try {
      await (isNew ? signUp(name, email, password) : signIn(email, password));
      window.location.replace('/');
    } catch (cause) {
      refuse(cause instanceof AccountError ? cause : { message: 'Something went wrong. Try again.' });
    }
  };

  const invalid = (field: AccountField) =>
    problem?.field === field ? { 'aria-invalid': true, 'aria-errormessage': 'account-problem' } : {};

  return (
    <main className="app-account">
      <h1>{text.title}</h1>
      {/* "post" keeps the password out of the address if the form is sent before the script has loaded. */}
      <form ref={form} method="post" noValidate onSubmit={(event) => void submit(event)}>
        {problem && (
          <p id="account-problem" className="app-notice app-notice--error" role="alert">
            {problem.message}
          </p>
        )}
        {isNew && (
          <div className="app-field">
            <label htmlFor="name">Name</label>
            <input id="name" name="name" autoComplete="name" maxLength={100} required {...invalid('name')} />
          </div>
        )}
        <div className="app-field">
          <label htmlFor="email">E-mail</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete={isNew ? 'email' : 'username'}
            autoCapitalize="none"
            spellCheck={false}
            required
            {...invalid('email')}
          />
        </div>
        <div className="app-field">
          <label htmlFor="password">Password</label>
          <div className="app-field__password">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={isNew ? 'new-password' : 'current-password'}
              autoCapitalize="none"
              spellCheck={false}
              required
              aria-describedby={isNew ? 'password-hint' : undefined}
              {...invalid('password')}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-controls="password"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          {isNew && <small id="password-hint">At least {MIN_PASSWORD} characters</small>}
        </div>
        <button type="submit" className="app-button app-button--primary" aria-disabled={pending}>
          {pending ? text.pending : text.button}
        </button>
      </form>
      <p className="app-account__other">
        {isNew ? 'Already have an account? ' : 'No account yet? '}
        <a href={isNew ? '/sign-in' : '/sign-up'}>{isNew ? 'Sign in' : 'Create an account'}</a>
      </p>
    </main>
  );
}
