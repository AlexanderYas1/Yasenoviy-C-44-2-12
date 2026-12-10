-- Migration number: 0002 	 2026-12-10T11:06:48.713Z
-- Додаткове завдання: дедлайн завдання (необов'язковий, формат РРРР-ММ-ДД)
ALTER TABLE tasks ADD COLUMN dueDate TEXT
  CHECK(dueDate IS NULL OR dueDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
