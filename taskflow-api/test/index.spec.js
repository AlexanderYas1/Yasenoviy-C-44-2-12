import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, it, expect } from "vitest";

// Кожен тест починає з порожніх таблиць
beforeEach(async () => {
	await env.DB.batch([env.DB.prepare("DELETE FROM tasks"), env.DB.prepare("DELETE FROM projects")]);
});

// CRUD API TaskFlow з D1 (контрольні сценарії 1–15 методички + додаткові завдання)
const BASE = "http://localhost:8787/api";
const ORIGIN = "http://localhost:5173";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const call = (method, path, body, headers = {}) =>
	SELF.fetch(`${BASE}${path}`, {
		method,
		headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
		body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
	});
const data = async (response) => (await response.json()).data;
const project = async (name = "TaskFlow Lab 10") =>
	data(await call("POST", "/projects", { name, description: "D1 practice" }));
const task = async (fields = {}) =>
	data(await call("POST", "/tasks", { title: "Implement CRUD", priority: "high", ...fields }));

describe("Контрольні сценарії", () => {
	it("1. GET /health → 200, database: connected", async () => {
		const response = await call("GET", "/health");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok", database: "connected" });
	});

	it("2–3. POST /projects → 201 з UUID; GET /projects/:id → 200", async () => {
		const created = await call("POST", "/projects", { name: "TaskFlow Lab 10", description: "D1 practice" });
		expect(created.status).toBe(201);
		const body = await data(created);
		expect(body.id).toMatch(UUID);
		expect(body.createdAt).toBe(body.updatedAt);
		const read = await call("GET", `/projects/${body.id}`);
		expect(read.status).toBe(200);
		expect((await data(read)).name).toBe("TaskFlow Lab 10");
	});

	it("4–5. POST /tasks з projectId → 201; PUT зі status: done → 200", async () => {
		const p = await project();
		const created = await call("POST", "/tasks", { title: "Implement CRUD", status: "todo", priority: "high", projectId: p.id });
		expect(created.status).toBe(201);
		const t = await data(created);
		expect(t.projectId).toBe(p.id);
		const updated = await call("PUT", `/tasks/${t.id}`, { title: t.title, status: "done", priority: "high", projectId: p.id });
		expect(updated.status).toBe(200);
		expect((await data(updated)).status).toBe("done");
	});

	it("7–9. Помилки валідації → 400", async () => {
		expect((await call("POST", "/tasks", { title: " " })).status).toBe(400);
		const status = await call("POST", "/tasks", { title: "Статус", status: "invalid" });
		expect(status.status).toBe(400);
		expect((await status.json()).error).toBe("Invalid status");
		const missing = await call("POST", "/tasks", { title: "Проєкт", projectId: "no-such-project" });
		expect((await missing.json()).error).toBe("Project not found");
	});

	it("10. GET /tasks/nonexistent → 404", async () => {
		expect((await call("GET", "/tasks/nonexistent")).status).toBe(404);
	});

	it("11–12. DELETE /projects/:id → 204, завдання лишається з projectId = null", async () => {
		const p = await project();
		const t = await task({ projectId: p.id });
		expect((await call("DELETE", `/projects/${p.id}`)).status).toBe(204);
		const after = await call("GET", `/tasks/${t.id}`);
		expect(after.status).toBe(200);
		expect((await data(after)).projectId).toBeNull();
	});

	it("13. DELETE /tasks/:id → 204, наступний GET → 404", async () => {
		const t = await task();
		const removed = await call("DELETE", `/tasks/${t.id}`);
		expect(removed.status).toBe(204);
		expect(await removed.text()).toBe("");
		expect((await call("GET", `/tasks/${t.id}`)).status).toBe(404);
	});

	it("14. OPTIONS з Origin localhost:5173 → 204 і CORS; чужий Origin → 403", async () => {
		const allowed = await call("OPTIONS", "/tasks", undefined, { Origin: ORIGIN, "Access-Control-Request-Method": "POST" });
		expect(allowed.status).toBe(204);
		expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
		expect(allowed.headers.get("Access-Control-Allow-Methods")).toContain("DELETE");
		expect((await call("GET", "/tasks", undefined, { Origin: "https://example.com" })).status).toBe(403);
	});

	it("415 без Content-Type: application/json, 405 для невідомого методу", async () => {
		const noJson = await SELF.fetch(`${BASE}/projects`, { method: "POST", body: "name=x" });
		expect(noJson.status).toBe(415);
		expect((await call("PATCH", "/tasks/abc", { title: "x" })).status).toBe(405);
	});
});

describe("Додаткові завдання", () => {
	it("1. Фільтр ?status=done (WHERE status = ?) і перевірка параметра", async () => {
		await task({ title: "Перше", status: "done" });
		await task({ title: "Друге", status: "todo" });
		const done = await data(await call("GET", "/tasks?status=done"));
		expect(done.map((t) => t.title)).toEqual(["Перше"]);
		expect((await call("GET", "/tasks?status=archived")).status).toBe(400);
	});

	it("2. Пошук за частиною назви (LIKE, % і _ екрануються)", async () => {
		await task({ title: "Налаштувати D1" });
		await task({ title: "Знижка 50%" });
		await task({ title: "Звіт" });
		expect((await data(await call("GET", "/tasks?q=d1"))).map((t) => t.title)).toEqual(["Налаштувати D1"]);
		expect((await data(await call("GET", "/tasks?q=50%25"))).map((t) => t.title)).toEqual(["Знижка 50%"]);
		expect(await data(await call("GET", "/tasks?q=%25"))).toHaveLength(1);
	});

	it("3. Поле dueDate: збереження і перевірка формату", async () => {
		const t = await task({ dueDate: "2026-12-20" });
		expect(t.dueDate).toBe("2026-12-20");
		expect((await task()).dueDate).toBeNull();
		expect((await call("POST", "/tasks", { title: "Дата", dueDate: "2026-02-30" })).status).toBe(400);
		expect((await call("POST", "/tasks", { title: "Дата", dueDate: "20.12.2026" })).status).toBe(400);
	});

	it("4. GET /api/statistics (GROUP BY status)", async () => {
		await task({ status: "todo" });
		await task({ title: "Друге", status: "done" });
		await task({ title: "Третє", status: "done" });
		await project();
		expect(await data(await call("GET", "/statistics"))).toEqual({
			total: 3, byStatus: { todo: 1, in_progress: 0, done: 2 }, projects: 1,
		});
	});

	it("5. Пагінація limit/offset з перевіркою меж", async () => {
		for (const title of ["A", "B", "C"]) await task({ title });
		const page = await (await call("GET", "/tasks?limit=2&offset=1")).json();
		expect(page.data).toHaveLength(2);
		expect(page).toMatchObject({ total: 3, limit: 2, offset: 1 });
		for (const query of ["limit=0", "limit=101", "limit=-1", "offset=-1", "limit=abc"]) {
			expect((await call("GET", `/tasks?${query}`)).status).toBe(400);
		}
	});

	it("6. Видалення неіснуючого запису і помилковий JSON", async () => {
		const missingTask = await call("DELETE", "/tasks/nonexistent");
		expect(missingTask.status).toBe(404);
		expect(await missingTask.json()).toEqual({ error: "Task not found" });
		expect(await (await call("DELETE", "/projects/nonexistent")).json()).toEqual({ error: "Project not found" });
		expect(await (await call("POST", "/tasks", '{ "title": ')).json()).toEqual({ error: "Invalid JSON" });
		expect(await (await call("POST", "/tasks", "[1, 2]")).json()).toEqual({ error: "Expected JSON object" });
	});
});
