// lease_monitor 오류(programs/lease_monitor/src/error.rs)를 사람 말 한 줄로. 순수 함수만 둔다(node --test로 바로 돈다).
// 오류 이름은 로그의 "Error Code: <이름>"과 같은 PascalCase다. SDK의 IDL은 camelCase로 바뀌어 있어
// 코드 번호 → 이름은 바꾸기 전 RAW_IDL.errors로 찾는다.
import { RAW_IDL } from "@busan-voyage/client";

export const PROGRAM_ERRORS: Readonly<Record<string, string>> = {
  SubscriptionClosed: "청약이 마감됐어요. 첫 리스료 회차가 기록된 뒤에는 살 수 없어요.",
  ExceedsMaxSupply: "남은 모집 수량보다 많아요.",
  ZeroAmount: "1개 이상 사야 해요.",
  NothingToClaim: "지금 받을 배당이 없어요.",
  ReleaseConditionNotMet: "아직 해제 조건(연속 정상 입금)을 채우지 못했어요.",
  NothingToRelease: "보관 중인 금액이 없어요.",
  AccountNotInitialized: "필요한 계좌가 없어요. 투자자 등록과 USDC 계좌를 확인해 주세요.",
};

/** 미리보기(preflight)에서 거절된 거래의 로그를 읽는다 */
export function describeLogs(logs: readonly string[]): string | null {
  for (const l of logs) {
    const code = /Error Code: (\w+)/.exec(l)?.[1];
    if (code && PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code];
  }
  if (logs.some((l) => /insufficient funds/i.test(l))) return "USDC 잔액이 모자라요.";
  const line = logs.find((l) => /Error Message:|custom program error/i.test(l));
  return line ? `체인이 거래를 거절했어요: ${line.replace(/^Program log: /, "")}` : null;
}

/** 확정 결과의 {InstructionError:[i,{Custom:n}]}에서 lease_monitor 오류 이름(PascalCase)을 찾는다 */
export function programErrorName(detail: unknown): string | null {
  const ie = (detail as { InstructionError?: unknown } | null)?.InstructionError;
  if (!Array.isArray(ie)) return null;
  const custom = (ie[1] as { Custom?: unknown } | null)?.Custom;
  if (typeof custom !== "number") return null;
  return RAW_IDL.errors.find((e) => e.code === custom)?.name ?? null;
}

/** 보낸 뒤 체인에서 실패한 거래(확정 결과의 err) */
export function describeProgramFailure(detail: unknown): string {
  const name = programErrorName(detail);
  return (name ? PROGRAM_ERRORS[name] : undefined) ?? `체인에서 거래가 실패했어요${name ? `(${name})` : ""}.`;
}
