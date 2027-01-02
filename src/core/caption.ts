// One line that says what a photo shows: „R01 · U12–13 · sw-core-01 · 02.01.2027“.
// It is worked out when the photo is opened or shared, never burnt into the stored original, so it is
// right for old photos and after a device is moved. No client, site or building: shared photos travel.
// Pure functions; covered by tests/caption.test.ts.

import type { Device, Floor, Photo, Rack, Room, RoomItem } from './model.ts';
import { itemName } from './plan.ts';
import { uLabel } from './rack.ts';

export interface CaptionContext {
  photo: Pick<Photo, 'ownerKind' | 'createdAt'>;
  device?: Pick<Device, 'name' | 'model' | 'position' | 'uHeight' | 'parentId'>;
  /** The tray or chassis the device sits in: it has the U. */
  parent?: Pick<Device, 'position' | 'uHeight'>;
  rack?: Pick<Rack, 'name'>;
  room?: Pick<Room, 'name'>;
  floor?: Pick<Floor, 'name'>;
  item?: RoomItem;
}

const two = (n: number) => String(n).padStart(2, '0');

/** dd.mm.yyyy in the phone's own time zone. */
export function photoDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function spot(c: CaptionContext): string {
  const d = c.device?.parentId ? c.parent : c.device;
  return d && d.position > 0 ? uLabel(d.position + Math.max(1, d.uHeight) - 1, d.position) : '';
}

export function captionParts(c: CaptionContext): string[] {
  const what =
    c.photo.ownerKind === 'device'
      ? [c.rack?.name, spot(c), c.device?.name.trim() || c.device?.model.trim()]
      : c.photo.ownerKind === 'rack'
        ? [c.rack?.name, c.room?.name]
        : c.photo.ownerKind === 'item'
          ? [c.room?.name, c.item && itemName(c.item)]
          : c.photo.ownerKind === 'room'
            ? [c.floor?.name, c.room?.name]
            : c.photo.ownerKind === 'floor'
              ? [c.floor?.name]
              : ['Обект'];
  return [...what, photoDay(c.photo.createdAt)].map(x => x?.trim() ?? '').filter(Boolean);
}

export const caption = (c: CaptionContext) => captionParts(c).join(' · ');

/** File name from the same parts; safe on Windows, Android and iOS. */
export function captionFile(parts: string[]): string {
  const slug = parts
    .join(' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${slug || 'snimka'}.jpg`;
}

/** Break the caption into lines that fit, at the separators; a part that is too long by itself is cut with „…“. */
export function wrapCaption(parts: string[], maxWidth: number, measure: (s: string) => number): string[] {
  const fit = (s: string) => {
    if (measure(s) <= maxWidth) return s;
    let x = s;
    while (x.length > 1 && measure(x + '…') > maxWidth) x = x.slice(0, -1);
    return x + '…';
  };
  const lines: string[] = [];
  for (const p of parts) {
    const last = lines[lines.length - 1];
    if (last !== undefined && measure(`${last} · ${p}`) <= maxWidth) lines[lines.length - 1] = `${last} · ${p}`;
    else lines.push(fit(p));
  }
  return lines;
}
