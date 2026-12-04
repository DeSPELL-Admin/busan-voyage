import { test } from "node:test";
import assert from "node:assert/strict";
import { depositAlerts, gaugeAlerts, lastSettledRound, type ShipGaugeInput } from "./alerts.ts";

const ship = (o: Partial<ShipGaugeInput>): ShipGaugeInput => ({
  id: "B", inEca: false, zoneId: null, zoneName: null, coverage: 3, band: "safe", ...o,
});
const watch = new Set(["B"]);

test("ECA에 들어가면 한 번만 울리고, 나왔다 다시 들어가면 또 울린다", () => {
  const seen = new Set<string>();
  assert.deepEqual(gaugeAlerts([ship({})], watch, seen), []);
  const a = gaugeAlerts([ship({ inEca: true, zoneId: "yangtze", zoneName: "장강 하구", coverage: 0, band: "danger" })], watch, seen);
  assert.equal(a.length, 1);
  assert.equal(a[0]!.kind, "eca");
  // 계속 안에 있으면 다시 안 울림(ECA 안의 0×는 위험 알림으로 따로 울리지 않음)
  assert.deepEqual(gaugeAlerts([ship({ inEca: true, zoneName: "장강 하구", coverage: 0, band: "danger" })], watch, seen), []);
  gaugeAlerts([ship({})], watch, seen);
  assert.equal(gaugeAlerts([ship({ inEca: true, coverage: 0, band: "danger" })], watch, seen).length, 1);
});

test("ECA 밖에서 위험 구간으로 떨어지면 게이지 알림, 벗어나면 다시 울릴 수 있다", () => {
  const seen = new Set<string>();
  const a = gaugeAlerts([ship({ coverage: 0.8, band: "danger" })], watch, seen);
  assert.equal(a[0]?.kind, "gauge");
  assert.deepEqual(gaugeAlerts([ship({ coverage: 0.7, band: "danger" })], watch, seen), []);
  gaugeAlerts([ship({ coverage: 1.5, band: "caution" })], watch, seen);
  assert.equal(gaugeAlerts([ship({ coverage: 0.9, band: "danger" })], watch, seen).length, 1);
});

test("보지 않는 배는 알리지 않는다", () => {
  assert.deepEqual(gaugeAlerts([ship({ id: "A", inEca: true, band: "danger" })], watch, new Set()), []);
});

test("지연 회차는 늦은 날수와 내 몫을 담아 한 번, 미입금도 한 번", () => {
  const seen = new Set<string>();
  const due = new Date(Date.UTC(2026, 10, 30));
  const paid = new Date(Date.UTC(2026, 11, 9, 12));
  const rounds = [
    { index: 1, status: "normal" as const, dueAt: due, paidAt: due, myPayout: 10n, myReserved: 0n },
    { index: 2, status: "late" as const, dueAt: due, paidAt: paid, myPayout: 7n, myReserved: 3n },
    { index: 3, status: "missed" as const, dueAt: due, paidAt: null, myPayout: 0n, myReserved: 0n },
    { index: 4, status: "open" as const, dueAt: due, paidAt: null, myPayout: 0n, myReserved: 0n },
  ];
  const a = depositAlerts("Asset1", rounds, seen);
  assert.deepEqual(a.map((x) => x.kind), ["late", "missed"]);
  assert.equal(a[0]!.kind === "late" && a[0]!.daysLate, 9);
  assert.deepEqual(depositAlerts("Asset1", rounds, seen), []);
  assert.equal(lastSettledRound(rounds)?.index, 3);
});
