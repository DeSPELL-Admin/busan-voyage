import { test } from "node:test";
import assert from "node:assert/strict";
import { coverage, coverageBand } from "./coverage.js";

const base = { fuelTonsPerDay: 45, fuelSpreadUsdPerTon: 120, annualLeaseUsd: 986 * 365 };

test("공해에서 종일 가동하면 연료 절감액 ÷ 일 리스료", () => {
  const v = coverage({ ...base, scrubberHoursRatio: 1 });
  assert.ok(Math.abs(v - (45 * 120) / 986) < 1e-9);
  assert.equal(coverageBand(v), "safe");
});

test("ECA 안(가동 0시간)이면 0×, 위험 구간", () => {
  const v = coverage({ ...base, scrubberHoursRatio: 0 });
  assert.equal(v, 0);
  assert.equal(coverageBand(v), "danger");
});

test("구간 경계: 2.0은 안전, 1.0은 주의", () => {
  assert.equal(coverageBand(2.0), "safe");
  assert.equal(coverageBand(1.999), "caution");
  assert.equal(coverageBand(1.0), "caution");
  assert.equal(coverageBand(0.999), "danger");
});
