export * from "./coverage.js";
export * from "./api.js";

/** 서버 /api/health 응답 */
export interface HealthResponse {
  ok: boolean;
  db: "up" | "down";
}
