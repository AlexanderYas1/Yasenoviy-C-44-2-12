// src/services/boardDb.js — локальний стан Kanban-дошки (робота 2.15).
// База taskflow-board-v12, два сховища:
//  • snapshots, ключ owner — останній підтверджений сервером список карток власника
//    (для кожної: id, title, status, status_version);
//  • outbox, ключ [owner, taskId] — незавершені наміри користувача: бажаний статус,
//    початкова версія, назва, ключ конкретної зміни (opId), повідомлення про проблему (issue)
//    і, починаючи з роботи 2.16, числовий код відповіді сервера (issueStatus: 409 або 404).
// Записи різних акаунтів розділяє поле owner (= user.id із перевіреної сесії).
import { openDB } from 'idb';

export const BOARD_DB = 'taskflow-board-v12';

// Повідомлення іншим вкладкам цього профілю: дошку треба перечитати з IndexedDB
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(BOARD_DB) : null;
export function onBoardChange(listener) {
  if (!channel) return () => {};
  const handler = event => listener(event.data);
  channel.addEventListener('message', handler);
  return () => channel.removeEventListener('message', handler);
}
const notify = owner => channel?.postMessage({ owner });

let dbPromise = null;
function boardDb() {
  dbPromise ??= openDB(BOARD_DB, 1, {
    upgrade(db) {
      db.createObjectStore('snapshots', { keyPath: 'owner' });
      const outbox = db.createObjectStore('outbox', { keyPath: ['owner', 'taskId'] });
      outbox.createIndex('owner', 'owner');
    },
  });
  return dbPromise;
}

// Знімок і черга одного власника
export async function readBoard(owner) {
  const db = await boardDb();
  const tx = db.transaction(['snapshots', 'outbox']);
  const [snapshot, pending] = await Promise.all([
    tx.objectStore('snapshots').get(owner),
    tx.objectStore('outbox').index('owner').getAll(owner),
    tx.done,
  ]);
  return { cards: snapshot?.cards ?? [], savedAt: snapshot?.savedAt ?? null, pending };
}

// 1. Запис наміру. add() (не put) приймає лише одну незавершену зміну для картки:
// поки попередню не узгоджено, повторний add() для [owner, taskId] завершиться ConstraintError.
export async function enqueue(owner, card, status) {
  const db = await boardDb();
  const edit = {
    owner,
    taskId: card.id,
    status,                        // бажаний статус
    version: card.status_version,  // версія, яку бачив користувач
    title: card.title,
    opId: crypto.randomUUID(),     // ключ конкретної зміни
    issue: null,
    createdAt: new Date().toISOString(),
  };
  await db.add('outbox', edit);
  notify(owner);
  return edit;
}

// 3. Підтвердження результату: новий знімок і рішення щодо черги — однією транзакцією.
// Запис видаляється (або отримує issue) лише якщо його opId збігається з надісланим:
// намір, створений уже після відправлення PATCH, не буде втрачено.
export async function settle(owner, decisions, cards) {
  const db = await boardDb();
  const tx = db.transaction(['snapshots', 'outbox'], 'readwrite');
  const outbox = tx.objectStore('outbox');
  await tx.objectStore('snapshots').put({ owner, cards, savedAt: new Date().toISOString() });
  for (const { edit, issue, issueStatus } of decisions) {
    const current = await outbox.get([owner, edit.taskId]);
    if (!current || current.opId !== edit.opId) continue;
    // робота 2.16: поряд із поясненням issue зберігаємо числовий код відповіді (409/404)
    if (issue) await outbox.put({ ...current, issue, issueStatus });
    else await outbox.delete([owner, edit.taskId]);
  }
  await tx.done;
  notify(owner);
}

// «Прийняти стан сервера» / «Прибрати намір»: видалити конкретну зміну з черги
export async function dismiss(owner, taskId, opId) {
  const db = await boardDb();
  const tx = db.transaction('outbox', 'readwrite');
  const current = await tx.store.get([owner, taskId]);
  if (current && current.opId === opId) await tx.store.delete([owner, taskId]);
  await tx.done;
  notify(owner);
}
