import { describe, expect, it } from 'vitest';
import { NETWORK_ONLY_PAGES } from '../pwa-routes.ts';

const network = (path: string) => NETWORK_ONLY_PAGES.some(r => r.test(path));

describe('pages the service worker leaves to the network', () => {
  it('are the API and the whole Cloudflare Access sign-in', () => {
    for (const p of ['/api/login?to=%23%2F', '/cdn-cgi/access/authorized?nonce=x', '/cdn-cgi/access/logout']) expect(network(p), p).toBe(true);
  });
  it('the app itself still opens offline', () => {
    for (const p of ['/', '/?demo=1', '/index.html']) expect(network(p), p).toBe(false);
  });
});
