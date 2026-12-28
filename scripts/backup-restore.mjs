#!/usr/bin/env node
// Restore test and restore for the nightly copy in Google Drive (scripts/drive-backup.gs).
//
//   node scripts/backup-restore.mjs --check <racknotes-ГГГГ-ММ-ДД.json> [<папка photos>]
//     Loads the copy into an empty in-memory SQLite with the same schema and prints what is in it:
//     records per table, live surveys, photos (each checked against its SHA-256 name). Nothing is written.
//
//   node scripts/backup-restore.mjs --sql <racknotes-ГГГГ-ММ-ДД.json> [<папка photos>] <изходна папка>
//     Writes records.sql and photos.sql for `wrangler d1 execute ... --file=` (see docs/DEPLOY.md).
//     The files hold client data: put them outside the repo and delete them after use.
//
// Needs Node 22+ (node:sqlite). No other dependencies.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const q = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

/** The records copy as parsed JSON, checked to be ours. */
export function readCopy(text) {
  const copy = JSON.parse(text);
  if (copy?.app !== 'racknotes' || !Array.isArray(copy.rows) || !Array.isArray(copy.schema)) throw new Error('Това не е копие на RackNotes.');
  if (copy.format !== 1) throw new Error(`Непознат формат на копието: ${copy.format}.`);
  return copy;
}

/** One photo file from Drive (<sha256>.<ext>), checked against its name; null for other files. */
export function photoFile(name, bytes) {
  const m = name.match(/^([0-9a-f]{64})\.(jpe?g|png|webp)$/);
  if (!m) return null;
  const ok = createHash('sha256').update(bytes).digest('hex') === m[1];
  return { hash: m[1], mime: MIME[m[2]], bytes, ok };
}

/** Photos from the Drive folder. */
export function readPhotos(dir) {
  return readdirSync(dir).map(name => photoFile(name, readFileSync(join(dir, name)))).filter(Boolean);
}

const PHOTOS_SCHEMA = `CREATE TABLE IF NOT EXISTS blobs (
     hash TEXT PRIMARY KEY,
     mime TEXT NOT NULL,
     size INTEGER NOT NULL,
     data BLOB NOT NULL,
     created_at TEXT NOT NULL,
     created_by TEXT NOT NULL
   )`;

export function recordsSql(copy) {
  const lines = copy.schema.map(s => s.trim() + ';');
  for (const r of copy.rows) {
    const cols = Object.keys(r);
    lines.push(`INSERT INTO records (${cols.join(', ')}) VALUES (${cols.map(c => q(r[c])).join(', ')});`);
  }
  return lines.join('\n') + '\n';
}

export function photosSql(photos, at = new Date().toISOString()) {
  const lines = [PHOTOS_SCHEMA + ';'];
  for (const p of photos.filter(x => x.ok))
    lines.push(`INSERT OR IGNORE INTO blobs (hash, mime, size, data, created_at, created_by) VALUES (${q(p.hash)}, ${q(p.mime)}, ${p.bytes.length}, X'${Buffer.from(p.bytes).toString('hex')}', ${q(at)}, 'restore');`);
  return lines.join('\n') + '\n';
}

/** Load into an empty SQLite and count — the restore test. */
export async function check(copy, photos = []) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(recordsSql(copy));
  db.exec(photosSql(photos));
  const byTable = Object.fromEntries(db.prepare('SELECT tbl, count(*) n FROM records WHERE deleted = 0 GROUP BY tbl ORDER BY tbl').all().map(r => [r.tbl, Number(r.n)]));
  const total = Number(db.prepare('SELECT count(*) n FROM records').get().n);
  const deleted = Number(db.prepare('SELECT count(*) n FROM records WHERE deleted = 1').get().n);
  const blobs = db.prepare('SELECT count(*) n, coalesce(sum(size), 0) s FROM blobs').get();
  return { created_at: copy.created_at, total, deleted, byTable, photos: Number(blobs.n), photoBytes: Number(blobs.s), badPhotos: photos.filter(p => !p.ok).map(p => p.hash) };
}

async function main(argv) {
  const [mode, file, ...rest] = argv;
  if (!['--check', '--sql'].includes(mode) || !file) {
    console.error('Употреба: node scripts/backup-restore.mjs --check <копие.json> [<папка photos>]\n          node scripts/backup-restore.mjs --sql <копие.json> [<папка photos>] <изходна папка>');
    process.exit(2);
  }
  const copy = readCopy(readFileSync(file, 'utf8'));
  if (mode === '--check') {
    const r = await check(copy, rest[0] ? readPhotos(rest[0]) : []);
    console.log(`Копие от ${r.created_at}: ${r.total} записа (${r.deleted} изтрити)`);
    for (const [t, n] of Object.entries(r.byTable)) console.log(`  ${t}: ${n}`);
    console.log(`Снимки: ${r.photos} (${r.photoBytes} B)${r.badPhotos.length ? `, ПОВРЕДЕНИ: ${r.badPhotos.length}` : ''}`);
    process.exit(r.badPhotos.length ? 1 : 0);
  }
  const out = rest.length > 1 ? rest[1] : rest[0];
  const photosDir = rest.length > 1 ? rest[0] : null;
  if (!out) throw new Error('Липсва изходна папка.');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'records.sql'), recordsSql(copy));
  if (photosDir) writeFileSync(join(out, 'photos.sql'), photosSql(readPhotos(photosDir)));
  console.log(`Записано в ${out}. Файловете съдържат данни на клиенти — изтрий ги след употреба.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
