// src/services/statusConflict.js — чи є запис outbox конфліктом статусу (робота 2.16).
// Нові записи (після роботи 2.16) зберігають числовий код відповіді сервера в issueStatus.
// У записах, збережених до 2.16, причину збережено лише як текст issue, тому для них
// функція порівнює попереднє повідомлення про конфлікт.
const legacyConflict = 'Статус змінився в іншій вкладці.';

export function isStatusConflict(edit) {
  if (edit.issueStatus === undefined) {
    return edit.issue === legacyConflict;
  }
  return edit.issueStatus === 409;
}
