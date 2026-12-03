export * from "./coverage.js";

/** 서버 /api/health 응답 */
export interface HealthResponse {
  ok: boolean;
  db: "up" | "down";
}
