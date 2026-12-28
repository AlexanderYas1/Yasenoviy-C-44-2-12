// taskflow-api/src/status.js — зміна статусу картки з перевіркою версії (робота 2.15).
// Лістинг методички (Додаток А), адаптований до схеми проєкту:
//  • id картки — текстовий UUID (перевіряється в index.js), а не число;
//  • разом зі статусом оновлюється обов'язкове поле updatedAt (схема роботи 2.13).
// Власник (owner) — завжди user.id із перевіреної сесії, а не з тіла запиту.
import { body, HttpError, json } from './http.js';

const statuses = ['todo', 'in_progress', 'done'];

export async function changeStatus(request, db, id, owner) {
  if (request.method !== 'PATCH') {
    throw new HttpError(405, 'Method not allowed');
  }
  const { status, version } = await body(request);
  if (!statuses.includes(status) || !Number.isSafeInteger(version) || version < 0) {
    throw new HttpError(400, 'Invalid status or version');
  }

  // Один умовний UPDATE: статус змінюється лише за збігу id, власника та версії.
  // Версію збільшує тригер tasks_status_changed (міграція 0005), якщо статус інший.
  const result = await db.prepare(
    'UPDATE tasks SET status = ?, updatedAt = ? WHERE id = ? AND owner_id = ? AND status_version = ?'
  ).bind(status, new Date().toISOString(), id, owner, version).run();
  if (result.meta.changes) return json({ ok: true });

  // Рядок не знайдено — другий запит з тим самим owner розрізняє три причини
  const task = await db.prepare(
    'SELECT status FROM tasks WHERE id = ? AND owner_id = ?'
  ).bind(id, owner).first();
  if (!task) throw new HttpError(404, 'Task not found');      // чужа або видалена картка
  if (task.status === status) return json({ ok: true });      // повтор успішної дії
  throw new HttpError(409, 'Status changed on the server');   // застаріла версія
}
