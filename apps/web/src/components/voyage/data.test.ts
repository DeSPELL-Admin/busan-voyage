import { test } from "node:test";
import assert from "node:assert/strict";
import { BAND_HEX, ECA_GRAY, covBadge } from "./data.ts";

const BANDS = ["safe", "caution", "danger"] as const;

test("ECA 안이면 띠와 상관없이 회색 「ECA 안 · 쉬는 중」(목록 카드는 「ECA 안」, 패널 큰 글자는 「쉬는 중」)", () => {
  for (const band of BANDS) {
    assert.deepEqual(covBadge({ inEca: true, coverage: 0, band }), { label: "ECA 안 · 쉬는 중", card: "ECA 안", panel: "쉬는 중", color: ECA_GRAY });
  }
});

test("공해에서는 지금처럼 숫자와 띠 색", () => {
  assert.deepEqual(covBadge({ inEca: false, coverage: 5.47, band: "safe" }), { label: "5.5×", card: "5.5×", panel: "5.5×", color: BAND_HEX.safe });
  assert.deepEqual(covBadge({ inEca: false, coverage: 1.6, band: "caution" }), { label: "1.6×", card: "1.6×", panel: "1.6×", color: BAND_HEX.caution });
  assert.deepEqual(covBadge({ inEca: false, coverage: 0.4, band: "danger" }), { label: "0.4×", card: "0.4×", panel: "0.4×", color: BAND_HEX.danger });
});

test("회색은 띠 색 어느 것과도 다르다", () => {
  for (const band of BANDS) assert.notEqual(ECA_GRAY, BAND_HEX[band]);
});
