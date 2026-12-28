// RackNotes → Google Drive: нощно копие извън Cloudflare.
// Върви в Google акаунта на Асен (Google Apps Script), всяка нощ около 3:30 (София).
// Настройка и обновяване: docs/DEPLOY.md → „Нощно копие в Google Drive“.
//
// Drive/Backup/RackNotes/
//   racknotes-ГГГГ-ММ-ДД.json   — всички записи (огледи, шкафове, устройства…); пазят се 28 дни
//   photos/<sha256>.<ext>       — всяка снимка веднъж (снимките не се променят)
//
// В RackNotes скриптът само чете. Снимка, която вече я няма в RackNotes, отива в кошчето на Drive
// (Google я трие оттам след 30 дни). Копие по-старо от 28 дни — също.
// Ключът (CLIENT_ID, CLIENT_SECRET на Access service token „racknotes-drive-backup“) е в Script Properties.

const BASE = 'https://racknotes.asenkostov.eu/api/backup';
const KEEP_DAYS = 28;
const MAX_PHOTOS_PER_RUN = 300; // под 6-те минути на едно пускане; останалите — следващата нощ
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function headers_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('CLIENT_ID');
  const secret = p.getProperty('CLIENT_SECRET');
  if (!id || !secret) throw new Error('Липсват CLIENT_ID и CLIENT_SECRET в Script Properties.');
  return { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret };
}

function get_(path) {
  const res = UrlFetchApp.fetch(BASE + path, { headers: headers_(), muteHttpExceptions: true, followRedirects: false });
  const code = res.getResponseCode();
  if (code !== 200) throw new Error(`RackNotes ${path}: HTTP ${code} ${res.getContentText().slice(0, 200)}`);
  return res;
}

function folder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function backup() {
  const root = folder_(folder_(DriveApp.getRootFolder(), 'Backup'), 'RackNotes');
  const photosDir = folder_(root, 'photos');
  const day = Utilities.formatDate(new Date(), 'Europe/Sofia', 'yyyy-MM-dd');

  // 1. Записите: един файл на ден. Проверка, че е наше копие, преди да се запише.
  const text = get_('/records').getContentText();
  const copy = JSON.parse(text);
  if (copy.app !== 'racknotes' || !Array.isArray(copy.rows)) throw new Error('Отговорът не е копие на RackNotes.');
  const name = `racknotes-${day}.json`;
  const same = root.getFilesByName(name);
  while (same.hasNext()) same.next().setTrashed(true); // повторно пускане в същия ден: новото копие сменя старото
  root.createFile(name, text, 'application/json');

  // 2. Снимките: свалят се само новите; липсващите в RackNotes отиват в кошчето.
  const list = JSON.parse(get_('/photos').getContentText()).photos;
  const want = {};
  list.forEach(p => (want[`${p.hash}.${EXT[p.mime] || 'bin'}`] = p));
  const have = {};
  const gone = [];
  const files = photosDir.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (want[f.getName()]) have[f.getName()] = true;
    else gone.push(f);
  }
  // Предпазител: ако изведнъж „липсват“ повече от половината снимки (празен отговор, грешна база),
  // нищо не се мести в кошчето, а пускането спира с грешка — Google праща имейл.
  const total = gone.length + Object.keys(have).length;
  if (gone.length > 5 && gone.length > total / 2) throw new Error(`В RackNotes липсват ${gone.length} от ${total} снимки — нищо не е преместено в кошчето. Провери ръчно.`);
  gone.forEach(f => f.setTrashed(true));
  const trashedPhotos = gone.length;
  let added = 0, left = 0;
  for (const fname of Object.keys(want)) {
    if (have[fname]) continue;
    if (added >= MAX_PHOTOS_PER_RUN) { left++; continue; }
    const p = want[fname];
    const blob = get_(`/photos/${p.hash}`).getBlob().setName(fname);
    photosDir.createFile(blob);
    added++;
  }

  // 3. Срок: копията на записите по-стари от 28 дни — в кошчето.
  const limit = Utilities.formatDate(new Date(Date.now() - KEEP_DAYS * 864e5), 'Europe/Sofia', 'yyyy-MM-dd');
  const old = root.getFiles();
  let trashedCopies = 0;
  while (old.hasNext()) {
    const f = old.next();
    const m = f.getName().match(/^racknotes-(\d{4}-\d{2}-\d{2})\.json$/);
    if (m && m[1] < limit) { f.setTrashed(true); trashedCopies++; }
  }

  const status = { at: new Date().toISOString(), file: name, records: copy.rows.length, photos: list.length, added, left, trashedPhotos, trashedCopies };
  PropertiesService.getScriptProperties().setProperty('LAST_RUN', JSON.stringify(status));
  console.log(JSON.stringify(status));
}

/** Пуска се веднъж (и след всяка промяна на скрипта): прави наново нощната задача. */
function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('backup').timeBased().everyDays(1).atHour(3).nearMinute(30).inTimezone('Europe/Sofia').create();
  backup(); // първото копие веднага — така се вижда дали ключът работи
}
