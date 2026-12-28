// src/services/secureApi.js — запити до захищеного API (роботи 2.14–2.15).
// Відносний шлях /api: у розробці — Vite proxy, після публікації — той самий Worker.
// Токен сесії — у sessionStorage (навчальний варіант: доступний JavaScript, вразливий до XSS).
const key = 'taskflow.session';

export const session = {
  get: () => sessionStorage.getItem(key),
  set: token => sessionStorage.setItem(key, token),
  clear: () => sessionStorage.removeItem(key),
};

// Робота 2.15: token можна передати явно (syncBoard), інакше — токен поточної сесії
export async function api(path, method = 'GET', data, token = session.get()) {
  const response = await fetch(`/api${path}`, {
    method,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  // Якщо Worker зупинено, dev proxy повертає порожню відповідь 5xx без JSON
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error ?? 'Сервер недоступний');
    error.status = response.status;
    // дод. завдання 2: скільки секунд чекати після 429
    error.retryAfter = Number(response.headers.get('Retry-After')) || 0;
    if (response.status === 401 && !path.startsWith('/auth/login')) {
      session.clear();
      // дод. завдання 1: причина (Session expired / Unauthorized) передається сховищу
      window.dispatchEvent(new CustomEvent('taskflow:unauthorized', { detail: result.error }));
    }
    throw error;
  }
  return result;
}
