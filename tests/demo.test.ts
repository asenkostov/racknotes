import { describe, expect, it } from 'vitest';
import catalogJson from '../public/catalog/devicetypes.json?raw';
import { Catalog, type CatalogFile } from '../src/core/catalog.ts';
import { demoData } from '../src/core/demo.ts';
import { buildExport, emptyKnown } from '../src/core/export.ts';
import { checkItems } from '../src/core/plan.ts';
import { placementError } from '../src/core/rack.ts';
import { validateChange, type SyncTable } from '../src/core/sync.ts';

const d = demoData(new Date('2027-01-02T12:00:00Z'));
const text = JSON.stringify(d);

describe('demo survey', () => {
  it('has only invented identifiers: documentation addresses and DEMO- serial numbers', () => {
    for (const x of d.devices) {
      expect(x.mgmtIp === '' || /^192\.0\.2\.\d+$/.test(x.mgmtIp)).toBe(true);
      expect(x.serial === '' || x.serial.startsWith('DEMO-')).toBe(true);
    }
    expect(text.match(/\b\d+\.\d+\.\d+\.\d+\b/g)!.every(ip => ip.startsWith('192.0.2.'))).toBe(true);
    expect(text).not.toMatch(/@/);
  });
  it('is a valid survey: unique ids, links that exist, nothing overlapping', () => {
    const all = [...d.surveys, ...d.floors, ...d.rooms, ...d.racks, ...d.devices, ...d.cables, ...d.photos].map(x => x.id);
    expect(new Set(all).size).toBe(all.length);
    for (const r of d.racks) {
      const inRack = d.devices.filter(x => x.rackId === r.id);
      expect(inRack.length).toBeGreaterThan(4);
      for (const x of inRack) expect(placementError(r.uHeight, inRack, x), x.name).toBeNull();
    }
    for (const x of d.devices) if (x.parentId) expect(all).toContain(x.parentId);
    for (const c of d.cables) for (const e of [c.a, c.b]) expect(all).toContain(e.deviceId);
    for (const p of d.photos) expect(all).toContain(p.ownerId);
    expect(checkItems(d.rooms[0], d.racks).filter(i => i.level !== 'ok')).toEqual([]);
  });
  it('uses the same record format as real surveys', () => {
    for (const table of ['surveys', 'floors', 'rooms', 'racks', 'devices', 'cables'] as SyncTable[])
      for (const row of d[table as 'devices']) expect(validateChange({ table, id: '3f2b8c1e-1111-4222-8333-444455556666', baseVersion: 0, deleted: false, data: { ...row, id: '3f2b8c1e-1111-4222-8333-444455556666' } as never })).toBeNull();
  });
  it('exports to NetBox', () => {
    const r = buildExport({ survey: d.surveys[0], floors: d.floors, rooms: d.rooms, racks: d.racks, devices: d.devices }, emptyKnown());
    expect(r.files.find(f => f.name === '09-devices.csv')!.rows).toHaveLength(d.devices.length);
    expect(r.warnings.filter(w => /застъп/.test(w))).toEqual([]);
  });
  it('points to models that are in the catalog', () => {
    const cat = new Catalog(JSON.parse(catalogJson) as CatalogFile);
    const bySlug = new Map(cat.types.map(t => [t.slug, t]));
    for (const x of d.devices) {
      const t = bySlug.get(x.catalog!.slug);
      expect(t, x.catalog!.slug).toBeDefined();
      expect([t!.model, t!.manufacturer, t!.front, t!.rear]).toEqual([x.model, x.manufacturer, x.catalog!.front, x.catalog!.rear]);
    }
  });
});
