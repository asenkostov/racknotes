import { describe, expect, it } from 'vitest';
import { caption, captionFile, captionParts, photoDay, wrapCaption } from '../src/core/caption.ts';

const at = new Date(2027, 0, 2, 9, 30).toISOString(); // local time, like the phone that took it
const device = { name: 'sw-core-01', model: 'C9300', position: 12, uHeight: 2 };

describe('photo caption', () => {
  it('says rack, U, device and day', () => {
    expect(caption({ photo: { ownerKind: 'device', createdAt: at }, device, rack: { name: 'R01' } })).toBe('R01 · U13–12 · sw-core-01 · 02.01.2027');
  });
  it('falls back to the model, and leaves out a U the device does not have', () => {
    expect(caption({ photo: { ownerKind: 'device', createdAt: at }, device: { ...device, name: ' ', position: 0 }, rack: { name: 'R01' } })).toBe('R01 · C9300 · 02.01.2027');
  });
  it('gives a device on a tray the U of the tray', () => {
    expect(caption({ photo: { ownerKind: 'device', createdAt: at }, device: { ...device, position: 0, parentId: 't' }, parent: { position: 5, uHeight: 1 }, rack: { name: 'R02' } })).toBe('R02 · U5 · sw-core-01 · 02.01.2027');
  });
  it('covers racks, rooms, things in the room and the site', () => {
    const room = { name: 'Сървърно' };
    expect(caption({ photo: { ownerKind: 'rack', createdAt: at }, rack: { name: 'R01' }, room })).toBe('R01 · Сървърно · 02.01.2027');
    expect(caption({ photo: { ownerKind: 'room', createdAt: at }, room, floor: { name: 'Етаж 1' } })).toBe('Етаж 1 · Сървърно · 02.01.2027');
    expect(caption({ photo: { ownerKind: 'item', createdAt: at }, room, item: { id: 'i', kind: 'ups', x: 0, y: 0 } })).toBe('Сървърно · Подов UPS / батерии · 02.01.2027');
    expect(caption({ photo: { ownerKind: 'survey', createdAt: at } })).toBe('Обект · 02.01.2027');
  });
  it('survives a record that is gone and a bad date', () => {
    expect(caption({ photo: { ownerKind: 'device', createdAt: at } })).toBe('02.01.2027');
    expect(photoDay('x')).toBe('');
  });
});

describe('shared file', () => {
  it('has a name that is safe everywhere', () => {
    expect(captionFile(captionParts({ photo: { ownerKind: 'device', createdAt: at }, device: { ...device, name: 'sw/core:01?' }, rack: { name: 'Шкаф 1' } }))).toBe('Шкаф-1-U13-12-sw-core-01-02-01-2027.jpg');
    expect(captionFile([])).toBe('snimka.jpg');
  });
  it('wraps at the separators and cuts only what cannot fit', () => {
    const measure = (s: string) => s.length;
    expect(wrapCaption(['R01', 'U12', 'sw-core-01', '02.01.2027'], 16, measure)).toEqual(['R01 · U12', 'sw-core-01', '02.01.2027']);
    expect(wrapCaption(['R01', 'U12'], 40, measure)).toEqual(['R01 · U12']);
    expect(wrapCaption(['a-very-long-device-name'], 10, measure)).toEqual(['a-very-lo…']);
  });
});
