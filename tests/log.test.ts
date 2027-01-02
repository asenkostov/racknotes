import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/worker/index.ts';
import { errorText, safePath } from '../src/worker/log.ts';

const strict = { ACCESS_TEAM: 'https://t.cloudflareaccess.com', ACCESS_AUD: 'aud', BACKUP_CLIENT_ID: 'copy.access' };
let spy: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (spy = vi.spyOn(console, 'error').mockImplementation(() => {})));
afterEach(() => vi.restoreAllMocks());
const logged = () => spy.mock.calls.map((c: unknown[]) => c[0]);

describe('what the Worker logs', () => {
  it('a request without a valid token', async () => {
    expect((await app.request('/api/sync', { method: 'POST', body: '{}' }, strict)).status).toBe(401);
    expect(logged()).toEqual([{ event: 'access_denied', method: 'POST', path: '/api/sync', token: 'missing' }]);
  });
  it('a refused nightly copy, without the token', async () => {
    expect((await app.request('/api/backup/records', { headers: { 'Cf-Access-Jwt-Assertion': 'secret.token.value' } }, strict)).status).toBe(403);
    expect(logged()).toEqual([{ event: 'backup_denied', method: 'GET', path: '/api/backup/records', token: 'rejected' }]);
    expect(JSON.stringify(logged())).not.toContain('secret');
  });
  it('Access keys that do not load, for people and for the nightly copy', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '');
    const exp = Math.floor(Date.now() / 1000) + 600;
    const token = `${b64({ alg: 'RS256', kid: 'k' })}.${b64({ iss: strict.ACCESS_TEAM, aud: 'aud', exp, email: 'ivan@example.com' })}.AAAA`;
    for (const path of ['/api/sync', '/api/backup/records']) await app.request(path, { headers: { 'Cf-Access-Jwt-Assertion': token } }, strict);
    vi.unstubAllGlobals();
    expect(logged().map((l: unknown) => (l as { event: string }).event)).toEqual(['access_error', 'access_denied', 'access_error', 'backup_denied']);
    expect(JSON.stringify(logged())).not.toContain('ivan@');
  });
  it('a server error, without the photo hash or the user', async () => {
    const hash = 'a'.repeat(64);
    // No PHOTOS binding: reading the photo throws.
    expect((await app.request('/api/blobs/' + hash, {}, { DEV_USER: 'ivan@example.com' })).status).toBe(500);
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ event: 'http_5xx', method: 'GET', path: '/api/blobs/:id' });
    expect(JSON.stringify(logged())).not.toMatch(/ivan@|aaaa/);
  });
  it('nothing when all is well', async () => {
    await app.request('/api/me', {}, { DEV_USER: 'a@x' });
    expect(logged()).toEqual([]);
  });
  it('hides ids in paths and the input quoted by JSON errors', () => {
    expect(safePath('/api/x/3f2b8c1e-1111-4222-8333-444455556666')).toBe('/api/x/:id');
    let e: unknown;
    try { JSON.parse('{"client": Тайна}'); } catch (x) { e = x; }
    expect(errorText(e)).toBe('SyntaxError');
  });
});
