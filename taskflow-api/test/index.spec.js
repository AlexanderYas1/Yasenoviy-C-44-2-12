import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

// Контракт навчального API TaskFlow (тестові сценарії 1–12 методички + додаткові завдання)
const BASE = "http://localhost:8787";
const ORIGIN = "http://localhost:5173";

const get = (path) => SELF.fetch(`${BASE}${path}`);
const post = (path, body) =>
	SELF.fetch(`${BASE}${path}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});

describe("TaskFlow API — базові маршрути", () => {
	it("1. GET /api/health → 200, status = ok", async () => {
		const response = await get("/api/health");
		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
		expect(await response.json()).toEqual({ status: "ok", service: "taskflow-api" });
	});

	it("2–4. GET /api/tasks з фільтрами status і q", async () => {
		expect((await (await get("/api/tasks")).json()).total).toBe(3);
		expect((await (await get("/api/tasks?status=done")).json()).total).toBe(1);
		expect((await (await get("/api/tasks?q=kanban")).json()).total).toBe(1);
	});

	it("5–6. GET /api/tasks/1 → 200, /api/tasks/999 → 404", async () => {
		const found = await get("/api/tasks/1");
		expect(found.status).toBe(200);
		expect((await found.json()).data.id).toBe(1);
		const missing = await get("/api/tasks/999");
		expect(missing.status).toBe(404);
		expect((await missing.json()).error).toBe("Not Found");
	});

	it("7. GET /api/tasks?status=invalid → 422", async () => {
		const response = await get("/api/tasks?status=invalid");
		expect(response.status).toBe(422);
		expect((await response.json()).fields.status).toBeTruthy();
	});

	it("8–10. POST /api/tasks/validate: 200, 422, 400", async () => {
		const ok = await post("/api/tasks/validate", { title: "  Перевірити API  ", priority: "high" });
		expect(ok.status).toBe(200);
		const okBody = await ok.json();
		expect(okBody.valid).toBe(true);
		expect(okBody.normalized).toEqual({ title: "Перевірити API", description: "", status: "todo", priority: "high" });

		const invalid = await post("/api/tasks/validate", { title: " ", priority: "urgent" });
		expect(invalid.status).toBe(422);
		expect(Object.keys((await invalid.json()).fields)).toEqual(["title", "priority"]);

		expect((await post("/api/tasks/validate", "{ title: ")).status).toBe(400);
		expect((await post("/api/tasks/validate", [1, 2])).status).toBe(400);
	});

	it("11. DELETE /api/tasks → 405 із заголовком Allow", async () => {
		const response = await SELF.fetch(`${BASE}/api/tasks`, { method: "DELETE" });
		expect(response.status).toBe(405);
		expect(response.headers.get("Allow")).toBe("GET, OPTIONS");
	});

	it("12. OPTIONS із дозволеним Origin → 204 і CORS-заголовки; чужий Origin → 403", async () => {
		const allowed = await SELF.fetch(`${BASE}/api/tasks/validate`, {
			method: "OPTIONS",
			headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" },
		});
		expect(allowed.status).toBe(204);
		expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
		const foreign = await SELF.fetch(`${BASE}/api/tasks`, {
			method: "OPTIONS",
			headers: { Origin: "https://example.com" },
		});
		expect(foreign.status).toBe(403);
		expect(foreign.headers.get("Access-Control-Allow-Origin")).toBeNull();
	});

	it("Невідомий маршрут → 404", async () => {
		expect((await get("/api/unknown")).status).toBe(404);
	});
});

describe("TaskFlow API — додаткові завдання", () => {
	it("1. Фільтр priority і 422 для невідомого значення", async () => {
		const high = await (await get("/api/tasks?priority=high")).json();
		expect(high.data.map((task) => task.id)).toEqual([2]);
		const wrong = await get("/api/tasks?priority=urgent");
		expect(wrong.status).toBe(422);
		expect((await wrong.json()).fields.priority).toBeTruthy();
	});

	it("2. limit і offset", async () => {
		const page = await (await get("/api/tasks?limit=2&offset=1")).json();
		expect(page.data.map((task) => task.id)).toEqual([2, 3]);
		expect(page).toMatchObject({ total: 3, limit: 2, offset: 1 });
		for (const query of ["limit=0", "limit=-1", "limit=abc", "limit=101", "offset=-2", "offset=1.5"]) {
			expect((await get(`/api/tasks?${query}`)).status).toBe(422);
		}
	});

	it("3. GET /api/stats", async () => {
		expect(await (await get("/api/stats")).json()).toEqual({
			total: 3,
			byStatus: { todo: 1, progress: 1, done: 1 },
			byPriority: { low: 1, medium: 1, high: 1 },
		});
		expect((await SELF.fetch(`${BASE}/api/stats`, { method: "POST" })).status).toBe(405);
	});
});
