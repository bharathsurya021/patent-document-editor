import { describe, expect, it } from 'vitest';
import { isOwnRequest } from '@/server/requestOrigin';

describe('isOwnRequest', () => {
  const ask = (appUrl: string, method: string, headers: Record<string, string>) =>
    isOwnRequest({ method, headers: new Headers(headers) }, appUrl);
  const LOCAL = 'http://localhost:3000';

  it.each([
    [LOCAL, 'localhost:3000', LOCAL],
    ['http://[::1]:3000', '[::1]:3000', 'http://[::1]:3000'],
    ['https://Docs.example.com/', 'docs.example.com', 'https://docs.example.com'],
    ['https://docs.example.com:443', 'Docs.Example.com', 'https://docs.example.com'],
  ])('accepts its own address %s', (appUrl, host, origin) => {
    expect(ask(appUrl, 'GET', { host })).toBe(true);
    expect(ask(appUrl, 'HEAD', { host })).toBe(true);
    expect(ask(appUrl, 'POST', { host, origin })).toBe(true);
  });

  it.each(['127.0.0.1:3000', '192.168.1.5:3000', 'localhost', 'localhost:4000', 'localhost.example.com:3000'])(
    'refuses the host %s',
    (host) => {
      expect(ask(LOCAL, 'GET', { host })).toBe(false);
      expect(ask(LOCAL, 'POST', { host, origin: LOCAL })).toBe(false);
    },
  );

  it('refuses a request without a host', () => expect(ask(LOCAL, 'GET', {})).toBe(false));

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('refuses %s without its own origin', (method) => {
    const host = 'localhost:3000';
    expect(ask(LOCAL, method, { host })).toBe(false);
    for (const origin of ['null', 'https://example.com', 'http://localhost:4000', 'https://localhost:3000']) {
      expect(ask(LOCAL, method, { host, origin })).toBe(false);
    }
  });
});
