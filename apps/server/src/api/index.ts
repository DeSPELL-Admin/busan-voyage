import type { FastifyInstance } from "fastify";
import type { HealthResponse } from "@busan-voyage/shared";
import { pingDb } from "../db.js";

/** 모든 REST 경로는 /api 아래. caddy가 /api/*를 서버로 넘긴다. */
export async function registerApi(app: FastifyInstance): Promise<void> {
  app.get("/api/health", async (): Promise<HealthResponse> => {
    const dbUp = await pingDb();
    return { ok: true, db: dbUp ? "up" : "down" };
  });
}
