import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceUntil, sampleVoyage } from "./testing.js";

const H = 3_600_000;
const A_OPEN_SEA = (45 * 120) / 986; // 5.477×
const B_OPEN_SEA = (22 * 120) / 986; // 2.677×

test("출발: 두 척 모두 부산항 ECA 안, 경제성 0×(위험)", () => {
  const { voyage } = sampleVoyage();
  const ships = voyage.ships();
  assert.deepEqual(ships.map((s) => s.id), ["A", "B"]);
  for (const s of ships) {
    assert.equal(s.inEca, true);
    assert.equal(s.zoneId, "kr");
    assert.equal(s.coverage, 0);
    assert.equal(s.band, "danger");
    assert.equal(s.arrived, false);
  }
});

test("부산항 ECA를 벗어나면 공해 경제성(설정값으로 coverage 계산)", () => {
  const v = sampleVoyage();
  advanceUntil(v, () => !v.voyage.ship("B")!.inEca);
  const b = v.voyage.ship("B")!;
  assert.equal(b.zoneId, null);
  assert.ok(Math.abs(b.coverage - B_OPEN_SEA) < 1e-3);
  assert.equal(b.band, "safe");
  const a = v.voyage.ship("A")!;
  if (!a.inEca) assert.ok(Math.abs(a.coverage - A_OPEN_SEA) < 1e-3);
});

test("영도 파이오니어가 장강 하구 ECA에 들어가면 inEca: true, 0×", () => {
  const v = sampleVoyage();
  advanceUntil(v, () => !v.voyage.ship("B")!.inEca);
  advanceUntil(v, () => v.voyage.ship("B")!.inEca);
  const b = v.voyage.ship("B")!;
  assert.equal(b.zoneId, "cn");
  assert.equal(b.zoneName, "중국 장강 하구 ECA");
  assert.equal(b.coverage, 0);
  assert.equal(b.band, "danger");
  // 부산 출발 뒤 몇 시간이 지나서다
  assert.ok(Date.parse(b.at) - Date.parse("2026-12-01T00:00:00Z") > 10 * H);
});

test("두 보고 사이는 보간하고, 끝나면 도착지에 멈춘다", () => {
  const v = sampleVoyage();
  v.advance(150_000); // 2분 30초: 0분과 5분 보고의 가운데
  const a = v.voyage.ship("A")!;
  assert.ok(a.lat < 35.06 && a.lat > 35.03621);
  v.advance(40 * H);
  const b = v.voyage.ship("B")!;
  assert.equal(b.arrived, true);
  assert.deepEqual([b.lon, b.lat], [121.95, 30.62]);
});

test("배속 바꾸기와 처음부터 다시", () => {
  const v = sampleVoyage({ speed: 60 });
  v.advance(60_000);
  assert.equal(v.voyage.status().now, "2026-12-01T01:00:00.000Z");
  v.voyage.control({ speed: 600 });
  v.advance(60_000);
  assert.equal(v.voyage.status().now, "2026-12-01T11:00:00.000Z");
  const s = v.voyage.control({ restart: true });
  assert.equal(s.now, "2026-12-01T00:00:00.000Z");
  assert.equal(s.speed, 600);
  assert.equal(s.progress, 0);
  assert.throws(() => v.voyage.control({ speed: 0 }), /speed/);
  assert.throws(() => v.voyage.control({ speed: 1e9 }), /speed/);
});

test("항적: 지나온 점은 지금까지, all은 전체", () => {
  const v = sampleVoyage();
  v.advance(12 * 60_000);
  const past = v.voyage.track("B", "past")!;
  // 0·5·10분 보고 + 12분 보간 위치
  assert.equal(past.points.length, 4);
  assert.equal(past.points[0]!.inEca, true);
  const all = v.voyage.track("B", "all")!;
  assert.equal(all.points.length, 361);
  assert.equal(v.voyage.track("Z", "all"), null);
});
