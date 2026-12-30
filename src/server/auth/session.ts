import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from './auth';

export interface User {
  id: string;
  name: string;
  email: string;
}

/** The signed-in user, or null. */
export async function currentUser(headers: Headers): Promise<User | null> {
  const session = await auth().api.getSession({ headers });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}

/** For server pages: whoever is not signed in goes to the sign-in page. */
export async function requireUser(): Promise<User> {
  return (await currentUser(await headers())) ?? redirect('/sign-in');
}
