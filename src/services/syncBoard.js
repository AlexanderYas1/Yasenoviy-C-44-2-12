// src/services/syncBoard.js — синхронізація черги дошки з API (робота 2.15, Додаток Б).
// Адаптація: api() з роботи 2.14 бере токен із sessionStorage; параметр token
// передається явно, щоб уся синхронізація йшла від імені того самого власника.
import { readBoard, settle } from './boardDb.js';
import { api } from './secureApi.js';

export async function syncBoard(owner, token) {
  // Web Locks: одночасно синхронізується лише одна вкладка цього профілю для owner
  await navigator.locks.request(`taskflow-board-${owner}`, async () => {
    const { pending } = await readBoard(owner);
    const decisions = [];
    for (const edit of pending) {
      if (edit.issue) continue; // конфлікт чекає рішення користувача
      try {
        await api(`/tasks/${edit.taskId}/status`, 'PATCH', {
          status: edit.status, version: edit.version,
        }, token);
        decisions.push({ edit });
      } catch (error) {
        // мережа, 401, 5xx — запис лишається в черзі для наступної спроби
        if (![404, 409].includes(error.status)) throw error;
        decisions.push({ edit, issue: error.status === 409
          ? 'Статус змінився в іншій вкладці.'
          : 'Завдання більше недоступне.' });
      }
    }
    // Якщо GET завершиться мережевою помилкою, settle() не виконається і всі записи
    // залишаться в outbox; при повторі сервер поверне 200 для вже досягнутого статусу.
    const rows = await api('/tasks', 'GET', undefined, token);
    const cards = rows.map(({ id, title, status, status_version }) =>
      ({ id, title, status, status_version }));
    await settle(owner, decisions, cards);
  });
}
