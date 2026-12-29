# TaskFlow Demo

PWA-застосунок для управління завданнями на Vue 3 + Framework7 + Vite. Спільний стан (завдання, проєкти, фільтри) зберігається у сховищах Pinia.

Завдання та проєкти постійно зберігаються в браузері — у базі IndexedDB `taskflow-db` (сховища `tasks`, `projects`, `metadata`, бібліотека `idb`). Модулі `src/services/database.js` і `src/services/persistence.js` відновлюють дані до показу інтерфейсу та автоматично записують кожну зміну. Фільтри й пошук у базу не записуються.

Серверна частина — навчальний REST API на Cloudflare Workers у папці [`taskflow-api/`](taskflow-api/README.md) (окремий проєкт зі своїм `package.json` і `wrangler.jsonc`). Клієнт звертається до нього через модуль `src/services/taskflowApi.js`; стан з’єднання показано на сторінці «Налаштування».

- Опублікований застосунок: https://yasenoviy-c-44-2-12.sashkadancer2006.workers.dev
- Опублікований API: https://taskflow-api.sashkadancer2006.workers.dev/api/health
- Документація API: [taskflow-api/README.md](taskflow-api/README.md)

### Робота 2.13: база даних Cloudflare D1 (гілка `practical-10-d1`)

`taskflow-api` зберігає проєкти й завдання в базі D1 `taskflow-db` (CRUD-маршрути `/api/projects`, `/api/tasks`, статистика `/api/statistics`). Окремий екран **«Серверні дані»** (`/server-data/`, посилання на головній сторінці) працює з ним через `src/services/d1-client.js`. Pinia та IndexedDB не змінюються й ще не синхронізовані з D1.

CRUD API поки без авторизації, тому працює **лише локально** і не публікується (`workers_dev: false`). Запуск:

```bash
cp .env.example .env.local                                  # VITE_API_URL=http://localhost:8787
cd taskflow-api && npx wrangler d1 migrations apply taskflow-db --local && npx wrangler dev --port 8787
npm run dev -- --port 5173 --strictPort                     # у корені, другий термінал
```

### Робота 2.14: реєстрація, автентифікація та авторизація (гілка `practical-11-auth`)

Облікові записи й серверні сесії: паролі зберігаються як ключі **scrypt** з випадковою сіллю, токени сесій у D1 — лише як **SHA-256**. Кожен запит до `/api/tasks` і `/api/projects` потребує заголовка `Authorization: Bearer <token>` і працює лише з записами власника (`owner_id` з сесії). Незахищені маршрути роботи 2.13 вимкнено (файл `d1-api.js` видалено).

- `src/App.vue` — навчальна оболонка: форма входу/реєстрації (`src/pages/AuthPage.vue`) або приватний екран (`src/pages/SecureWorkspace.vue`). Попередній `App.vue` з усіма сторінками збережено як `src/AppBeforeAuth.vue` (інтеграція — робота № 12).
- `src/services/secureApi.js` — запити до `/api` з токеном із `sessionStorage`; `src/store/auth.js` — сховище Pinia `auth`.
- Додаткові завдання: повідомлення про завершення сесії й повторний вхід; обмеження частоти спроб входу (429); тест, що `owner_id` у JSON ігнорується; локальна копія в IndexedDB окремо для кожного акаунта (`src/services/userCache.js`, база `taskflow-user-<user_id>` видаляється при виході).

Лише локально (локальна D1, `workers_dev: false`). Vite проксіює `/api` на Worker, тому `.env.local` не потрібен:

```bash
cd taskflow-api && npx wrangler d1 migrations apply DB --local && npx wrangler dev --port 8787
npm run dev                                                 # у корені, другий термінал → http://localhost:5173
```

### Робота 2.15: Kanban-дошка, офлайн-синхронізація та публікація (гілка `practical-12-sync`)

Після входу відкривається **Kanban-дошка** (`src/pages/KanbanPage.vue`, колонки «Нові», «У роботі», «Виконано»); перемикач «Завдання і проєкти» відкриває форму CRUD роботи 2.14. Зміна статусу картки працює й без мережі:

- `src/services/boardDb.js` — база IndexedDB `taskflow-board-v12`: `snapshots` (ключ `owner`, останній підтверджений сервером список) і `outbox` (ключ `[owner, taskId]`, бажаний статус, початкова версія, `opId`, повідомлення про конфлікт);
- `src/services/syncBoard.js` — надсилає чергу (`PATCH /api/tasks/{id}/status` зі статусом і версією), читає свіжий список (`GET /api/tasks`) і записує знімок разом із рішенням щодо черги однією транзакцією; Web Locks серіалізує синхронізацію між вкладками;
- сервер змінює статус лише за збігу `id`, власника й `status_version` (міграція `0005_status_revision.sql`, тригер збільшує версію); застаріла зміна → **409** і панель «Прийняти стан сервера», видалена картка → **404** і «Прибрати намір».

Один Worker `taskflow-s44-12` віддає і PWA (`dist`), і `/api` (`assets.run_worker_first`), тому клієнт працює з відносним шляхом `/api` і після публікації. Сайт і API роботи 2.12 (гілка `main`) не змінюються.

```bash
npm run build          # клієнт → dist
npm run local          # Worker + dist + локальна D1 → http://127.0.0.1:8787 (залишити відкритим)
npm test               # другий термінал: автотест синхронізації (два навчальні акаунти)
npm run test:worker    # Vitest для Worker (тестова D1)
cd taskflow-api && npx wrangler deploy --dry-run
```

- Опублікований реліз: https://taskflow-s44-12.sashkadancer2006.workers.dev (`/api/health` → `{"ok":true}`)

### Робота 2.16: лічильник конфліктів на Kanban-дошці (гілка `practical-13-conflicts`)

Поряд із довжиною черги дошка показує кількість **невирішених конфліктів статусу**: `Онлайн · У черзі: 2 · Конфліктів: 2`.

- `src/services/syncBoard.js` — у разі 409 або 404 передає числовий `error.status` у поле `issueStatus`;
- `src/services/boardDb.js` — `settle()` записує до запису outbox `issueStatus` і пояснення `issue`;
- `src/services/statusConflict.js` — `isStatusConflict(edit)`: для нових записів конфлікт — `issueStatus === 409`; для записів, збережених до 2.16 (без `issueStatus`), — збіг тексту `issue` з попереднім повідомленням про конфлікт;
- `src/pages/KanbanPage.vue` — `conflictCount = pending.filter(isStatusConflict).length`;
- `tests/conflict-count.test.mjs` — 4 тести: нові й раніше збережені записи, підрахунок після прийняття рішень.

Зміна офлайн дає «У черзі: 1, конфліктів: 0» (сервер ще не відповів), відповідь 409 — «1 і 1», видалена картка (404) — «1 і 0» до рішення користувача.

```bash
node --test tests/conflict-count.test.mjs   # 4 успішні тести, сервер не потрібен
npm run build
cd taskflow-api && npx wrangler d1 migrations apply DB --local && cd ..
npm run local                               # http://127.0.0.1:8787
```

## Запуск

Клієнт (термінал 1, http://localhost:5173):

```bash
npm install
npm run dev
```

Сервер API (термінал 2, http://localhost:8787):

```bash
cd taskflow-api
npm install
npx wrangler dev
```

Режим розробки з Vue DevTools (вкладка Pinia — сховища `tasks` і `projects`):

```bash
npm run dev:devtools
```

## Збірка

```bash
npm run build
npm run preview
```

Адреса API для production-збірки задається змінною `VITE_TASKFLOW_API_URL` у файлі `.env.production`.

## Розгортання

Робота 2.15: навчальний Worker `taskflow-s44-12` (PWA + API + D1 `taskflow-db`) публікується вручну з гілки `practical-12-sync`:

```bash
npm run build
cd taskflow-api
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
```

Два проєкти Cloudflare Workers роботи 2.12, підключені до цього репозиторію, автоматично публікуються після `git push` у гілку `main`:

| Worker | Каталог | Конфігурація |
|---|---|---|
| `yasenoviy-c-44-2-12` (клієнт) | корінь репозиторію | `wrangler.jsonc`, збірка `npm run build` |
| `taskflow-api` (REST API) | `taskflow-api/` | `taskflow-api/wrangler.jsonc` |
