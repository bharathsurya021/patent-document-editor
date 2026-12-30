'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** A date in the reader's own format, which only the browser knows. */
export function LocalTime({ value }: { value: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
    () => '',
  );
  return <time dateTime={value}>{text}</time>;
}
