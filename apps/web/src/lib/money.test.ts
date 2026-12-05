import { test } from "node:test";
import assert from "node:assert/strict";
import { applyBps, formatAmount, krwToUsdcUnits, parseAmount, percentOf, usdcUnitsToKrw } from "./money.ts";

test("금액 입력: 쉼표·소수 6자리까지 최소 단위로", () => {
  assert.equal(parseAmount("100"), 100_000_000n);
  assert.equal(parseAmount("1,000.5"), 1_000_500_000n);
  assert.equal(parseAmount("0.000001"), 1n);
  assert.equal(parseAmount(".5"), 500_000n);
  assert.equal(parseAmount("12."), 12_000_000n);
  assert.equal(parseAmount("0"), 0n);
});

test("금액 입력: 음수·지수·자릿수 초과·빈 값은 거절", () => {
  for (const bad of ["", " ", "-1", "1e3", "0.0000001", "abc", "1.2.3", "１００"]) {
    assert.equal(parseAmount(bad), null, bad);
  }
});

test("금액 글자: 천 단위 쉼표, 소수는 내림하고 뒤 0은 지움", () => {
  assert.equal(formatAmount(1_234_567_890n), "1,234.56");
  assert.equal(formatAmount(1_000_000n), "1");
  assert.equal(formatAmount(1_500_000n), "1.5");
  assert.equal(formatAmount(0n), "0");
  assert.equal(formatAmount(999n), "0");
  assert.equal(formatAmount(1_234_567n, 6, 0), "1");
});

test("원화 환산(데모 환율 1,400원)", () => {
  assert.equal(krwToUsdcUnits(100_000_000), 71_428_571_428n);
  assert.equal(usdcUnitsToKrw(1_000_000n), 1_400);
});

test("퍼센트와 bps는 내림, 넘치면 100", () => {
  assert.equal(percentOf(1n, 3n), 33);
  assert.equal(percentOf(5n, 3n), 100);
  assert.equal(percentOf(1n, 0n), 0);
  assert.equal(applyBps(1_000_001n, 3000), 300_000n);
});
