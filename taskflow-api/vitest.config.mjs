import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Робота 2.13: тести виконуються з окремою тестовою D1, до якої застосовуються ті самі міграції.
export default defineConfig(async () => {
	const migrations = await readD1Migrations(fileURLToPath(new URL("./migrations", import.meta.url)));
	return {
		plugins: [
			cloudflareTest({
				wrangler: { configPath: "./wrangler.jsonc" },
				miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
			}),
		],
		// Робота 2.15: тести з десятками викликів scrypt (обмеження спроб входу) тривають ~5 с —
		// стандартних 5 с Vitest замало, коли паралельно працює wrangler dev.
		test: { setupFiles: ["./test/apply-migrations.js"], testTimeout: 30000 },
	};
});
