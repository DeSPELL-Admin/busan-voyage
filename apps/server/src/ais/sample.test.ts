import { test } from "node:test";
import assert from "node:assert/strict";
import type { LonLat } from "@busan-voyage/shared";
import { haversineKm, resampleRoute } from "./sample.js";

test("항로를 시간 간격으로 찍는다: 출발·도착 점, 간격 거리", () => {
  const route: LonLat[] = [[129.05, 35.06], [128.85, 34.6], [127.6, 33.85]];
  const fixes = resampleRoute(route, { mmsi: "990000009", kn: 10, start: new Date("2026-12-01T00:00:00Z"), stepMin: 6 });
  assert.equal(fixes[0]!.t, "2026-12-01T00:00:00.000Z");
  assert.deepEqual([fixes[0]!.lon, fixes[0]!.lat], route[0]);
  const last = fixes[fixes.length - 1]!;
  assert.deepEqual([last.lon, last.lat], route[2]);
  assert.equal(last.sog, 0);
  // 10노트 × 6분 = 1해리 = 1.852km (꼭짓점을 넘지 않는 구간)
  const d = haversineKm([fixes[0]!.lon, fixes[0]!.lat], [fixes[1]!.lon, fixes[1]!.lat]);
  assert.ok(Math.abs(d - 1.852) < 0.01, `간격 ${d}km`);
  // 걸린 시간 = 총 거리 / 속력
  const totalKm = haversineKm(route[0]!, route[1]!) + haversineKm(route[1]!, route[2]!);
  const hours = (Date.parse(last.t) - Date.parse(fixes[0]!.t)) / 3_600_000;
  assert.ok(Math.abs(hours - totalKm / 18.52) < 1e-6);
});
