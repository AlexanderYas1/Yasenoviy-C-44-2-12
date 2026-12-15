// taskflow-api/src/rateLimit.js — дод. завдання 2: обмеження частоти спроб входу.
//
// Ключі обмеження (лічильники невдалих спроб у таблиці login_attempts, міграція 0004):
//   1) пара «email + IP» — 5 невдалих спроб за 15 хв → блокування на 15 хв.
//      Захищає конкретний акаунт від перебору паролів з одного джерела. Ключ не лише за email,
//      бо тоді зловмисник міг би навмисно заблокувати чужий акаунт для всіх (DoS):
//      власник з іншої адреси увійде як звичайно.
//   2) лише IP — 20 невдалих спроб за 15 хв для будь-яких email → блокування на 15 хв.
//      Обмежує «розпилення» одного пароля по багатьох акаунтах.
// Час блокування 15 хв: 5 спроб на 15 хв ≈ 480 спроб на добу замість тисяч за хвилину,
// а користувач, який забув пароль, чекає недовго. Перевірка — ДО обчислення scrypt, тож
// заблоковані запити не витрачають CPU. Email та IP зберігаються лише як SHA-256.
import { createHash } from 'node:crypto';
import { HttpError } from './http.js';

export const LOGIN_LIMITS = {
  window: 15 * 60, // вікно підрахунку невдалих спроб, с
  block: 15 * 60, // тривалість блокування, с
  account: 5, // невдалих спроб для пари email + IP
  ip: 20, // невдалих спроб з одного IP (усі email разом)
};

const now = () => Math.floor(Date.now() / 1000);
const digest = value => createHash('sha256').update(value).digest('hex');

export function attemptKeys(request, email) {
  // На Cloudflare заголовок CF-Connecting-IP встановлює сама платформа
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  return [
    { key: digest(`account:${email}|ip:${ip}`), limit: LOGIN_LIMITS.account },
    { key: digest(`ip:${ip}`), limit: LOGIN_LIMITS.ip },
  ];
}

export async function assertLoginAllowed(db, keys) {
  const t = now();
  const row = await db.prepare(`SELECT MAX(blocked_until) AS until
    FROM login_attempts WHERE key IN (?, ?) AND blocked_until > ?`)
    .bind(keys[0].key, keys[1].key, t).first();
  if (row?.until) {
    throw new HttpError(429, 'Too many login attempts',
      { 'Retry-After': String(row.until - t) });
  }
}

export async function registerFailure(db, keys) {
  const t = now();
  const { window, block } = LOGIN_LIMITS;
  await db.batch([
    // прибираємо давні записи, щоб таблиця не росла
    db.prepare('DELETE FROM login_attempts WHERE window_start <= ? AND blocked_until <= ?')
      .bind(t - 86400, t),
    // UPSERT: нове вікно після 15 хв, інакше +1; на межі ліміту — блокування
    ...keys.map(({ key, limit }) => db.prepare(`INSERT INTO login_attempts
      (key, failures, window_start, blocked_until) VALUES (?, 1, ?, 0)
      ON CONFLICT(key) DO UPDATE SET
        failures = CASE WHEN window_start <= ? THEN 1 ELSE failures + 1 END,
        window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END,
        blocked_until = CASE WHEN window_start > ? AND failures + 1 >= ? THEN ? ELSE blocked_until END`)
      .bind(key, t, t - window, t - window, t - window, limit, t + block)),
  ]);
}

// Успішний вхід скидає лічильник пари «email + IP» (лічильник IP лишається)
export async function clearFailures(db, keys) {
  await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(keys[0].key).run();
}
