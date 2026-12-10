# TaskFlow API (Cloudflare Workers + D1)

REST API для PWA-застосунку TaskFlow з постійним зберіганням проєктів і завдань у базі **Cloudflare D1** (практична робота 2.13).
Код: `src/index.js` (точка входу) → `src/d1-api.js` (маршрути, валідація, SQL); схема бази — `migrations/`.

> **Лише локально.** API не має автентифікації, тому не публікується (`workers_dev: false`, `preview_urls: false`).
> CORS обмежує браузерні сторінки, але не захищає від прямих HTTP-запитів.

## Запуск

```bash
cd taskflow-api
npm install
npx wrangler d1 migrations apply taskflow-db --local   # таблиці projects і tasks
npx wrangler dev --port 8787                            # http://localhost:8787
npm test                                                # автотести (Vitest + тестова D1)
```

Перевірка даних SQL-запитом до локальної бази:

```bash
npx wrangler d1 execute taskflow-db --local --command="SELECT id,title,status,projectId FROM tasks;"
```

## Схема бази

| Таблиця | Поля | Ключі та обмеження |
|---|---|---|
| `projects` | `id`, `name`, `description`, `createdAt`, `updatedAt` | `id` — первинний ключ (UUID); `name` 1–100 символів |
| `tasks` | `id`, `title`, `description`, `status`, `priority`, `projectId`, `dueDate`, `createdAt`, `updatedAt` | `id` — первинний ключ; `projectId` → `projects(id)` `ON DELETE SET NULL`; `status` ∈ todo / in_progress / done; `priority` ∈ low / medium / high; `dueDate` — `РРРР-ММ-ДД` або `NULL` (міграція 0002) |

Індекси: `idx_tasks_project (projectId)`, `idx_tasks_status (status)`.

## Загальні правила

| Параметр | Значення |
|---|---|
| Базова адреса | `http://localhost:8787/api` (клієнт: `VITE_API_URL=http://localhost:8787` у `.env.local`) |
| Формат | JSON, `Content-Type: application/json; charset=utf-8`; успішні відповіді — `{ "data": ... }` |
| Помилки | `{ "error": "..." }` |
| Ідентифікатори | UUID, генерує сервер (`crypto.randomUUID()`) |
| Час | `createdAt`, `updatedAt` — UTC, ISO 8601 |
| CORS | дозволені Origin: `http://localhost:5173`, `http://127.0.0.1:5173`; інший Origin → 403 |

| Код | Коли |
|---|---|
| 200 | успішне читання або оновлення |
| 201 | запис створено (POST) |
| 204 | запис видалено (DELETE) або відповідь на preflight OPTIONS; тіла немає |
| 400 | помилка валідації, некоректний JSON, невідомий `projectId`, недопустимі параметри списку |
| 403 | Origin не дозволено |
| 404 | запис або маршрут не знайдено |
| 405 | метод не підтримується маршрутом |
| 415 | тіло POST/PUT без `Content-Type: application/json` |
| 500 | внутрішня помилка сервера |

## Маршрути

| Метод | Маршрут | Результат |
|---|---|---|
| GET | `/api/health` | `{"status":"ok","database":"connected"}` |
| GET | `/api/projects`, `/api/tasks` | список `{ data: [...] }`, новіші першими |
| GET | `/api/projects/:id`, `/api/tasks/:id` | один запис `{ data: {...} }` або 404 |
| POST | `/api/projects`, `/api/tasks` | 201, створений запис |
| PUT | `/api/projects/:id`, `/api/tasks/:id` | 200, оновлений запис (передаються всі редаговані поля) |
| DELETE | `/api/projects/:id`, `/api/tasks/:id` | 204 без тіла; неіснуючий запис → 404 `Project not found` / `Task not found` |
| GET | `/api/statistics` | кількість завдань за статусами (`GROUP BY status`) і кількість проєктів |

### Параметри `GET /api/tasks` (додаткові завдання)

| Параметр | Опис | Помилка |
|---|---|---|
| `status` | `todo`, `in_progress` або `done` → `WHERE status = ?` | 400 `Invalid status filter` |
| `q` | пошук за частиною назви → `title LIKE ? ESCAPE '\'` (символи `%` і `_` шукаються буквально) | 400, якщо довше 150 символів |
| `limit` | 1–100; відповідь додатково містить `total`, `limit`, `offset` | 400 `limit: expected integer 1–100` |
| `offset` | ≥ 0 | 400 `offset: expected integer …` |

## Приклади

Створення проєкту:

```http
POST /api/projects
Content-Type: application/json

{"name":"TaskFlow Lab 10","description":"D1 practice"}
```

```http
HTTP/1.1 201 Created

{"data":{"id":"82927ca5-7aa3-4a25-b584-7f8cedcba948","name":"TaskFlow Lab 10","description":"D1 practice",
 "createdAt":"2026-12-10T11:08:13.203Z","updatedAt":"2026-12-10T11:08:13.203Z"}}
```

Створення завдання в проєкті (поля `description`, `status`, `priority`, `projectId`, `dueDate` — необов’язкові):

```http
POST /api/tasks
Content-Type: application/json

{"title":"Implement CRUD","description":"Test D1 persistence","status":"todo","priority":"high",
 "projectId":"82927ca5-7aa3-4a25-b584-7f8cedcba948","dueDate":"2026-12-20"}
```

```http
HTTP/1.1 201 Created

{"data":{"id":"64a51b0b-3f89-4c02-b33a-22ed33808d50","title":"Implement CRUD","description":"Test D1 persistence",
 "status":"todo","priority":"high","projectId":"82927ca5-7aa3-4a25-b584-7f8cedcba948",
 "createdAt":"2026-12-10T11:08:13.771Z","updatedAt":"2026-12-10T11:08:13.771Z","dueDate":"2026-12-20"}}
```

Фільтр, пошук і сторінка списку:

```http
GET /api/tasks?status=todo&q=crud&limit=5&offset=0
```

```http
HTTP/1.1 200 OK

{"data":[{"id":"64a51b0b-…","title":"Implement CRUD", …}],"total":1,"limit":5,"offset":0}
```

Статистика:

```http
GET /api/statistics
```

```http
HTTP/1.1 200 OK

{"data":{"total":1,"byStatus":{"todo":1,"in_progress":0,"done":0},"projects":1}}
```

Помилки:

```http
POST /api/tasks
Content-Type: application/json

{"title":"Перевірка","status":"invalid"}
```

```http
HTTP/1.1 400 Bad Request

{"error":"Invalid status"}
```

```http
DELETE /api/tasks/nonexistent
```

```http
HTTP/1.1 404 Not Found

{"error":"Task not found"}
```
