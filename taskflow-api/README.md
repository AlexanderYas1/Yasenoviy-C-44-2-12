# TaskFlow API

Навчальний REST API для PWA-застосунку TaskFlow на Cloudflare Workers (практична робота 2.12).
Дані демонстраційні: три завдання в масиві `DEMO_TASKS`, бази даних немає, `POST` лише перевіряє дані.

## Запуск

```bash
cd taskflow-api
npm install
npx wrangler dev        # http://localhost:8787
npm test                # автотести маршрутів (Vitest у середовищі Workers)
```

## Загальні правила

| Параметр | Значення |
|---|---|
| Базова адреса | локально `http://localhost:8787`, опублікований — `https://taskflow-api.sashkadancer2006.workers.dev` (клієнт: `VITE_TASKFLOW_API_URL`) |
| Формат | JSON, `Content-Type: application/json; charset=utf-8` |
| Кешування | `Cache-Control: no-store` |
| CORS | дозволені Origin: `http://localhost:5173`, `http://127.0.0.1:5173`, `https://yasenoviy-c-44-2-12.sashkadancer2006.workers.dev` |
| Статуси завдання | `todo`, `progress`, `done` |
| Пріоритети | `low`, `medium`, `high` |

Формат помилок:

| Код | `error` | Коли |
|---|---|---|
| 400 | `Bad Request` | тіло запиту — некоректний JSON або не JSON-об’єкт |
| 404 | `Not Found` | немає завдання з таким `id` або маршруту |
| 405 | `Method Not Allowed` | метод не підтримується маршрутом (заголовок `Allow` містить дозволені) |
| 422 | `Validation Error` | JSON коректний, але значення не проходять перевірку; поле `fields` описує кожну помилку |

---

## GET /api/health

Перевірка доступності сервера. Параметрів немає.

```http
GET /api/health
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "status": "ok",
  "service": "taskflow-api"
}
```

## GET /api/tasks

Перелік демонстраційних завдань.

| Параметр | Тип | Опис |
|---|---|---|
| `status` | рядок | фільтр за статусом: `todo`, `progress`, `done` |
| `priority` | рядок | фільтр за пріоритетом: `low`, `medium`, `high` |
| `q` | рядок | пошук у назві та описі без урахування регістру |
| `limit` | ціле 1–100 | кількість записів на сторінці |
| `offset` | ціле ≥ 0 | скільки записів пропустити (типово 0) |

`total` — кількість усіх знайдених записів, `data` — записи поточної сторінки. Поля `limit` і `offset` повертаються, якщо їх передано.

```http
GET /api/tasks?status=done
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "data": [
    {
      "id": 1,
      "title": "Підготувати макет інтерфейсу",
      "description": "Перевірити компоненти Framework7",
      "status": "done",
      "priority": "medium"
    }
  ],
  "total": 1
}
```

Фільтр за пріоритетом і пошук:

```http
GET /api/tasks?priority=high&q=kanban
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "data": [
    {
      "id": 2,
      "title": "Реалізувати Kanban-дошку",
      "description": "Налаштувати колонки за статусами",
      "status": "progress",
      "priority": "high"
    }
  ],
  "total": 1
}
```

Посторінкове виведення:

```http
GET /api/tasks?limit=1&offset=2
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "data": [
    {
      "id": 3,
      "title": "Перевірити роботу офлайн",
      "description": "Протестувати дані в IndexedDB",
      "status": "todo",
      "priority": "low"
    }
  ],
  "total": 3,
  "limit": 1,
  "offset": 2
}
```

Помилки — некоректні значення параметрів (усі помилки повертаються разом):

```http
GET /api/tasks?status=archived&priority=urgent&limit=0&offset=-1
```

```http
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json; charset=utf-8

{
  "error": "Validation Error",
  "fields": {
    "status": "Невідомий статус фільтра.",
    "priority": "Невідомий пріоритет фільтра. Допустимі: low, medium, high.",
    "limit": "limit має бути цілим числом від 1 до 100.",
    "offset": "offset має бути цілим невід’ємним числом."
  }
}
```

## GET /api/tasks/{id}

Одне завдання за числовим `id`.

```http
GET /api/tasks/2
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "data": {
    "id": 2,
    "title": "Реалізувати Kanban-дошку",
    "description": "Налаштувати колонки за статусами",
    "status": "progress",
    "priority": "high"
  }
}
```

Помилка — завдання не існує:

```http
GET /api/tasks/999
```

```http
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8

{
  "error": "Not Found",
  "message": "Завдання не знайдено."
}
```

## POST /api/tasks/validate

Перевірка даних нового завдання **без збереження**. Тіло — JSON-об’єкт:

| Поле | Обов’язкове | Правило |
|---|---|---|
| `title` | так | рядок 1–120 символів (пробіли на краях відкидаються) |
| `description` | ні | рядок до 500 символів |
| `status` | ні | `todo` (типово), `progress`, `done` |
| `priority` | ні | `medium` (типово), `low`, `high` |

```http
POST /api/tasks/validate
Content-Type: application/json

{
  "title": "  Підготувати практичну роботу ",
  "description": "Перевірити маршрути API",
  "priority": "high"
}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "valid": true,
  "normalized": {
    "title": "Підготувати практичну роботу",
    "description": "Перевірити маршрути API",
    "status": "todo",
    "priority": "high"
  },
  "message": "Дані перевірено. Збереження до D1 буде в роботі № 10."
}
```

Помилка перевірки:

```http
POST /api/tasks/validate
Content-Type: application/json

{
  "title": " ",
  "status": "archived",
  "priority": "urgent"
}
```

```http
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json; charset=utf-8

{
  "error": "Validation Error",
  "fields": {
    "title": "Назва повинна містити від 1 до 120 символів.",
    "status": "Недопустимий статус завдання.",
    "priority": "Недопустимий пріоритет завдання."
  }
}
```

Помилка — тіло не є коректним JSON:

```http
POST /api/tasks/validate
Content-Type: application/json

{ "title": "Без лапок і дужки
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "error": "Bad Request",
  "message": "Некоректний JSON."
}
```

Помилка — JSON-масив замість об’єкта:

```http
POST /api/tasks/validate
Content-Type: application/json

["Перевірити API"]
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "error": "Bad Request",
  "message": "Очікується JSON-об’єкт."
}
```

## GET /api/stats

Кількість демонстраційних завдань загалом, за статусами та пріоритетами. Не залежить від даних клієнта (Pinia, IndexedDB).

```http
GET /api/stats
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "total": 3,
  "byStatus": {
    "todo": 1,
    "progress": 1,
    "done": 1
  },
  "byPriority": {
    "low": 1,
    "medium": 1,
    "high": 1
  }
}
```

## OPTIONS /api/...

Відповідь на CORS preflight-запит браузера. Тіла немає. Для Origin, якого немає у списку дозволених, повертається `403`.

```http
OPTIONS /api/tasks/validate
Origin: http://localhost:5173
Access-Control-Request-Method: POST
```

```http
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: Content-Type
Access-Control-Max-Age: 600
```

## Інші помилки

Метод не підтримується маршрутом:

```http
DELETE /api/tasks
```

```http
HTTP/1.1 405 Method Not Allowed
Content-Type: application/json; charset=utf-8
Allow: GET, OPTIONS

{
  "error": "Method Not Allowed",
  "message": "HTTP-метод не підтримується."
}
```

Невідомий маршрут:

```http
GET /api/projects
```

```http
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8

{
  "error": "Not Found",
  "message": "Маршрут не знайдено."
}
```
