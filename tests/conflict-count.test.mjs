// tests/conflict-count.test.mjs — лічильник конфліктів статусу (робота 2.16).
// Запуск: node --test tests/conflict-count.test.mjs (сервер і браузер не потрібні).
// Перевіряє isStatusConflict() для нових і раніше збережених записів outbox
// та підрахунок conflictCount = pending.filter(isStatusConflict).length після рішень.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStatusConflict } from '../src/services/statusConflict.js';

const owner = 'user-a';
const CONFLICT = 'Статус змінився в іншій вкладці.';
const GONE = 'Завдання більше недоступне.';

// Запис, який enqueue() кладе в outbox офлайн: issue: null, поля issueStatus ще немає
const queued = (taskId, title, status) => ({
  owner, taskId, status, version: 0, title,
  opId: `op-${taskId}`, issue: null, createdAt: '2026-12-29T10:00:00.000Z',
});
// Те саме, що робить settle(): { ...current, issue, issueStatus } для відповіді 409/404
const answered = (edit, issueStatus) => ({
  ...edit, issueStatus, issue: issueStatus === 409 ? CONFLICT : GONE,
});
// Те саме, що робить dismiss(): прибирає з черги конкретну зміну за opId
const accept = (pending, edit) => pending.filter(item => item.opId !== edit.opId);
const conflictCount = pending => pending.filter(isStatusConflict).length;

test('1. Нові записи: конфліктом є лише issueStatus 409', () => {
  const edit = queued('t1', 'Перевірити мобільну версію', 'in_progress');
  assert.equal(isStatusConflict(edit), false, 'офлайн-запис ще без відповіді сервера');
  assert.equal(isStatusConflict(answered(edit, 409)), true, '409 — конфлікт статусу');
  assert.equal(isStatusConflict(answered(edit, 404)), false, '404 — картку видалено, не конфлікт');
  // Рішення приймається за числовим кодом, а не за текстом пояснення
  assert.equal(isStatusConflict({ ...edit, issueStatus: 409, issue: 'Інший текст' }), true);
  assert.equal(isStatusConflict({ ...edit, issueStatus: 404, issue: CONFLICT }), false);
});

test('2. Раніше збережені записи (без issueStatus) розпізнаються за текстом issue', () => {
  const legacy = queued('t2', 'Оновити іконки застосунку', 'done'); // запис роботи 2.15
  assert.equal('issueStatus' in legacy, false);
  assert.equal(isStatusConflict({ ...legacy, issue: CONFLICT }), true);
  assert.equal(isStatusConflict({ ...legacy, issue: GONE }), false);
  assert.equal(isStatusConflict({ ...legacy, issue: null }), false);
});

test('3. Офлайн: у черзі 2, конфліктів 0; після двох відповідей 409 — 2 і 2', () => {
  let pending = [
    queued('t1', 'Перевірити мобільну версію', 'in_progress'),
    queued('t2', 'Оновити іконки застосунку', 'in_progress'),
  ];
  assert.deepEqual([pending.length, conflictCount(pending)], [2, 0]);
  pending = pending.map(edit => answered(edit, 409));
  assert.deepEqual([pending.length, conflictCount(pending)], [2, 2]);
  // Картку видалено в іншому профілі: запис із 404 лишається в черзі, але не є конфліктом
  const removed = answered(queued('t3', 'Підготувати реліз', 'done'), 404);
  assert.deepEqual([[removed].length, conflictCount([removed])], [1, 0]);
});

test('4. Після прийняття рішень: 2/2 → 1/1 → 0/0, а запис 404 знімається окремо', () => {
  const first = answered(queued('t1', 'Перевірити мобільну версію', 'in_progress'), 409);
  const second = answered(queued('t2', 'Оновити іконки застосунку', 'in_progress'), 409);
  const gone = answered(queued('t3', 'Підготувати реліз', 'done'), 404);
  let pending = [first, second];
  assert.deepEqual([pending.length, conflictCount(pending)], [2, 2]);
  pending = accept(pending, first); // «Прийняти стан сервера» для першої картки
  assert.deepEqual([pending.length, conflictCount(pending)], [1, 1]);
  pending = accept(pending, second);
  assert.deepEqual([pending.length, conflictCount(pending)], [0, 0]);
  pending = [gone];
  assert.deepEqual([pending.length, conflictCount(pending)], [1, 0]);
  pending = accept(pending, gone); // «Прибрати намір»
  assert.deepEqual([pending.length, conflictCount(pending)], [0, 0]);
});
