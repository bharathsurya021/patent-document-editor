'use client';

import { useState } from 'react';
import { messageOf } from './documents/api';
import { signOut } from './account/api';

/** Who is signed in, and the way out. */
export function AccountMenu({ user }: { user: { name: string; email: string } }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const leave = async () => {
    setPending(true);
    setError('');
    try {
      await signOut();
      window.location.assign('/sign-in');
    } catch (cause) {
      setError(messageOf(cause));
      setPending(false);
    }
  };

  return (
    <div className="app-user">
      <span className="app-user__who" title={`${user.name}, ${user.email}`}>
        <strong>{user.name}</strong>
        <small>{user.email}</small>
      </span>
      <button type="button" className="app-button" disabled={pending} onClick={() => void leave()}>
        {pending ? 'Signing out…' : 'Sign out'}
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
