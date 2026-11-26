# TaskFlow Demo

PWA-застосунок для управління завданнями на Vue 3 + Framework7 + Vite. Спільний стан (завдання, проєкти, фільтри) зберігається у сховищах Pinia.

Завдання та проєкти постійно зберігаються в браузері — у базі IndexedDB `taskflow-db` (сховища `tasks`, `projects`, `metadata`, бібліотека `idb`). Модулі `src/services/database.js` і `src/services/persistence.js` відновлюють дані до показу інтерфейсу та автоматично записують кожну зміну. Фільтри й пошук у базу не записуються.

Серверна частина — навчальний REST API на Cloudflare Workers у папці [`taskflow-api/`](taskflow-api/README.md) (окремий проєкт зі своїм `package.json` і `wrangler.jsonc`). Клієнт звертається до нього через модуль `src/services/taskflowApi.js`; стан з’єднання показано на сторінці «Налаштування».

- Опублікований застосунок: https://yasenoviy-c-44-2-12.sashkadancer2006.workers.dev
- Опублікований API: https://taskflow-api.sashkadancer2006.workers.dev/api/health
- Документація API: [taskflow-api/README.md](taskflow-api/README.md)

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

Два проєкти Cloudflare Workers, підключені до цього репозиторію, автоматично публікуються після `git push` у гілку `main`:

| Worker | Каталог | Конфігурація |
|---|---|---|
| `yasenoviy-c-44-2-12` (клієнт) | корінь репозиторію | `wrangler.jsonc`, збірка `npm run build` |
| `taskflow-api` (REST API) | `taskflow-api/` | `taskflow-api/wrangler.jsonc` |
