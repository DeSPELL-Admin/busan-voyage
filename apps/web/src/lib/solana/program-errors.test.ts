import { test } from "node:test";
import assert from "node:assert/strict";
import { describeLogs, describeProgramFailure, programErrorName, PROGRAM_ERRORS } from "./program-errors.ts";

test("확정 뒤 실패: Custom 코드를 lease_monitor 오류 이름(PascalCase)으로 풀어 한국어로", () => {
  // 6010 = NothingToClaim, 6003 = SubscriptionClosed (programs/lease_monitor/src/error.rs 순서)
  assert.equal(programErrorName({ InstructionError: [0, { Custom: 6010 }] }), "NothingToClaim");
  assert.equal(describeProgramFailure({ InstructionError: [0, { Custom: 6010 }] }), PROGRAM_ERRORS.NothingToClaim);
  assert.equal(describeProgramFailure({ InstructionError: [0, { Custom: 6003 }] }), PROGRAM_ERRORS.SubscriptionClosed);
});

test("확정 뒤 실패: 모르는 코드·다른 꼴은 이름 없이 한 줄", () => {
  assert.equal(programErrorName({ InstructionError: [0, { Custom: 1 }] }), null);
  assert.equal(programErrorName("AccountInUse"), null);
  assert.equal(programErrorName(null), null);
  assert.equal(describeProgramFailure({ InstructionError: [0, "InvalidAccountData"] }), "체인에서 거래가 실패했어요.");
  // 이름은 있지만 문구가 없는 오류는 이름을 붙인다
  assert.equal(describeProgramFailure({ InstructionError: [0, { Custom: 6000 }] }), "체인에서 거래가 실패했어요(VesselNameTooLong).");
});

test("미리보기 거절: 로그의 Error Code와 잔액 부족을 읽는다", () => {
  assert.equal(
    describeLogs(["Program log: AnchorError occurred. Error Code: ReleaseConditionNotMet. Error Number: 6011."]),
    PROGRAM_ERRORS.ReleaseConditionNotMet,
  );
  assert.equal(describeLogs(["Program log: Error: insufficient funds"]), "USDC 잔액이 모자라요.");
  assert.equal(describeLogs(["Program log: nothing here"]), null);
});
