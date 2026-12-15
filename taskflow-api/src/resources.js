// taskflow-api/src/resources.js — CRUD з перевіркою власника (робота 2.14).
// Адаптація до схеми роботи 2.13: ID — текстові UUID (crypto.randomUUID()),
// зв'язок завдання з проєктом — поле projectId, обов'язкові createdAt/updatedAt,
// дедлайн dueDate (міграція 0002). Власник — завжди user.id із сесії.
import { HttpError, json, body, text, UUID } from './http.js';

const statuses = ['todo', 'in_progress', 'done'];
const priorities = ['low', 'medium', 'high'];

// Білий список таблиць і полів — назви ніколи не беруться із запиту
const fields = {
  projects: ['name'],
  tasks: ['title', 'description', 'status', 'priority', 'projectId', 'dueDate'],
};

function choice(value, values) {
  if (!values.includes(value)) throw new HttpError(400, 'Invalid value');
  return value;
}

// Дедлайн (робота 2.13): null або справжня дата РРРР-ММ-ДД
function dueDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, 'Invalid dueDate');
  }
  return value;
}

async function values(db, table, data, owner) {
  // межі довжини збігаються з CHECK у міграції 0001 (назва проєкту 1–100, завдання 1–150)
  if (table === 'projects') return [text(data.name, 100)];
  // поле схеми — projectId; назву project_id із методички також приймаємо
  const project = data.projectId ?? data.project_id ?? null;
  if (project !== null) {
    if (typeof project !== 'string' || !UUID.test(project)) {
      throw new HttpError(400, 'Invalid project');
    }
    const row = await db.prepare(`SELECT id FROM projects
      WHERE id = ? AND owner_id = ?`).bind(project, owner).first();
    if (!row) throw new HttpError(404, 'Project not found');
  }
  return [text(data.title, 150), text(data.description ?? '', 2000, false),
    choice(data.status ?? 'todo', statuses),
    choice(data.priority ?? 'medium', priorities), project, dueDate(data.dueDate)];
}

export async function resourceRoute(request, db, path, owner) {
  const match = path.match(/^\/api\/(tasks|projects)(?:\/([^/]+))?$/);
  if (!match) throw new HttpError(404, 'Not found');
  const [, table, rawId] = match;
  const id = rawId ?? null;
  if (id !== null && !UUID.test(id)) {
    throw new HttpError(400, 'Invalid id');
  }
  const method = request.method;
  const columns = fields[table];
  if (method === 'GET' && id === null) {
    const { results } = await db.prepare(`SELECT * FROM ${table}
      WHERE owner_id = ? ORDER BY createdAt DESC, id DESC`).bind(owner).all();
    return json(results);
  }
  if (method === 'GET' && id !== null) {
    const row = await db.prepare(`SELECT * FROM ${table}
      WHERE id = ? AND owner_id = ?`).bind(id, owner).first();
    if (!row) throw new HttpError(404, 'Not found');
    return json(row);
  }
  if (method === 'POST' && id === null) {
    const v = await values(db, table, await body(request), owner);
    const stamp = new Date().toISOString();
    const placeholders = columns.map(() => '?').join(', ');
    // owner_id з клієнтського JSON ігнорується — підставляється власник сесії
    const row = await db.prepare(`INSERT INTO ${table}
      (id, ${columns.join(', ')}, owner_id, createdAt, updatedAt)
      VALUES (?, ${placeholders}, ?, ?, ?) RETURNING *`)
      .bind(crypto.randomUUID(), ...v, owner, stamp, stamp).first();
    return json(row, 201);
  }
  if (method === 'PUT' && id !== null) {
    const v = await values(db, table, await body(request), owner);
    const assignments = columns.map(f => `${f} = ?`).join(', ');
    const row = await db.prepare(`UPDATE ${table} SET ${assignments}, updatedAt = ?
      WHERE id = ? AND owner_id = ? RETURNING *`)
      .bind(...v, new Date().toISOString(), id, owner).first();
    if (!row) throw new HttpError(404, 'Not found');
    return json(row);
  }
  if (method === 'DELETE' && id !== null) {
    if (table === 'projects') {
      const task = await db.prepare(`SELECT id FROM tasks
        WHERE projectId = ? AND owner_id = ? LIMIT 1`)
        .bind(id, owner).first();
      if (task) throw new HttpError(409, 'Project is not empty');
    }
    const result = await db.prepare(`DELETE FROM ${table}
      WHERE id = ? AND owner_id = ?`).bind(id, owner).run();
    if (!result.meta.changes) throw new HttpError(404, 'Not found');
    return json({ ok: true });
  }
  throw new HttpError(405, 'Method not allowed');
}
