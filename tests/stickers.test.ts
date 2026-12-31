import { describe, expect, it } from 'vitest';
import { csv } from '../src/core/export.ts';
import type { Device, Rack, Room } from '../src/core/model.ts';
import { deviceLabels, rackLabels, rackUrl } from '../src/core/stickers.ts';

const t = '2026-12-31T00:00:00Z';
const origin = 'https://racknotes.example';
const rooms: Room[] = [{ id: 'rm', createdAt: t, updatedAt: t, surveyId: 's', floorId: 'f', name: 'Сървърно' }];
const rack = (id: string, name: string): Rack => ({ id, createdAt: t, updatedAt: t, surveyId: 's', roomId: 'rm', name, uHeight: 42, notes: '' });
const dev = (id: string, extra: Partial<Device> = {}): Device => ({
  id, createdAt: t, updatedAt: t, surveyId: 's', rackId: 'r1', name: id, manufacturer: 'Generic', model: 'M1', role: 'Switch', uHeight: 1,
  position: 10, face: 'front', fullDepth: true, serial: 'SN-' + id, assetTag: '', mgmtIp: '', status: 'confirmed', notes: '', ...extra
});

describe('labels for P-touch', () => {
  it('links a rack label straight to the rack', () => {
    expect(rackUrl(origin + '/', 'r1')).toBe('https://racknotes.example/#/r/r1');
    expect(rackLabels([rack('r10', 'R10'), rack('r2', 'R2')], rooms, origin).rows).toEqual([
      { шкаф: 'R2', помещение: 'Сървърно', U: '42U', qr: 'https://racknotes.example/#/r/r2' },
      { шкаф: 'R10', помещение: 'Сървърно', U: '42U', qr: 'https://racknotes.example/#/r/r10' }
    ]);
  });

  it('lists devices rack by rack, top-down, with the tray U for what sits on a tray', () => {
    const out = deviceLabels(
      [rack('r1', 'R01'), rack('r2', 'R02')],
      [dev('B', { rackId: 'r2' }), dev('LOW', { position: 1 }), dev('NAS', { parentId: 'TRAY', position: 0 }), dev('TRAY', { position: 20, uHeight: 2 }), dev('PDU', { position: 0 })],
      origin
    );
    expect(out.rows.map(r => [r['име'], r['шкаф'], r.U])).toEqual([
      ['TRAY', 'R01', 'U21–20'], ['NAS', 'R01', 'U21–20'], ['LOW', 'R01', 'U1'], ['PDU', 'R01', ''], ['B', 'R02', 'U10']
    ]);
    expect(out.rows[0].qr).toBe('https://racknotes.example/#/r/r1');
  });

  it('uses the model when there is no name, and skips devices missing on site', () => {
    const out = deviceLabels([rack('r1', 'R01')], [dev('A', { name: ' ' }), dev('GONE', { netboxId: 5, verify: 'missing' })], origin);
    expect(out.rows.map(r => r['име'])).toEqual(['M1']);
  });

  it('writes the header P-touch Editor binds to', () => {
    expect(csv(deviceLabels([rack('r1', 'R01')], [dev('A')], origin))).toBe('име,шкаф,U,сериен,qr\nA,R01,U10,SN-A,https://racknotes.example/#/r/r1\n');
  });
});
