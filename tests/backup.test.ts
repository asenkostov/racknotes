// Nightly copy to Google Drive: who may read it, and that a copy restores into an empty database.
import { describe, expect, it } from 'vitest';
import app from '../src/worker/index.ts';
import { putBlob, sha256Hex, sync } from '../src/worker/store.ts';
import { fakeD1 } from './helpers/fake-d1.js';
// @ts-expect-error plain .mjs script, no types
import { check, photoFile, readCopy } from '../scripts/backup-restore.mjs';

const strict = { ACCESS_TEAM: 'https://t.cloudflareaccess.com', ACCESS_AUD: 'aud' };

describe('backup routes', () => {
  it('are closed without BACKUP_CLIENT_ID, and to people and unsigned requests in strict mode', async () => {
    expect((await app.request('/api/backup/records', {}, { DEV_USER: 'a@x' })).status).toBe(403);
    const env = { ...strict, BACKUP_CLIENT_ID: 'abc.access' };
    const tries: Record<string, string>[] = [{}, { 'Cf-Access-Authenticated-User-Email': 'a@x' }, { 'Cf-Access-Jwt-Assertion': 'x.y.z' }];
    for (const headers of tries)
      expect((await app.request('/api/backup/records', { headers }, env)).status).toBe(403);
  });

  it('a service token does not open the rest of the API', async () => {
    const res = await app.request('/api/sync', { method: 'POST', body: '{}' }, { ...strict, BACKUP_CLIENT_ID: 'abc.access' });
    expect(res.status).toBe(401);
  });
});

describe('copy and restore', () => {
  it('a copy from the API loads into an empty database with the same counts', async () => {
    const DB = fakeD1();
    const PHOTOS = fakeD1();
    const t = '2026-12-28T00:00:00Z';
    const rec = (table: string, id: string, data: object, deleted = false) =>
      ({ table, id, baseVersion: 0, deleted, data: { id, createdAt: t, updatedAt: t, surveyId: 's1', ...data } });
    const r1 = await sync(DB, PHOTOS, 'a@x', 0, [
      rec('surveys', 's1', { tenant: 'Клиент ООД', site: 'Офис' }),
      rec('racks', 'r1', { roomId: 'rm1', name: 'R01', uHeight: 42 }),
      rec('devices', 'd1', { rackId: 'r1', name: "SW-'01'", position: 10 }),
      rec('devices', 'd2', { rackId: 'r1', name: 'X', position: 11 })
    ] as never);
    expect(r1.applied).toHaveLength(4);
    await sync(DB, PHOTOS, 'a@x', r1.cursor, [{ table: 'devices', id: 'd2', baseVersion: 1, deleted: true, data: null }] as never);
    const bytes = new TextEncoder().encode('снимка').buffer as ArrayBuffer;
    const hash = await sha256Hex(bytes);
    await putBlob(PHOTOS, hash, 'image/jpeg', bytes, 'a@x');

    const env = { DEV_USER: 'dev@local', BACKUP_CLIENT_ID: 'local', DB, PHOTOS };
    const recRes = await app.request('/api/backup/records', {}, env);
    expect(recRes.status).toBe(200);
    expect(recRes.headers.get('Cache-Control')).toBe('no-store');
    const copy = readCopy(await recRes.text());
    const list = (await (await app.request('/api/backup/photos', {}, env)).json()) as { photos: { hash: string; mime: string; size: number }[] };
    expect(list.photos).toMatchObject([{ hash, mime: 'image/jpeg', size: bytes.byteLength }]);
    const photo = await app.request('/api/backup/photos/' + hash, {}, env);
    const files = [
      photoFile(`${hash}.jpg`, new Uint8Array(await photo.arrayBuffer())),
      photoFile(`${'0'.repeat(64)}.jpg`, new TextEncoder().encode('повредена')), // name does not match the content
      photoFile('desktop.ini', new Uint8Array())
    ].filter(Boolean);
    const r = await check(copy, files);
    expect(r).toMatchObject({ total: 4, deleted: 1, byTable: { devices: 1, racks: 1, surveys: 1 }, photos: 1, photoBytes: bytes.byteLength, badPhotos: ['0'.repeat(64)] });
  });
});
