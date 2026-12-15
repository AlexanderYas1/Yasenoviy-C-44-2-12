// src/services/userCache.js — дод. завдання 4 (робота 2.14).
// Прив'язка локальних IndexedDB-даних до user_id:
//  • окрема база для кожного акаунта: taskflow-user-<user_id>;
//  • кожен знімок містить ownerId, а записи — owner_id із сервера; під час читання
//    повертаються лише записи поточного користувача;
//  • при виході база поточного користувача видаляється (deleteDB), а при вході іншого
//    акаунта — бази всіх інших користувачів цього браузера.
// Стара офлайн-база роботи 2.10 (taskflow-db) до облікових записів не підключена.
import { openDB, deleteDB } from 'idb';

const PREFIX = 'taskflow-user-';
export const userDatabaseName = userId => `${PREFIX}${userId}`;

async function withDb(userId, action) {
  const db = await openDB(userDatabaseName(userId), 1, {
    upgrade(database) { database.createObjectStore('snapshots'); },
  });
  try { return await action(db); }
  finally { db.close(); } // відкрите з'єднання блокувало б deleteDB при виході
}

export function saveSnapshot(userId, kind, rows) {
  const value = { ownerId: userId, savedAt: new Date().toISOString(), rows: JSON.parse(JSON.stringify(rows)) };
  return withDb(userId, db => db.put('snapshots', value, kind));
}

export async function readSnapshot(userId, kind) {
  const value = await withDb(userId, db => db.get('snapshots', kind));
  if (value?.ownerId !== userId) return null;
  return { ...value, rows: value.rows.filter(row => row.owner_id === userId) };
}

export function deleteUserCache(userId) {
  return deleteDB(userDatabaseName(userId));
}

export async function deleteOtherUsersCaches(userId) {
  if (!indexedDB.databases) return;
  const keep = userDatabaseName(userId);
  for (const { name } of await indexedDB.databases()) {
    if (name?.startsWith(PREFIX) && name !== keep) await deleteDB(name);
  }
}
