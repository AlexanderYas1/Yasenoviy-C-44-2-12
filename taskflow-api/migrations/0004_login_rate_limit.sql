-- Migration number: 0004 	 2026-12-15T08:45:44.012Z
-- Робота 2.14, дод. завдання 2: лічильники невдалих спроб входу.
-- key — SHA-256 від «email + IP» або від IP (відкриті email та IP не зберігаються).

CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_login_attempts_window ON login_attempts(window_start);
