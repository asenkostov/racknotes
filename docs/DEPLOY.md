# Инсталиране в Cloudflare (безплатно)

Нужни са Cloudflare акаунт и достъп до това GitHub repo. Не е нужна кредитна карта.

## 1. Worker, свързан с GitHub

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository**.
2. Свържи GitHub и избери `racknotes`.
3. Настройки на build-а:
   - Build command: `npm ci && npm run check && npm test && npm run build` — червен тест спира deploy-а
   - Deploy command: `npx wrangler deploy`
4. **Deploy**. Адресът е `https://racknotes.asenkostov.eu` (зададен в `wrangler.jsonc` → `routes`; DNS записът се създава автоматично).

Всеки push в `main` прави нов deploy автоматично, но само ако проверките и тестовете минат. Месечното обновяване на каталога (`catalog.yml`) не пише в `main`, а отваря pull request (в GitHub → Settings → Actions → General трябва да е включено **Allow GitHub Actions to create and approve pull requests**).

## 2. Вход с Cloudflare Access

Без тази стъпка приложението е отворено за всеки, който знае адреса. На етап 1 данните са само в телефона, но Access трябва да е включен преди етап 2.

1. **Workers & Pages** → `racknotes` → **Settings** → **Domains & Routes** (или раздел **Access**) → **Enable Cloudflare Access** → избери **All traffic** (не само previews).
2. **Manage Cloudflare Access** → в политиката: **Allow**, Include → **Emails ending in** → домейна на фирмата (или изброени имейли).
3. **Zero Trust** → **Settings** → **Authentication** → провери, че **One-time PIN** е включен.
4. Session duration: **24 часа**. По-дълга сесия значи, че изгубен телефон или напуснал служител има достъп до всички клиенти дни наред (виж [PRIVACY.md](PRIVACY.md)).

Входът е с код по имейл — без O365 и без лицензи. Безплатно е до 50 потребители. Политиката е закачена за самия Worker, така че покрива всеки негов адрес.

## 3. На телефона

- **Android:** отвори адреса в Chrome → влез → меню ⋮ → **Install app**.
- **iPhone:** отвори в Safari → влез → Споделяне → **Add to Home Screen**.

Отвори приложението веднъж онлайн; след това работи и без връзка.

**Заседнало на „Влез отново“** (версия преди 0.21.1): старото приложение не стига до входа и не може да се обнови само.
1. В приложението: Настройки → „Изтегли архив (JSON)“. Без това неизпратените промени се губят.
2. Android: Chrome → Настройки → Настройки на сайтове → `racknotes.asenkostov.eu` → изтрий данните; махни иконата.
3. Отвори адреса в Chrome, влез с кода и инсталирай пак. Ако е имало неизпратени промени: Настройки → „Възстанови от архив“, после изтрий файла.

## Локално с wrangler

```bash
npm ci && npm run build
npx wrangler dev            # http://localhost:8787
npx wrangler deploy         # ръчен deploy (изисква `npx wrangler login`)
```

## Тестови версии по клонове

Няма. От 14.12.2026 се качва само `main` на `https://racknotes.asenkostov.eu`; тестовите версии по клонове
и базите им (`racknotes-preview`, `racknotes-photos-preview`) са махнати, за да се освободят две места за D1
в безплатния план (лимит 10 бази). Промени се пробват локално с `npx wrangler dev`, после PR към `main`.

## Бекъп и връщане

**Автоматично:** D1 Time Travel пази всяка база 7 дни назад (безплатния план). Не изисква настройка.

### Нощно копие в Google Drive

`scripts/drive-backup.gs` върви в Google акаунта на Асен (Google Apps Script) всяка нощ около 3:30 и чете
от RackNotes само с Access service token. В Drive → `Backup/RackNotes/`:

- `racknotes-ГГГГ-ММ-ДД.json` — всички записи (и изтритите, за точно възстановяване); пазят се **28 дни**, по-старите отиват в кошчето;
- `photos/<sha256>.<ext>` — всяка снимка веднъж; снимка, която я няма в RackNotes, отива в кошчето (Google я трие след 30 дни).
  Ако изведнъж „липсват“ над половината снимки, скриптът не пипа нищо и спира с грешка (Google праща имейл).

Решение на Асен (28.12.2026): личният Drive, без допълнително криптиране. Копията съдържат данни на клиенти — папката не се споделя.

**Настройка (веднъж):**
1. Cloudflare → Zero Trust → Access → Service credentials → Service Tokens → **Create**: име `racknotes-drive-backup`. Запази Client ID и Client Secret (тайната се показва само веднъж).
2. Access → Applications → приложението на `racknotes.asenkostov.eu` → Policies → **Add a policy**: Action **Service Auth**, Include **Service Token** = `racknotes-drive-backup`. ✅ 28.12.2026: policy „Нощно копие в Drive (service token)“; токенът изтича на **28.12.2027** — сложи напомняне да се поднови.
3. В `wrangler.jsonc` → `vars` → `"BACKUP_CLIENT_ID": "<Client ID>.access"` (не е тайна) и PR. Докато е празно, `/api/backup/*` отговаря 403. ✅ 28.12.2026.
4. script.google.com → **New project**, име `RackNotes Backup`. Постави `scripts/drive-backup.gs`.
5. Project Settings → **Script Properties**: `CLIENT_ID` и `CLIENT_SECRET` от стъпка 1.
6. Избери функцията `setup` → **Run**. Google пита за достъп до Drive и външни адреси („Google hasn't verified this app“ — скриптът е твой: Advanced → Go to RackNotes Backup). `setup` прави нощната задача и веднага първото копие.

Последното пускане: Script Properties → `LAST_RUN`. При грешка Google праща имейл. Спиране: script.google.com → Triggers → изтрий задачата и изтрий service token-а.
След промяна на `scripts/drive-backup.gs` постави новия текст в script.google.com и пусни `setup` — там не се обновява сам.

**Ръчните експорти** (ZIP към NetBox, JSON архиви) се слагат в същата папка, `Backup/RackNotes/exports/`, не на диска на компютъра — така се намират и важи един и същ срок.

**Проба на възстановяването (без wrangler, 1 минута):** свали от Drive последния `racknotes-*.json` и папката `photos`, после:

```bash
node scripts/backup-restore.mjs --check ~/Downloads/racknotes-ГГГГ-ММ-ДД.json ~/Downloads/photos
```

Скриптът зарежда копието в празна база в паметта (същата схема) и показва записите по вид и снимките; всяка снимка се проверява по SHA-256.
Запиши резултата в `decisions/` (дата, брой записи, брой снимки). Свалените файлове изтрий след това.

**Връщане от Drive** (при реален инцидент): `node scripts/backup-restore.mjs --sql <копие.json> <папка photos> <изходна папка>`
прави `records.sql` и `photos.sql` за `npx wrangler d1 execute ... --file=` — първо в празна локална база (по-долу), после решение.

**Ръчно копие извън Cloudflare** — веднъж седмично и преди всяка промяна на схемата:

```bash
mkdir -p ~/racknotes-backup   # извън repo-то: `*.sql` и `backups/` са в .gitignore, но файлът няма работа до кода
npx wrangler d1 export racknotes --remote --output=$HOME/racknotes-backup/racknotes-$(date +%F).sql
npx wrangler d1 export racknotes-photos-eu --remote --output=$HOME/racknotes-backup/racknotes-photos-$(date +%F).sql
```

Файловете съдържат данни на клиенти: пазят се само в служебно криптирано хранилище.

**Учебно възстановяване (локално, никога на продукцията):**

```bash
T=$(mktemp -d)   # празна временна база, не тази на `wrangler dev`
npx wrangler d1 execute racknotes --local --persist-to=$T --file=$HOME/racknotes-backup/racknotes-<дата>.sql
npx wrangler d1 execute racknotes --local --persist-to=$T --command "SELECT count(*) FROM records"
npx wrangler d1 execute racknotes-photos-eu --local --persist-to=$T --file=$HOME/racknotes-backup/racknotes-photos-<дата>.sql
npx wrangler d1 execute racknotes-photos-eu --local --persist-to=$T --command "SELECT COUNT(*), SUM(size) FROM blobs"
rm -rf $T        # временното копие съдържа данни на клиенти
npx wrangler d1 time-travel info racknotes                                        # само четене: текущ bookmark
```

`time-travel restore` върху продукцията се пуска само при реален инцидент и след ръчно копие.

**Връщане на кода:** `npx wrangler deployments list` и `npx wrangler rollback <version-id>`. Схемата на базата се създава от самия Worker (`CREATE TABLE IF NOT EXISTS`), затова отделни миграции няма; промяна на схема изисква ръчно копие преди нея.

## Наблюдение

Worker-ът пише в Cloudflare Workers Logs само когато нещо не е наред (`src/worker/log.ts`). Логовете се пазят 7 дни и се четат
от седмичния преглед. Полето `event` е едно от:

| `event` | Значи | Какво се прави |
|---|---|---|
| `http_5xx` | необработена грешка в Worker-а | бъг: виж `path` и `error` |
| `access_error` | подписът на входа не можа да се провери (напр. ключовете на Access не се заредиха) | ако се повтаря — провери `ACCESS_TEAM` |
| `access_denied` | заявка без валиден вход е стигнала до API (`token`: `missing` / `rejected`) | провери дали Access покрива целия адрес и `ACCESS_AUD` |
| `backup_denied` | нощното копие е отказано | изтекъл service token или сменен `BACKUP_CLIENT_ID` |

Ръчно: Cloudflare → Workers & Pages → `racknotes` → **Logs**, филтър `event = http_5xx`. Гледай и **общия брой заявки**: нула грешки
при 2 заявки на ден (само нощното копие) значи, че никой не ползва приложението, не че всичко работи.

Какво не се вижда тук: грешки само в телефона (напр. неуспешна синхронизация без връзка) — те са в Настройки → Синхронизация.

## Публично демо (GitHub Pages)

`.github/workflows/demo.yml` качва демото на `https://asenkostov.github.io/racknotes/` при всяко сливане в `main`. Само статични файлове и измислени данни,
без Worker, база и ключове. **Включва се веднъж:** GitHub → repo → Settings → Pages → Source: **GitHub Actions**, после Actions → **Demo** → Run workflow.
Докато не е включено, workflow-ът завършва без да качва нищо. Спиране: Settings → Pages → Unpublish site.
