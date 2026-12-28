-- Migration number: 0005 	 2026-12-28T07:34:37.984Z
-- Робота 2.15 (практична № 12): версія статусу картки для синхронізації Kanban-дошки.
-- У методичці файл має номер 0003; у цьому проєкті 0003–0004 уже зайняті (робота 2.14),
-- тому Wrangler призначив наступний вільний номер 0005.
-- status_version рахує зміни статусу окремо для кожної картки; нові та наявні записи
-- отримують 0.
ALTER TABLE tasks ADD COLUMN status_version INTEGER NOT NULL DEFAULT 0;

-- Тригер збільшує версію лише тоді, коли статус справді змінився (PATCH дошки
-- або PUT форми роботи 2.14). Зміна опису зі старим статусом лічильник не змінює.
CREATE TRIGGER tasks_status_changed
AFTER UPDATE OF status ON tasks
WHEN NEW.status <> OLD.status
BEGIN
  UPDATE tasks SET status_version = OLD.status_version + 1
  WHERE id = NEW.id;
END;
