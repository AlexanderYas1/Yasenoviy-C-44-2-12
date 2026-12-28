# TaskFlow API (Cloudflare Workers + D1)

REST API для PWA-застосунку TaskFlow з обліковими записами, серверними сесіями, контролем власника записів (практична робота 2.14) і зміною статусу з перевіркою версії (практична робота 2.15). У роботі 2.15 цей самий Worker віддає й статичні файли клієнта з `../dist`.

| Файл | Призначення |
|---|---|
| `src/index.js` | точка входу: `/api/health`, `/api/auth/*`, `PATCH /api/tasks/{id}/status`, захищені `/api/tasks` і `/api/projects` |
| `src/http.js` | `HttpError`, JSON-відповіді з `Cache-Control: no-store`, перевірка тіла запиту й тексту |
| `src/auth.js` | реєстрація, вхід, перевірка сесії (`currentUser`), вихід; scrypt і SHA-256 (`node:crypto`) |
| `src/resources.js` | CRUD завдань і проєктів з умовою `owner_id = ?` у кожному SQL-запиті |
| `src/status.js` | зміна статусу картки: один умовний `UPDATE … WHERE id = ? AND owner_id = ? AND status_version = ?` (робота 2.15) |
| `src/rateLimit.js` | обмеження частоти спроб входу (дод. завдання 2 роботи 2.14) |
| `migrations/` | 0001 — таблиці, 0002 — `dueDate`, 0003 — `users`, `sessions`, `owner_id`, 0004 — `login_attempts`, 0005 — `status_version` і тригер |

> Робота 2.15: `wrangler.jsonc` — Worker `taskflow-s44-12`, `assets.directory: "../dist"`, `run_worker_first: ["/api", "/api/*"]`, `workers_dev: true`, `preview_urls: false`.
> Для scrypt потрібен прапорець `nodejs_compat` (є у `wrangler.jsonc`).

## Запуск

```bash
npm run build                                   # у корені: клієнт → ../dist
cd taskflow-api
npm install
npx wrangler d1 migrations apply DB --local     # міграції 0001–0005
npm run local                                   # http://127.0.0.1:8787 — PWA і /api за однією адресою
npm test                                        # автотести (Vitest + тестова D1)
```

Публікація (після всіх перевірок): `npx wrangler d1 migrations apply DB --remote`, потім `npx wrangler deploy`.

## Схема

| Таблиця | Поля | Ключі |
|---|---|---|
| `users` | `id`, `email`, `password_hash`, `salt`, `created_at` | `id` — UUID; `email` — `UNIQUE` |
| `sessions` | `token_hash`, `user_id`, `expires_at` | `token_hash` (SHA-256 токена) — первинний ключ; `user_id` → `users(id)` `ON DELETE CASCADE` |
| `projects` | поля роботи 2.13 + `owner_id` | `owner_id` → `users(id)`; індекс `idx_projects_owner` |
| `tasks` | поля роботи 2.13 (`projectId`, `dueDate`…) + `owner_id` + `status_version` | `owner_id` → `users(id)`; індекс `idx_tasks_owner`; тригер `tasks_status_changed` |
| `login_attempts` | `key`, `failures`, `window_start`, `blocked_until` | `key` — SHA-256 від «email + IP» або IP |

Записи, створені до міграції 0003, мають `owner_id = NULL` і не показуються жодному акаунту.
`status_version` (міграція 0005) рахує зміни статусу картки: нові й наявні записи мають 0; тригер збільшує значення, лише коли статус справді змінився (PATCH дошки або PUT форми).

## Маршрути

| Метод і маршрут | Результат |
|---|---|
| `POST /api/auth/register` | 201: `token`, `user`, `expiresAt`; 409 — email уже зареєстровано |
| `POST /api/auth/login` | 200: `token`, `user`, `expiresAt`; 401 — `Invalid credentials`; 429 — забагато спроб (`Retry-After`) |
| `GET /api/auth/me` | 200: `id`, `email`, `expiresAt`; 401 — `Unauthorized` або `Session expired` |
| `POST /api/auth/logout` | 200: `{"ok":true}`, сесію видалено з D1 |
| `GET /api/tasks`, `/api/projects` | масив власних записів (завдання — з `status_version`) |
| `POST /api/tasks`, `/api/projects` | 201: новий запис (власник — із сесії, `owner_id` з JSON ігнорується) |
| `GET` / `PUT` / `DELETE /api/tasks/{id}` (і `/api/projects/{id}`) | один запис / оновлення / `{"ok":true}`; чужий або неіснуючий → 404 |
| `PATCH /api/tasks/{id}/status` | тіло `{"status":"in_progress","version":0}` → див. таблицю нижче |

| Стан картки до PATCH | Відповідь |
|---|---|
| власна, версія збігається | 200 `{"ok":true}`; статус змінено, версія +1 (якщо статус інший) |
| власна, версія інша, цільовий статус уже досягнуто (повтор) | 200 `{"ok":true}`; версія не змінюється |
| власна, версія інша, статус інший | 409 `Status changed on the server`; статус у D1 не змінюється |
| чужа або видалена | 404 `Task not found` |

Захищені маршрути потребують заголовка `Authorization: Bearer <64 hex>`. Сесія діє 8 годин.
Проєкт, у якому є завдання, не видаляється (409 `Project is not empty`).

Поля завдання: `title` (1–150), `description` (до 2000), `status` (`todo` / `in_progress` / `done`), `priority` (`low` / `medium` / `high`), `projectId` (UUID власного проєкту або `null`; назва `project_id` з методички також приймається), `dueDate` (`РРРР-ММ-ДД` або `null`).

| Код | Коли |
|---|---|
| 400 | некоректні дані, JSON, id, статус або версія |
| 401 | немає чинної сесії |
| 404 | запис не знайдено (зокрема чужий — його існування не розкривається) |
| 405 | метод не підтримується |
| 409 | email уже зареєстровано; проєкт не порожній; статус змінено на сервері |
| 415 | тіло без `Content-Type: application/json` |
| 429 | забагато невдалих спроб входу |

## Обмеження спроб входу (дод. завдання 2 роботи 2.14)

5 невдалих спроб для пари «email + IP» або 20 невдалих спроб з одного IP за 15 хвилин → блокування на 15 хвилин (відповідь 429 із заголовком `Retry-After`). Перевірка виконується до обчислення scrypt. Ключ «email + IP», а не лише email, щоб сторонній не міг заблокувати чужий акаунт для всіх.

## Приклад

```http
PATCH /api/tasks/0e28234d-1c56-4db8-979f-e766b1002770/status
Authorization: Bearer <token>
Content-Type: application/json

{"status":"in_progress","version":0}
```

```http
HTTP/1.1 200 OK
Cache-Control: no-store

{"ok":true}
```
