import { demoData, type DemoPhoto } from '../../core/demo.ts';
import type { Photo } from '../../core/model.ts';
import { db } from './db.ts';
import { DEMO } from './demo.ts';

const SEEDED = 'demoSeeded';

/** A simple picture of equipment in a rack, so photos and captions can be tried without a camera. */
async function draw(p: DemoPhoto): Promise<{ blob: Blob; width: number; height: number }> {
  const width = 1200;
  const height = 800;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const c = canvas.getContext('2d')!;
  const box = (fill: string, x: number, y: number, w: number, h: number) => ((c.fillStyle = fill), c.fillRect(x, y, w, h));
  box('#20292E', 0, 0, width, height);
  box('#39464D', 60, 0, 50, height);
  box('#39464D', width - 110, 0, 50, height);
  const h = Math.min(190, (height - 80) / p.strips.length - 12);
  let y = (height - p.strips.length * (h + 12)) / 2;
  for (const kind of p.strips) {
    box(kind === 'blank' ? '#2B363C' : kind === 'server' ? '#11171A' : '#56666E', 120, y, width - 240, h);
    if (kind === 'switch' || kind === 'patch')
      for (let i = 0; i < 24; i++)
        for (let r = 0; r < 2; r++) {
          box('#0B0F11', 160 + i * 32, y + h * (0.16 + r * 0.38), 25, h * 0.28);
          if (kind === 'switch' && (i * 7 + r) % 3) box('#4ADE80', 163 + i * 32, y + h * (0.16 + r * 0.38), 7, Math.max(3, h * 0.05));
        }
    if (kind === 'server') {
      for (let i = 0; i < 12; i++) {
        box('#2F3B41', 160 + i * 62, y + h * 0.14, 54, h * 0.72);
        box(i === 7 ? '#F59E0B' : '#4ADE80', 166 + i * 62, y + h * 0.74, 9, 6);
      }
      box('#60A5FA', width - 190, y + h * 0.4, 26, Math.max(8, h * 0.14));
    }
    y += h + 12;
  }
  c.fillStyle = 'rgba(255,255,255,.55)';
  c.font = "600 26px 'IBM Plex Sans', system-ui, sans-serif";
  c.fillText('ДЕМО · рисувана снимка', 125, height - 14);
  const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob(b => (b ? ok(b) : fail(new Error('demo photo'))), 'image/jpeg', 0.85));
  return { blob, width, height };
}

/** Fill the demo database. Runs only in demo mode, where `db` is the separate `racknotes-demo`. */
export async function seedDemo(reset = false) {
  if (!DEMO) throw new Error('Само в демо режим.');
  if (!reset && (await db.kv.get(SEEDED))) return;
  const data = demoData();
  const photos: Photo[] = await Promise.all(
    data.photos.map(async ({ strips, ...p }) => ({ ...p, updatedAt: p.createdAt, surveyId: data.surveys[0].id, hash: p.id, mime: 'image/jpeg', ...(await draw({ strips, ...p })) }))
  );
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear();
    for (const t of ['surveys', 'floors', 'rooms', 'racks', 'devices', 'cables'] as const) await db.table(t).bulkPut(data[t]);
    await db.photos.bulkPut(photos);
    await db.kv.put({ key: SEEDED, value: true });
  });
}
