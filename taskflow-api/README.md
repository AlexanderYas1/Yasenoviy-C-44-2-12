# TaskFlow API (Cloudflare Workers + D1)

REST API для PWA-застосунку TaskFlow з обліковими записами, серверними сесіями та контролем власника записів (практична робота 2.14, на основі бази D1 роботи 2.13).

| Файл | Призначення |
|---|---|
| `src/index.js` | точка входу: `/api/health`, `/api/auth/*`, захищені `/api/tasks` і `/api/projects` |
| `src/http.js` | `HttpError`, JSON-відповіді з `Cache-Control: no-store`, перевірка тіла запиту й тексту |
| `src/auth.js` | реєстрація, вхід, перевірка сесії (`currentUser`), вихід; scrypt і SHA-256 (`node:crypto`) |
| `src/resources.js` | CRUD завдань і проєктів з умовою `owner_id = ?` у кожному SQL-запиті |
| `src/rateLimit.js` | обмеження частоти спроб входу (дод. завдання 2) |
| `migrations/` | 0001 — таблиці, 0002 — `dueDate`, 0003 — `users`, `sessions`, `owner_id`, 0004 — `login_attempts` |

> **Лише локально.** Перевірки виконуються на локальній D1 (`--local`); `workers_dev: false`, `preview_urls: false`.
> Незахищені маршрути роботи 2.13 (`src/d1-api.js`) видалено: альтернативного шляху до даних без сесії немає.
> Для scrypt потрібен прапорець `nodejs_compat` (є у `wrangler.jsonc`).

## Запуск

```bash
cd taskflow-api
npm install
npx wrangler d1 migrations apply DB --local   # міграції 0001–0004
npx wrangler dev --port 8787                   # http://localhost:8787/api/health → {"ok":true}
npm test                                       # автотести (Vitest + тестова D1)
```

Клієнт (корінь репозиторію, `npm run dev`) звертається до `/api` через proxy Vite (`server.proxy` у `vite.config.js`).

## Схема

| Таблиця | Поля | Ключі |
|---|---|---|
| `users` | `id`, `email`, `password_hash`, `salt`, `created_at` | `id` — UUID; `email` — `UNIQUE` |
| `sessions` | `token_hash`, `user_id`, `expires_at` | `token_hash` (SHA-256 токена) — первинний ключ; `user_id` → `users(id)` `ON DELETE CASCADE` |
| `projects` | поля роботи 2.13 + `owner_id` | `owner_id` → `users(id)`; індекс `idx_projects_owner` |
| `tasks` | поля роботи 2.13 (`projectId`, `dueDate`…) + `owner_id` | `owner_id` → `users(id)`; індекс `idx_tasks_owner` |
| `login_attempts` | `key`, `failures`, `window_start`, `blocked_until` | `key` — SHA-256 від «email + IP» або IP |

Записи, створені до міграції 0003, мають `owner_id = NULL` і не показуються жодному акаунту.

## Маршрути

| Метод і маршрут | Результат |
|---|---|
| `POST /api/auth/register` | 201: `token`, `user`, `expiresAt`; 409 — email уже зареєстровано |
| `POST /api/auth/login` | 200: `token`, `user`, `expiresAt`; 401 — `Invalid credentials`; 429 — забагато спроб (`Retry-After`) |
| `GET /api/auth/me` | 200: `id`, `email`, `expiresAt`; 401 — `Unauthorized` або `Session expired` |
| `POST /api/auth/logout` | 200: `{"ok":true}`, сесію видалено з D1 |
| `GET /api/tasks`, `/api/projects` | масив власних записів |
| `POST /api/tasks`, `/api/projects` | 201: новий запис (власник — із сесії, `owner_id` з JSON ігнорується) |
| `GET` / `PUT` / `DELETE /api/tasks/{id}` (і `/api/projects/{id}`) | один запис / оновлення / `{"ok":true}`; чужий або неіснуючий → 404 |

Захищені маршрути потребують заголовка `Authorization: Bearer <64 hex>`. Сесія діє 8 годин.
Проєкт, у якому є завдання, не видаляється (409 `Project is not empty`).

Поля завдання: `title` (1–150), `description` (до 2000), `status` (`todo` / `in_progress` / `done`), `priority` (`low` / `medium` / `high`), `projectId` (UUID власного проєкту або `null`; назва `project_id` з методички також приймається), `dueDate` (`РРРР-ММ-ДД` або `null`).

| Код | Коли |
|---|---|
| 400 | некоректні дані, JSON або id |
| 401 | немає чинної сесії |
| 404 | запис не знайдено (зокрема чужий — його існування не розкривається) |
| 405 | метод не підтримується |
| 409 | email уже зареєстровано; проєкт не порожній |
| 415 | тіло без `Content-Type: application/json` |
| 429 | забагато невдалих спроб входу |

## Обмеження спроб входу (дод. завдання 2)

5 невдалих спроб для пари «email + IP» або 20 невдалих спроб з одного IP за 15 хвилин → блокування на 15 хвилин (відповідь 429 із заголовком `Retry-After`). Перевірка виконується до обчислення scrypt. Ключ «email + IP», а не лише email, щоб сторонній не міг заблокувати чужий акаунт для всіх.

## Приклад

```http
POST /api/auth/login
Content-Type: application/json

{"email":"test-a@example.test","password":"<навчальний пароль ≥ 12 символів>"}
```

```http
HTTP/1.1 200 OK
Cache-Control: no-store

{"token":"<64 hex>","user":{"id":"…","email":"test-a@example.test"},"expiresAt":1797354755}
```

```http
POST /api/tasks
Authorization: Bearer <token>
Content-Type: application/json

{"title":"Task A","description":"Lab","status":"todo","priority":"medium","projectId":null}
```
