import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentUser } from '@/server/auth/session';
import { AccountForm } from '../account/AccountForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage() {
  if (await currentUser(await headers())) redirect('/');
  return <AccountForm mode="sign-in" />;
}
