import { SELF, env } from "cloudflare:test";
import { createHash } from "node:crypto";
import { beforeEach, describe, it, expect } from "vitest";

// Робота 2.14: автентифікація, сесії та контроль власника.
// Сховище тестової D1 між тестами не ізолюється — кожен тест починає з порожніх таблиць.
beforeEach(async () => {
	await env.DB.batch(
		["sessions", "login_attempts", "tasks", "projects", "users"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
	);
});

const BASE = "http://localhost:8787/api";
const PASSWORD = "Lab-only-pass-2026!";
const A = "test-a@example.test";
const B = "test-b@example.test";

const call = (method, path, { token, body, headers = {} } = {}) =>
	SELF.fetch(`${BASE}${path}`, {
		method,
		headers: {
			...(body !== undefined ? { "Content-Type": "application/json" } : {}),
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...headers,
		},
		body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
	});
const register = async (email) => (await call("POST", "/auth/register", { body: { email, password: PASSWORD } })).json();
const login = (email, password = PASSWORD, headers = {}) => call("POST", "/auth/login", { body: { email, password }, headers });
const taskJson = (extra = {}) => ({ title: "Task A", description: "Lab", status: "todo", priority: "medium", project_id: null, ...extra });
const create = async (token, kind, body) => (await call("POST", `/${kind}`, { token, body })).json();

describe("Таблиця перевірок 1–17 (методичка, розділ 14)", () => {
	it("1–4. Реєстрація 201, повторна 409, неправильний пароль 401, правильний вхід 200", async () => {
		const first = await call("POST", "/auth/register", { body: { email: A, password: PASSWORD } });
		expect(first.status).toBe(201);
		const created = await first.json();
		expect(created.token).toMatch(/^[a-f0-9]{64}$/);
		expect(created.user.email).toBe(A);
		expect((await call("POST", "/auth/register", { body: { email: A, password: PASSWORD } })).status).toBe(409);
		const wrong = await login(A, "Wrong-password-2026!");
		expect(wrong.status).toBe(401);
		expect((await wrong.json()).error).toBe("Invalid credentials");
		const ok = await login(A);
		expect(ok.status).toBe(200);
		expect((await ok.json()).token).toMatch(/^[a-f0-9]{64}$/);
	});

	it("5–7. Без токена 401; /auth/me з tokenA 200; POST /projects і /tasks 201", async () => {
		const a = await register(A);
		expect((await call("GET", "/tasks")).status).toBe(401);
		const me = await call("GET", "/auth/me", { token: a.token });
		expect(me.status).toBe(200);
		expect((await me.json()).email).toBe(A);
		const p = await call("POST", "/projects", { token: a.token, body: { name: "Project A" } });
		expect(p.status).toBe(201);
		const t = await call("POST", "/tasks", { token: a.token, body: taskJson({ project_id: (await p.json()).id }) });
		expect(t.status).toBe(201);
		expect((await t.json()).owner_id).toBe(a.user.id);
	});

	it("8–12. tokenB не бачить і не змінює записи A: список порожній, GET/PUT/DELETE 404, чужий project_id 404", async () => {
		const a = await register(A);
		const b = await register(B);
		const project = await create(a.token, "projects", { name: "Project A" });
		const task = await create(a.token, "tasks", taskJson({ project_id: project.id }));
		expect(await (await call("GET", "/tasks", { token: b.token })).json()).toEqual([]);
		expect(await (await call("GET", "/projects", { token: b.token })).json()).toEqual([]);
		expect((await call("GET", `/tasks/${task.id}`, { token: b.token })).status).toBe(404);
		expect((await call("PUT", `/tasks/${task.id}`, { token: b.token, body: taskJson({ title: "Hacked" }) })).status).toBe(404);
		expect((await call("DELETE", `/tasks/${task.id}`, { token: b.token })).status).toBe(404);
		const foreign = await call("POST", "/tasks", { token: b.token, body: taskJson({ project_id: project.id }) });
		expect(foreign.status).toBe(404);
		expect((await foreign.json()).error).toBe("Project not found");
		// запис A не змінився
		expect((await (await call("GET", `/tasks/${task.id}`, { token: a.token })).json()).title).toBe("Task A");
	});

	it("13–14. PUT власного завдання 200; DELETE проєкту із завданням 409", async () => {
		const a = await register(A);
		const project = await create(a.token, "projects", { name: "Project A" });
		const task = await create(a.token, "tasks", taskJson({ project_id: project.id }));
		const put = await call("PUT", `/tasks/${task.id}`, { token: a.token, body: taskJson({ status: "done", priority: "high", project_id: project.id }) });
		expect(put.status).toBe(200);
		const updated = await put.json();
		expect([updated.status, updated.priority]).toEqual(["done", "high"]);
		const del = await call("DELETE", `/projects/${project.id}`, { token: a.token });
		expect(del.status).toBe(409);
		expect((await del.json()).error).toBe("Project is not empty");
	});

	it("15–17. Вихід 200; старий tokenA → 401; вигаданий токен → 401", async () => {
		const a = await register(A);
		const out = await call("POST", "/auth/logout", { token: a.token });
		expect(out.status).toBe(200);
		expect(await out.json()).toEqual({ ok: true });
		expect((await call("GET", "/auth/me", { token: a.token })).status).toBe(401);
		expect((await call("GET", "/tasks", { token: "f".repeat(64) })).status).toBe(401);
	});
});

describe("Додаткові перевірки безпеки", () => {
	it("Пароль — scrypt з випадковою сіллю, токен у D1 — лише SHA-256", async () => {
		const a = await register(A);
		await register(B); // той самий пароль у B
		const users = (await env.DB.prepare("SELECT email, password_hash, salt FROM users ORDER BY email").all()).results;
		for (const u of users) {
			expect(u.password_hash).toMatch(/^[a-f0-9]{64}$/);
			expect(u.salt).toMatch(/^[a-f0-9]{32}$/);
			expect(u.password_hash).not.toContain(PASSWORD);
		}
		expect(users[0].password_hash).not.toBe(users[1].password_hash); // однаковий пароль — різні хеші
		const session = await env.DB.prepare("SELECT token_hash FROM sessions WHERE user_id = ?").bind(a.user.id).first();
		expect(session.token_hash).toBe(createHash("sha256").update(a.token).digest("hex"));
		expect(session.token_hash).not.toBe(a.token);
	});

	it("Зміна пріоритету й видалення власного завдання; Cache-Control: no-store", async () => {
		const a = await register(A);
		const task = await create(a.token, "tasks", taskJson());
		const put = await call("PUT", `/tasks/${task.id}`, { token: a.token, body: taskJson({ priority: "low" }) });
		expect((await put.json()).priority).toBe("low");
		expect(put.headers.get("Cache-Control")).toBe("no-store");
		const del = await call("DELETE", `/tasks/${task.id}`, { token: a.token });
		expect(await del.json()).toEqual({ ok: true });
		expect((await call("GET", `/tasks/${task.id}`, { token: a.token })).status).toBe(404);
	});

	it("Старі записи з owner_id = NULL не показуються жодному акаунту", async () => {
		await env.DB.prepare(
			"INSERT INTO tasks (id, title, createdAt, updatedAt) VALUES ('22222222-2222-4222-8222-222222222222', 'Legacy', 'x', 'x')",
		).run();
		const a = await register(A);
		expect(await (await call("GET", "/tasks", { token: a.token })).json()).toEqual([]);
		expect((await call("GET", "/tasks/22222222-2222-4222-8222-222222222222", { token: a.token })).status).toBe(404);
	});

	it("Помилки запитів: 400 (дані, id), 415, 405; /api/health", async () => {
		const a = await register(A);
		expect(await (await call("GET", "/health")).json()).toEqual({ ok: true });
		expect((await call("POST", "/auth/register", { body: { email: "bad", password: "short" } })).status).toBe(400);
		expect((await call("POST", "/tasks", { token: a.token, body: taskJson({ status: "archived" }) })).status).toBe(400);
		expect((await call("POST", "/tasks", { token: a.token, body: taskJson({ title: "  " }) })).status).toBe(400);
		expect((await call("POST", "/tasks", { token: a.token, body: taskJson({ dueDate: "2026-02-30" }) })).status).toBe(400);
		expect((await call("GET", "/tasks/123", { token: a.token })).status).toBe(400);
		expect((await call("POST", "/tasks", { token: a.token, body: "{bad", headers: { "Content-Type": "application/json" } })).status).toBe(400);
		expect((await SELF.fetch(`${BASE}/tasks`, { method: "POST", headers: { Authorization: `Bearer ${a.token}` }, body: "x" })).status).toBe(415);
		expect((await call("PATCH", "/tasks", { token: a.token })).status).toBe(405);
	});
});

describe("Додаткові завдання", () => {
	it("1. Прострочена сесія → 401 «Session expired», запис сесії видаляється", async () => {
		const a = await register(A);
		expect(a.expiresAt - Math.floor(Date.now() / 1000)).toBeGreaterThan(28790);
		await env.DB.prepare("UPDATE sessions SET expires_at = 0").run();
		const expired = await call("GET", "/auth/me", { token: a.token });
		expect(expired.status).toBe(401);
		expect((await expired.json()).error).toBe("Session expired");
		expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions").first()).n).toBe(0);
		expect((await (await call("GET", "/tasks", { token: a.token })).json()).error).toBe("Unauthorized");
		expect((await login(A)).status).toBe(200); // повторний вхід
	});

	it("2. 5 невдалих спроб для email + IP → 429 з Retry-After; інший IP не заблоковано", async () => {
		await register(A);
		const ip1 = { "CF-Connecting-IP": "203.0.113.10" };
		for (let i = 0; i < 5; i++) expect((await login(A, "Wrong-password-2026!", ip1)).status).toBe(401);
		const blocked = await login(A, PASSWORD, ip1); // навіть правильний пароль
		expect(blocked.status).toBe(429);
		expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(890);
		expect((await login(A, PASSWORD, { "CF-Connecting-IP": "198.51.100.7" })).status).toBe(200);
		// після завершення блокування (імітація: минуло 15 хв) вхід знову можливий
		await env.DB.prepare("UPDATE login_attempts SET blocked_until = 0, window_start = 0").run();
		expect((await login(A, PASSWORD, ip1)).status).toBe(200);
	});

	it("2. 20 невдалих спроб з одного IP для різних email → 429 для будь-якого email", async () => {
		const ip = { "CF-Connecting-IP": "203.0.113.20" };
		for (let i = 0; i < 20; i++) expect((await login(`user${i}@example.test`, "Wrong-password-2026!", ip)).status).toBe(401);
		expect((await login("other@example.test", "Wrong-password-2026!", ip)).status).toBe(429);
	});

	it("3. Поле owner_id у JSON не дозволяє передати запис іншому користувачу", async () => {
		const a = await register(A);
		const b = await register(B);
		const task = await create(a.token, "tasks", taskJson({ owner_id: b.user.id }));
		expect(task.owner_id).toBe(a.user.id);
		const project = await create(a.token, "projects", { name: "Project A", owner_id: b.user.id });
		expect(project.owner_id).toBe(a.user.id);
		const put = await (await call("PUT", `/tasks/${task.id}`, { token: a.token, body: taskJson({ owner_id: b.user.id }) })).json();
		expect(put.owner_id).toBe(a.user.id);
		expect(await (await call("GET", "/tasks", { token: b.token })).json()).toEqual([]);
		expect((await call("GET", `/tasks/${task.id}`, { token: b.token })).status).toBe(404);
		const row = await env.DB.prepare("SELECT owner_id FROM tasks WHERE id = ?").bind(task.id).first();
		expect(row.owner_id).toBe(a.user.id);
	});
});

// Робота 2.15: зміна статусу з перевіркою версії (PATCH /api/tasks/:id/status)
describe("Робота 2.15: версія статусу", () => {
	const patch = (token, id, status, version) => call("PATCH", `/tasks/${id}/status`, { token, body: { status, version } });
	const version = async (id) => (await env.DB.prepare("SELECT status, status_version FROM tasks WHERE id = ?").bind(id).first());

	it("Міграція 0005: нова картка має status_version = 0", async () => {
		const a = await register(A);
		const task = await create(a.token, "tasks", taskJson());
		expect(task.status_version).toBe(0);
	});

	it("PATCH 200 → версія 1; повтор зі старою версією 200 без зміни; застаріла версія 409", async () => {
		const a = await register(A);
		const task = await create(a.token, "tasks", taskJson());
		expect((await patch(a.token, task.id, "in_progress", 0)).status).toBe(200);
		expect(await version(task.id)).toEqual({ status: "in_progress", status_version: 1 });
		const repeat = await patch(a.token, task.id, "in_progress", 0);
		expect(repeat.status).toBe(200);
		expect(await version(task.id)).toEqual({ status: "in_progress", status_version: 1 });
		const stale = await patch(a.token, task.id, "done", 0);
		expect(stale.status).toBe(409);
		expect((await stale.json()).error).toBe("Status changed on the server");
		expect(await version(task.id)).toEqual({ status: "in_progress", status_version: 1 });
	});

	it("Чужа або видалена картка → 404; власник із сесії, а не з тіла запиту", async () => {
		const a = await register(A);
		const b = await register(B);
		const task = await create(a.token, "tasks", taskJson());
		const foreign = await call("PATCH", `/tasks/${task.id}/status`, { token: b.token, body: { status: "done", version: 0, owner_id: a.user.id } });
		expect(foreign.status).toBe(404);
		expect(await version(task.id)).toEqual({ status: "todo", status_version: 0 });
		expect((await call("DELETE", `/tasks/${task.id}`, { token: a.token })).status).toBe(200);
		expect((await patch(a.token, task.id, "done", 0)).status).toBe(404);
	});

	it("Тригер: PUT форми зі зміною опису не змінює версію, зі зміною статусу — збільшує", async () => {
		const a = await register(A);
		const task = await create(a.token, "tasks", taskJson());
		await call("PUT", `/tasks/${task.id}`, { token: a.token, body: taskJson({ description: "Інший опис" }) });
		expect((await version(task.id)).status_version).toBe(0);
		await call("PUT", `/tasks/${task.id}`, { token: a.token, body: taskJson({ status: "done" }) });
		expect(await version(task.id)).toEqual({ status: "done", status_version: 1 });
	});

	it("Помилки: 400 статус/версія/id, 401 без токена, 405 інший метод", async () => {
		const a = await register(A);
		const task = await create(a.token, "tasks", taskJson());
		expect((await patch(a.token, task.id, "archived", 0)).status).toBe(400);
		expect((await patch(a.token, task.id, "done", -1)).status).toBe(400);
		expect((await patch(a.token, task.id, "done", 1.5)).status).toBe(400);
		expect((await patch(a.token, "7", "done", 0)).status).toBe(400);
		expect((await patch(undefined, task.id, "done", 0)).status).toBe(401);
		expect((await call("GET", `/tasks/${task.id}/status`, { token: a.token })).status).toBe(405);
	});
});
