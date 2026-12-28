// taskflow-api/src/index.js — точка входу API (роботи 2.14–2.15).
// Незахищені маршрути роботи 2.13 (src/d1-api.js) вимкнено й видалено:
// доступ до /api/tasks і /api/projects можливий лише з чинною сесією.
// Робота 2.15: той самий Worker віддає статичні файли PWA з ../dist (assets у wrangler.jsonc);
// до коду Worker потрапляють лише /api та /api/* (run_worker_first).
import { HttpError, json, UUID } from './http.js';
import { authRoute, currentUser } from './auth.js';
import { resourceRoute } from './resources.js';
import { changeStatus } from './status.js';

export default {
  async fetch(request, env) {
    try {
      const path = new URL(request.url).pathname;
      if (path === '/api/health' && request.method === 'GET') {
        return json({ ok: true });
      }
      if (path.startsWith('/api/auth/')) {
        return await authRoute(request, env.DB, path);
      }
      // Робота 2.15: PATCH /api/tasks/:id/status — лише після перевірки сесії
      const statusRoute = path.match(/^\/api\/tasks\/([^/]+)\/status$/);
      if (statusRoute) {
        const user = await currentUser(request, env.DB);
        if (!UUID.test(statusRoute[1])) throw new HttpError(400, 'Invalid id');
        return await changeStatus(request, env.DB, statusRoute[1], user.id);
      }
      if (/^\/api\/(tasks|projects)(?:\/|$)/.test(path)) {
        const user = await currentUser(request, env.DB);
        return await resourceRoute(request, env.DB, path, user.id);
      }
      return json({ error: 'Not found' }, 404);
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: error.message }, error.status, error.headers);
      }
      console.error('Request failed', error.name);
      return json({ error: 'Internal server error' }, 500);
    }
  },
};
