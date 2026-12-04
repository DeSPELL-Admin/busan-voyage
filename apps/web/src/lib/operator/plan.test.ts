import assert from "node:assert/strict";
import { test } from "node:test";
import { planAll, planDeposit, type PlanText } from "./plan.ts";

const DAY = 86_400;
const NOW = 1_800_000_000;
const TEXT: PlanText = { round: (r) => `${r + 1}회차`, time: (ts) => `t${ts}` };

function lease(over: Partial<Parameters<typeof planDeposit>[0]> = {}) {
  return {
    nextRound: 0,
    totalRounds: 24,
    tokensSold: 30_000n,
    firstDueTs: NOW - 150 * DAY,
    periodSecs: 30 * DAY,
    lateGracePeriodSecs: 7 * DAY,
    lateReserveBps: 3_000,
    ...over,
  };
}

test("화면 미리보기: 세 종류를 한 번에, 스크립트와 같은 나누기", () => {
  const all = planAll(lease({ nextRound: 1 }), 30_000_000_000n, NOW, TEXT);
  assert.ok(all.normal.ok && all.late.ok && all.missed.ok);
  if (!all.normal.ok || !all.late.ok || !all.missed.ok) return;
  assert.deepEqual([all.normal.plan.toDividend, all.normal.plan.toReserve], [30_000_000_000n, 0n]);
  assert.deepEqual([all.late.plan.toDividend, all.late.plan.toReserve], [21_000_000_000n, 9_000_000_000n]);
  // 미입금은 입력 금액과 상관없이 0
  assert.deepEqual([all.missed.plan.amount, all.missed.plan.toDividend, all.missed.plan.toReserve], [0n, 0n, 0n]);
  assert.equal(all.late.plan.paidAt, all.late.plan.due + 9 * DAY);
  assert.equal(all.normal.plan.paidAt, all.normal.plan.due - DAY);
});

test("화면 미리보기: 아직 이른 지연·미입금은 까닭을 화면 글자(1부터 회차)로", () => {
  const all = planAll(lease({ firstDueTs: NOW - 3 * DAY }), 1n, NOW, TEXT);
  assert.equal(all.normal.ok, true);
  assert.equal(all.late.ok, false);
  assert.equal(all.missed.ok, false);
  if (!all.late.ok) assert.match(all.late.reason, /^1회차: 아직 지연으로/);
  if (!all.missed.ok) assert.match(all.missed.reason, /미입금으로 적을 수 없어요/);
});

test("금액 규칙: 정상·지연은 0보다 커야, 미입금은 0만", () => {
  assert.throws(() => planDeposit(lease(), "normal", 0n, NOW), /0보다 커야/);
  assert.throws(() => planDeposit(lease(), "missed", 1n, NOW), /금액이 0/);
  const all = planAll(lease(), 0n, NOW, TEXT);
  assert.equal(all.normal.ok, false);
  assert.equal(all.missed.ok, true);
});

test("기간 끝·청약 0", () => {
  const ended = planAll(lease({ nextRound: 24 }), 1n, NOW, TEXT);
  assert.ok(!ended.normal.ok && /기간이 끝났어요/.test(ended.normal.reason));
  const unsold = planDeposit(lease({ tokensSold: 0n }), "normal", 1n, NOW, TEXT);
  assert.match(unsold.blocker ?? "", /청약된 SBL이 없어요/);
});
