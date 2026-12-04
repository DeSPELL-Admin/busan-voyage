import { test } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "./app.js";

test("GET /api/health는 DB가 없어도 ok와 db 상태를 돌려준다", async () => {
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const app = await buildApp({ logger: false });
  try {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true, db: "down" });
  } finally {
    await app.close();
    if (saved !== undefined) process.env.DATABASE_URL = saved;
  }
});
