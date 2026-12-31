// Label files for Brother P-touch Editor (File → Connect database): one CSV for the racks, one for the devices.
// The `qr` column is plain text; in the label template it is bound to a QR code object, so no printer driver is needed.
// Pure functions; covered by tests/stickers.test.ts.

import type { Device, Rack, Room } from './model.ts';
import type { CsvFile } from './export.ts';
import { uLabel } from './rack.ts';
import { verifyState } from './verify.ts';

type Sheet = Pick<CsvFile, 'header' | 'rows'>;

/** Opens the rack directly. Only the random record id goes on the label: no client, site or address. */
export const rackUrl = (origin: string, rackId: string) => `${origin.replace(/\/+$/, '')}/#/r/${encodeURIComponent(rackId)}`;

const byName = (a: string, b: string) => a.localeCompare(b, 'bg', { numeric: true });

export function rackLabels(racks: Rack[], rooms: Room[], origin: string): Sheet {
  const room = new Map(rooms.map(r => [r.id, r.name]));
  return {
    header: ['шкаф', 'помещение', 'U', 'qr'],
    rows: [...racks]
      .sort((a, b) => byName(a.name, b.name))
      .map(r => ({ шкаф: r.name, помещение: room.get(r.roomId) ?? '', U: `${r.uHeight}U`, qr: rackUrl(origin, r.id) }))
  };
}

/** Rack by rack, top-down; a device on a tray comes with the U of the tray. Devices missing on site get no label. */
export function deviceLabels(racks: Rack[], devices: Device[], origin: string): Sheet {
  const rack = new Map(racks.map(r => [r.id, r]));
  const byId = new Map(devices.map(d => [d.id, d]));
  const spot = (d: Device) => (d.parentId ? (byId.get(d.parentId) ?? d) : d);
  return {
    header: ['име', 'шкаф', 'U', 'сериен', 'qr'],
    rows: devices
      .filter(d => rack.has(d.rackId) && verifyState(d) !== 'missing')
      .sort((a, b) => byName(rack.get(a.rackId)!.name, rack.get(b.rackId)!.name) || spot(b).position - spot(a).position || Number(!!a.parentId) - Number(!!b.parentId) || byName(a.name, b.name))
      .map(d => {
        const s = spot(d);
        return {
          име: d.name.trim() || d.model.trim(),
          шкаф: rack.get(d.rackId)!.name,
          U: s.position > 0 ? uLabel(s.position + s.uHeight - 1, s.position) : '',
          сериен: d.serial.trim(),
          qr: rackUrl(origin, d.rackId)
        };
      })
  };
}
