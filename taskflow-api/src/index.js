// taskflow-api/src/index.js
// Робота 2.13: демонстраційні маршрути роботи 2.12 замінено на CRUD API з базою D1.
import { handleApi } from './d1-api.js';

export default {
  async fetch(request, env) {
    return handleApi(request, env);
  },
};
