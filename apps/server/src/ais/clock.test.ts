import { test } from "node:test";
import assert from "node:assert/strict";
import { ReplayClock } from "./clock.js";

const H = 3_600_000;
function clock(loop = false) {
  let wall = 1_000;
  const c = new ReplayClock({ startMs: 0, endMs: 10 * H, speed: 60, loop, wallNow: () => wall });
  return { c, tick: (ms: number) => (wall += ms) };
}

test("벽시계 1분 × 60배속 = 리플레이 1시간", () => {
  const { c, tick } = clock();
  assert.equal(c.nowMs(), 0);
  tick(60_000);
  assert.equal(c.nowMs(), H);
});

test("배속을 바꾸면 그 자리에서 이어 간다", () => {
  const { c, tick } = clock();
  tick(60_000);
  c.setSpeed(120);
  assert.equal(c.nowMs(), H);
  tick(60_000);
  assert.equal(c.nowMs(), 3 * H);
});

test("처음부터 다시", () => {
  const { c, tick } = clock();
  tick(5 * 60_000);
  c.restart();
  assert.equal(c.nowMs(), 0);
  tick(60_000);
  assert.equal(c.nowMs(), H);
});

test("loop가 아니면 끝에서 멈추고, loop면 처음으로 돈다", () => {
  const a = clock(false);
  a.tick(11 * 60_000);
  assert.equal(a.c.nowMs(), 10 * H);
  assert.equal(a.c.ended, true);
  const b = clock(true);
  b.tick(11 * 60_000);
  assert.equal(b.c.nowMs(), H);
  assert.equal(b.c.ended, false);
});

test("배속은 0보다 커야 한다", () => {
  const { c } = clock();
  assert.throws(() => c.setSpeed(0));
  assert.throws(() => c.setSpeed(Number.NaN));
});
