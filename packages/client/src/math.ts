// 화면용 계산. programs/lease_monitor/src/math.rs와 같은 식이다.
import type { InvestorRecordState, LeaseAssetState, RoundStatus } from "./accounts.js";
import { ACC_PRECISION, BPS_DENOMINATOR } from "./constants.js";

type LeaseRules = Pick<
  LeaseAssetState,
  | "firstDueTs"
  | "periodSecs"
  | "lateGracePeriodSecs"
  | "lateReserveBps"
  | "releaseAfterNormalRounds"
  | "consecutiveNormal"
  | "reserveBalance"
  | "tokensSold"
  | "accDividendPerToken"
  | "unitPrice"
  | "nextRound"
  | "totalRounds"
>;

/** 회차 마감일(유닉스 초). */
export function dueTs(lease: Pick<LeaseRules, "firstDueTs" | "periodSecs">, round: number): number {
  return lease.firstDueTs + round * lease.periodSecs;
}

/** 선사 입금 시각으로 정상/지연을 미리 본다(프로그램 판정과 같은 식). */
export function previewRoundStatus(
  lease: Pick<LeaseRules, "firstDueTs" | "periodSecs" | "lateGracePeriodSecs">,
  round: number,
  paidAt: number,
): Exclude<RoundStatus, "missed"> {
  return paidAt > dueTs(lease, round) + lease.lateGracePeriodSecs ? "late" : "normal";
}

/** 입금액을 (즉시 배당, 유보)로 나눈 값. */
export function splitPayment(
  lease: Pick<LeaseRules, "lateReserveBps">,
  amount: bigint,
  status: RoundStatus,
): { toDividend: bigint; toReserve: bigint } {
  const toReserve = status === "late" ? (amount * BigInt(lease.lateReserveBps)) / BPS_DENOMINATOR : 0n;
  return { toDividend: amount - toReserve, toReserve };
}

/** 청약 금액(USDC 기본 단위). */
export function subscriptionCost(lease: Pick<LeaseRules, "unitPrice">, tokenAmount: bigint): bigint {
  return tokenAmount * lease.unitPrice;
}

/** 지금 claim하면 받을 USDC. */
export function claimableAmount(
  lease: Pick<LeaseRules, "accDividendPerToken">,
  record: Pick<InvestorRecordState, "tokens" | "totalClaimed">,
): bigint {
  const entitled = (record.tokens * lease.accDividendPerToken) / ACC_PRECISION;
  return entitled > record.totalClaimed ? entitled - record.totalClaimed : 0n;
}

/** 유보 금고 가운데 내 몫(보유 비율대로, 내림). 해제되면 claim으로 받는다. */
export function reserveShare(
  lease: Pick<LeaseRules, "reserveBalance" | "tokensSold">,
  record: Pick<InvestorRecordState, "tokens">,
): bigint {
  if (lease.tokensSold === 0n) return 0n;
  return (lease.reserveBalance * record.tokens) / lease.tokensSold;
}

/** 리스 만기인지(마지막 회차까지 기록됨). 만기 뒤에는 연속 조건 없이 Reserve를 풀 수 있다. */
export function leaseTermEnded(lease: Pick<LeaseRules, "nextRound" | "totalRounds">): boolean {
  return lease.nextRound >= lease.totalRounds;
}

/** 해제까지 남은 정상 입금 횟수(0이면 조건 충족. 만기면 늘 0). */
export function normalRoundsUntilRelease(
  lease: Pick<LeaseRules, "releaseAfterNormalRounds" | "consecutiveNormal" | "nextRound" | "totalRounds">,
): number {
  if (leaseTermEnded(lease)) return 0;
  return Math.max(0, lease.releaseAfterNormalRounds - lease.consecutiveNormal);
}

/** 지금 release_reserve가 성공하는지. */
export function canReleaseReserve(
  lease: Pick<
    LeaseRules,
    "releaseAfterNormalRounds" | "consecutiveNormal" | "reserveBalance" | "nextRound" | "totalRounds"
  >,
): boolean {
  return normalRoundsUntilRelease(lease) === 0 && lease.reserveBalance > 0n;
}
