import { applyD1Migrations, env } from "cloudflare:test";

// Схема тестової бази — ті самі файли migrations/*.sql, що й для локальної D1
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
