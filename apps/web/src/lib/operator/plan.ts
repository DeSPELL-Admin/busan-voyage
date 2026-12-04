// 운영자 리스료 입금 계획(DES-888). 운영자 화면과 scripts/operator-deposit.mjs가 같은 계산을 쓴다.
// 스크립트는 이 파일을 Node 타입 지우기로 바로 읽는다: 상대 import·경로 별칭(@/)·enum 같은 TS 전용 문법을 쓰지 않는다.
import { dueTs, type LeaseAssetState, previewRoundStatus, splitPayment } from "@busan-voyage/client";

export type DepositKind = "normal" | "late" | "missed";
export const DEPOSIT_KINDS: readonly DepositKind[] = ["normal", "late", "missed"];

const DAY = 86_400;

export type PlanLease = Pick<
  LeaseAssetState,
  "nextRound" | "totalRounds" | "tokensSold" | "firstDueTs" | "periodSecs" | "lateGracePeriodSecs" | "lateReserveBps"
>;

export interface DepositPlan {
  /** 체인 회차 번호(0부터) */
  round: number;
  /** 마감(유닉스 초) */
  due: number;
  /** 선사 입금 시각(유닉스 초). 미입금이면 0 */
  paidAt: number;
  amount: bigint;
  status: DepositKind;
  toDividend: bigint;
  toReserve: bigint;
  /** 계획은 세웠지만 지금 보내면 프로그램이 거절하는 까닭(청약 0). 없으면 null */
  blocker: string | null;
}

export interface PlanText {
  /** 회차 이름. 스크립트는 「회차 #0」, 화면은 「1회차」 */
  round(round: number): string;
  /** 시각 글자 */
  time(ts: number): string;
}

export const SCRIPT_TEXT: PlanText = {
  round: (r) => `회차 #${r}`,
  time: (ts) => new Date(ts * 1000).toISOString().replace(".000Z", "Z"),
};

/**
 * 다음 회차(lease.nextRound)에 적을 값을 정한다. 프로그램이 거절할 조건(회차 끝, 이른 지연·미입금)은 던진다.
 * 청약 0(NoTokensSold)은 계획은 세우되 blocker로 돌려준다(보내기 전 미리보기는 청약 전에도 보여 준다).
 * now는 블록 시계(유닉스 초)다. 로컬 시계는 체인보다 빠를 수 있어 쓰지 않는다.
 *   normal: 선사가 마감 하루 전에 냈다고 적는다(이미 지난 마감이 아니면 지금 시각). 100% 배당
 *   late:   마감 + 유예 + 2일에 냈다고 적는다(아직 그 전이면 지금 시각). 지연 비율만큼 Reserve
 *   missed: 금액 0. 블록 시계가 마감 + 유예를 넘긴 회차에만 적힌다
 */
export function planDeposit(lease: PlanLease, kind: DepositKind, amount: bigint, now: number, text: PlanText = SCRIPT_TEXT): DepositPlan {
  const round = lease.nextRound;
  if (round >= lease.totalRounds) throw new Error(`리스 기간이 끝났어요(${lease.totalRounds}회차 모두 기록됨).`);
  if (kind === "missed" && amount !== 0n) throw new Error("미입금은 금액이 0이에요.");
  if (kind !== "missed" && amount <= 0n) throw new Error("입금 금액은 0보다 커야 해요. 미입금은 따로 적어요.");
  const due = dueTs(lease, round);
  const lateAfter = due + lease.lateGracePeriodSecs;
  let paidAt: number;
  if (kind === "normal") {
    paidAt = Math.min(due - DAY, now);
  } else if (kind === "late") {
    // 유예가 끝나고 이틀 뒤(유예 7일이면 마감 9일 뒤, e2e depositNext와 같다). 아직 그 전이면 지금 시각
    paidAt = Math.min(lateAfter + 2 * DAY, now);
    if (paidAt <= lateAfter) {
      throw new Error(`${text.round(round)}: 아직 지연으로 적을 수 없어요. 마감 ${text.time(due)} + 유예(${text.time(lateAfter)})가 지나야 해요.`);
    }
  } else {
    if (now <= lateAfter) {
      throw new Error(`${text.round(round)}: 아직 미입금으로 적을 수 없어요. 마감 + 유예(${text.time(lateAfter)})가 지나야 해요.`);
    }
    paidAt = 0;
  }
  const status: DepositKind = kind === "missed" ? "missed" : previewRoundStatus(lease, round, paidAt);
  if (status !== kind) throw new Error(`계산한 판정(${status})이 요청(${kind})과 달라요. 리스 규칙을 확인하세요.`);
  const split = splitPayment(lease, amount, status);
  const blocker = lease.tokensSold === 0n ? "아직 청약된 SBL이 없어요. 투자자가 먼저 청약해야 입금을 적을 수 있어요." : null;
  return { round, due, paidAt, amount, status, ...split, blocker };
}

export type PlanResult = { ok: true; plan: DepositPlan } | { ok: false; reason: string };

/** 세 종류를 한 번에 계획한다(화면 미리보기). 던지지 않고 까닭을 돌려준다. */
export function planAll(lease: PlanLease, amount: bigint, now: number, text: PlanText): Record<DepositKind, PlanResult> {
  const one = (kind: DepositKind): PlanResult => {
    try {
      return { ok: true, plan: planDeposit(lease, kind, kind === "missed" ? 0n : amount, now, text) };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
  };
  return { normal: one("normal"), late: one("late"), missed: one("missed") };
}
