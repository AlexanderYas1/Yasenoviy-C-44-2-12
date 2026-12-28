// tests/sync.e2e.test.mjs — автотест синхронізації статусу (робота 2.15, `npm test`).
// Працює з уже запущеним Worker (`npm run build`, потім `npm run local` в іншому терміналі):
// UI і API за однією адресою. Створює два окремі навчальні акаунти в локальній D1.
// Інша адреса: TASKFLOW_URL=https://… npm test (наприклад, для приймання хмарного релізу).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = (process.env.TASKFLOW_URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
// Навчальний пароль із методички № 11 — лише для тестових акаунтів *@example.test
const PASSWORD = process.env.TASKFLOW_TEST_PASSWORD ?? 'Lab-only-pass-2026!';
const run = Date.now().toString(36);
const state = {};

async function call(method, path, { token, body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = response.headers.get('content-type') ?? '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, type, data };
}
const api = (method, path, options) => call(method, `/api${path}`, options);
const card = async (token, id) => (await api('GET', `/tasks/${id}`, { token })).data;
const patch = (token, id, status, version) =>
  api('PATCH', `/tasks/${id}/status`, { token, body: { status, version } });

test('1. Одна адреса: / — HTML оболонки PWA, /api/health — JSON', async t => {
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.type, /text\/html/);
  assert.match(page.data, /<div id="app">/);
  const health = await api('GET', '/health');
  assert.equal(health.status, 200);
  assert.match(health.type, /application\/json/);
  assert.deepEqual(health.data, { ok: true });
  t.diagnostic(`${BASE}/api/health → ${health.status} ${JSON.stringify(health.data)}`);
});

test('2. Два акаунти; картка «Перевірити мобільну версію» створюється з status_version = 0', async t => {
  for (const name of ['A', 'B']) {
    const email = `lab12-${name.toLowerCase()}-${run}@example.test`;
    const { status, data } = await api('POST', '/auth/register', { body: { email, password: PASSWORD } });
    assert.equal(status, 201, `реєстрація ${name}`);
    state[name] = data.token;
  }
  const project = await api('POST', '/projects', { token: state.A, body: { name: 'Реліз TaskFlow' } });
  assert.equal(project.status, 201);
  const task = await api('POST', '/tasks', { token: state.A, body: {
    title: 'Перевірити мобільну версію', status: 'todo', priority: 'high', projectId: project.data.id,
  } });
  assert.equal(task.status, 201);
  assert.equal(task.data.status, 'todo');
  assert.equal(task.data.status_version, 0);
  state.id = task.data.id;
  t.diagnostic(`картка ${state.id}: todo, status_version 0`);
});

test('3. PATCH з актуальною версією 0 → 200; статус in_progress, версія 1', async t => {
  const result = await patch(state.A, state.id, 'in_progress', 0);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { ok: true });
  const row = await card(state.A, state.id);
  assert.equal(row.status, 'in_progress');
  assert.equal(row.status_version, 1);
  t.diagnostic(`PATCH → ${result.status}; GET → ${row.status}, версія ${row.status_version}`);
});

test('4. Повтор того самого PATCH зі старою версією 0 → 200, версія залишається 1', async t => {
  const result = await patch(state.A, state.id, 'in_progress', 0);
  assert.equal(result.status, 200);
  const row = await card(state.A, state.id);
  assert.equal(row.status, 'in_progress');
  assert.equal(row.status_version, 1);
  t.diagnostic(`повтор PATCH → ${result.status}; версія ${row.status_version}`);
});

test('5. Застаріла версія 0 з іншим статусом done → 409; у D1 лишається in_progress', async t => {
  const result = await patch(state.A, state.id, 'done', 0);
  assert.equal(result.status, 409);
  assert.equal(result.data.error, 'Status changed on the server');
  const row = await card(state.A, state.id);
  assert.equal(row.status, 'in_progress');
  assert.equal(row.status_version, 1);
  t.diagnostic(`PATCH → ${result.status} ${result.data.error}; D1: ${row.status}, версія ${row.status_version}`);
});

test('6. Другий акаунт: список порожній, PATCH і GET картки першого → 404', async t => {
  const list = await api('GET', '/tasks', { token: state.B });
  assert.equal(list.status, 200);
  assert.deepEqual(list.data, []);
  const foreign = await patch(state.B, state.id, 'done', 1);
  assert.equal(foreign.status, 404);
  assert.equal((await api('GET', `/tasks/${state.id}`, { token: state.B })).status, 404);
  const row = await card(state.A, state.id);
  assert.equal(row.status, 'in_progress');
  t.diagnostic(`B: список [] ; PATCH чужої картки → ${foreign.status}; у A без змін (${row.status})`);
});

test('7. Форма № 11 (PUT): опис не змінює версію, зміна статусу збільшує її на 1', async t => {
  const row = await card(state.A, state.id);
  const base = { title: row.title, status: row.status, priority: row.priority, projectId: row.projectId };
  const described = await api('PUT', `/tasks/${state.id}`, { token: state.A, body: { ...base, description: 'Chrome і Edge' } });
  assert.equal(described.status, 200);
  assert.equal(described.data.status_version, 1);
  const moved = await api('PUT', `/tasks/${state.id}`, { token: state.A, body: { ...base, status: 'done' } });
  assert.equal(moved.status, 200);
  assert.equal((await card(state.A, state.id)).status_version, 2);
  const back = await patch(state.A, state.id, 'in_progress', 2);
  assert.equal(back.status, 200);
  assert.equal((await card(state.A, state.id)).status_version, 3);
  t.diagnostic('опис → версія 1; PUT done → 2; PATCH in_progress (версія 2) → 3');
});

test('8. Перевірки запиту: 400 для статусу й версії, 401 без токена, 405 для GET', async () => {
  assert.equal((await patch(state.A, state.id, 'archived', 3)).status, 400);
  assert.equal((await patch(state.A, state.id, 'done', -1)).status, 400);
  assert.equal((await patch(state.A, state.id, 'done', '3')).status, 400);
  assert.equal((await patch(state.A, 'not-a-uuid', 'done', 3)).status, 400);
  assert.equal((await patch(undefined, state.id, 'done', 3)).status, 401);
  assert.equal((await api('GET', `/tasks/${state.id}/status`, { token: state.A })).status, 405);
});

test('9. Картку видалено до синхронізації → PATCH 404', async t => {
  const removed = await api('DELETE', `/tasks/${state.id}`, { token: state.A });
  assert.equal(removed.status, 200);
  const result = await patch(state.A, state.id, 'done', 3);
  assert.equal(result.status, 404);
  assert.equal(result.data.error, 'Task not found');
  t.diagnostic(`DELETE → ${removed.status}; PATCH → ${result.status} ${result.data.error}`);
});
