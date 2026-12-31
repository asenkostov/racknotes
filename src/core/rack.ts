// Rack elevation logic: occupancy, free ranges and placement checks.
// Pure functions, no I/O, covered by tests/rack.test.ts.

export interface Placed {
  id: string;
  position: number; // lowest U occupied, 1-based; 0 = not racked
  uHeight: number;
  face: 'front' | 'rear';
  /** Full-depth devices block both faces. Default true (conservative). */
  fullDepth?: boolean;
}

export type Segment =
  /** clash: the device overlaps another one in this face (two records on one U) — shown in red, not hidden. */
  | { kind: 'device'; top: number; bottom: number; id: string; clash?: true }
  | { kind: 'free'; top: number; bottom: number };

const occupies = (d: Placed, face: 'front' | 'rear') =>
  d.position > 0 && (d.face === face || d.fullDepth !== false);

/** Two placed devices take the same U in the same space (same face, or either of them is full depth). */
export function overlaps(a: Placed, b: Placed): boolean {
  if (a.id === b.id || a.position <= 0 || b.position <= 0) return false;
  const sameSpace = a.face === b.face || a.fullDepth !== false || b.fullDepth !== false;
  return sameSpace && a.position < b.position + b.uHeight && b.position < a.position + a.uHeight;
}

/** Top-down list of device blocks and free gaps for one face. Overlapping devices are all kept, marked `clash`. */
export function elevation(rackHeight: number, devices: Placed[], face: 'front' | 'rear'): Segment[] {
  const shown = devices
    .filter(d => occupies(d, face))
    .sort((a, b) => b.position - a.position);
  const clash = new Set(shown.filter(d => shown.some(o => overlaps(d, o))).map(d => d.id));
  const out: Segment[] = [];
  let cursor = rackHeight;
  for (const d of shown) {
    const top = Math.min(d.position + d.uHeight - 1, rackHeight);
    if (top < cursor) out.push({ kind: 'free', top: cursor, bottom: top + 1 });
    if (top <= cursor || clash.has(d.id))
      out.push({ kind: 'device', top, bottom: d.position, id: d.id, ...(clash.has(d.id) ? { clash: true as const } : {}) });
    cursor = Math.min(cursor, d.position - 1);
  }
  if (cursor >= 1) out.push({ kind: 'free', top: cursor, bottom: 1 });
  return out;
}

export function usedUnits(rackHeight: number, devices: Placed[]): number {
  const used = new Set<number>();
  for (const d of devices) {
    if (d.position <= 0) continue;
    for (let u = d.position; u < d.position + d.uHeight && u <= rackHeight; u++) used.add(u);
  }
  return used.size;
}

/** Returns an error message in Bulgarian, or null when the placement is valid. */
export function placementError(
  rackHeight: number,
  devices: Placed[],
  candidate: Placed
): string | null {
  if (!Number.isInteger(candidate.uHeight) || candidate.uHeight < 1 || candidate.uHeight > 60)
    return 'Височината трябва да е между 1 и 60 U.';
  if (candidate.position === 0) return null;
  if (!Number.isInteger(candidate.position) || candidate.position < 1)
    return 'Невалидна U позиция.';
  if (candidate.position + candidate.uHeight - 1 > rackHeight)
    return `Устройството излиза над U${rackHeight}.`;
  if (devices.some(d => overlaps(d, candidate))) return 'Позицията се застъпва с друго устройство.';
  return null;
}

/** Lowest free positions (bottom U) where a device of `height` U fits, top-down. */
export function fittingPositions(
  rackHeight: number,
  devices: Placed[],
  face: 'front' | 'rear',
  height: number,
  ignoreId?: string
): number[] {
  const out: number[] = [];
  for (let p = rackHeight - height + 1; p >= 1; p--) {
    const err = placementError(rackHeight, devices, {
      id: ignoreId ?? '__candidate__',
      position: p,
      uHeight: height,
      face
    });
    if (!err) out.push(p);
  }
  return out;
}

/** Rack screen opened at the U of a device (or of the tray it sits on); without a U it opens from the top. */
export function rackPath(d: { rackId: string; parentId?: string; position: number }, others: { id: string; position: number }[] = []): string {
  const at = d.parentId ? (others.find(o => o.id === d.parentId)?.position ?? 0) : d.position;
  return `/r/${d.rackId}${at > 0 ? `?at=${at}` : ''}`;
}

export const uLabel = (top: number, bottom: number) => (top === bottom ? `U${top}` : `U${top}–${bottom}`);

/**
 * Where a device goes when the person taps U `at` inside the free gap `top`…`bottom`:
 * the valid position (lowest U) nearest to having its top edge at the tapped U, or null if it does not fit there.
 */
export function nearestFit(rackHeight: number, devices: Placed[], device: Placed, top: number, bottom: number, at: number): number | null {
  const h = Math.max(1, device.uHeight);
  const tries: number[] = [];
  for (let k = 0; k < h + (top - bottom) + 1; k++) for (const p of [at - h + 1 + k, at - h + 1 - k]) if (!tries.includes(p)) tries.push(p);
  const ok = tries.find(p => p >= 1 && p <= top && p + h - 1 >= bottom && !placementError(rackHeight, devices, { ...device, position: p }));
  return ok ?? null;
}

/** The U a tap lands on, from the tap's distance below the top edge of a free gap whose top U is `top`. */
export const tappedU = (top: number, bottom: number, offsetPx: number, uPx: number) =>
  Math.min(top, Math.max(bottom, top - Math.floor(Math.max(0, offsetPx) / uPx)));
