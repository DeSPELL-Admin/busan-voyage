import { BorshCoder, type BN } from "@anchor-lang/core";
import type { AccountInfo, Commitment, Connection, PublicKey } from "@solana/web3.js";
import { Buffer } from "buffer";

import { LEASE_MONITOR_PROGRAM_ID } from "./constants.js";
import { IDL } from "./idl/index.js";
import { findInvestorRecordPda, findPaymentRoundPda } from "./pda.js";

/** IDL로 만든 Borsh 코더. instruction 인코딩과 계정 디코딩에 같이 쓴다. */
export const coder = new BorshCoder(IDL);

export type RoundStatus = "normal" | "late" | "missed";

/** 리스 자산. 금액은 USDC 기본 단위(bigint), 시각은 유닉스 초(number). */
export interface LeaseAssetState {
  address: PublicKey;
  authority: PublicKey;
  leaseId: bigint;
  vesselName: string;
  vesselImo: number;
  usdcMint: PublicKey;
  sblMint: PublicKey;
  vault: PublicKey;
  reserve: PublicKey;
  proceedsAccount: PublicKey;
  /** SBL 1개 가격(USDC 기본 단위). */
  unitPrice: bigint;
  /** 모집 한도(SBL 개수). */
  maxSupply: bigint;
  tokensSold: bigint;
  firstDueTs: number;
  periodSecs: number;
  totalRounds: number;
  /** 지연 판정 유예(초). 7일. */
  lateGracePeriodSecs: number;
  /** 지연 회차 유보 비율(bp). 3000 = 30%. */
  lateReserveBps: number;
  /** 해제에 필요한 연속 정상 입금 횟수. */
  releaseAfterNormalRounds: number;
  /** 다음에 기록할 회차 번호(= 기록된 회차 수). */
  nextRound: number;
  consecutiveNormal: number;
  accDividendPerToken: bigint;
  /** 유보 금고에 쌓여 아직 풀리지 않은 금액. */
  reserveBalance: bigint;
  totalSubscribedUsdc: bigint;
  totalDeposited: bigint;
  totalToDividend: bigint;
  totalToReserve: bigint;
  totalReserveReleased: bigint;
  totalClaimed: bigint;
  /** 청약이 열려 있는지(첫 회차 기록 전). */
  subscriptionOpen: boolean;
}

/** 투자자 기록. 이 계정이 있으면 화이트리스트에 오른 것이다. */
export interface InvestorRecordState {
  address: PublicKey;
  leaseAsset: PublicKey;
  investor: PublicKey;
  registeredAt: number;
  /** 보유 SBL 개수. */
  tokens: bigint;
  /** 누적 청약 금액(USDC 기본 단위). 연 한도 바에 쓴다. */
  totalSubscribedUsdc: bigint;
  totalClaimed: bigint;
  /** 마지막 claim 때까지 기록된 회차 수. 이 번호 앞 회차는 받아 갔다. */
  claimedThroughRound: number;
}

/** 리스료 회차 하나. address로 getSignaturesForAddress를 부르면 그 회차의 tx를 찾는다. */
export interface PaymentRoundState {
  address: PublicKey;
  leaseAsset: PublicKey;
  round: number;
  status: RoundStatus;
  dueTs: number;
  /** 선사 입금 시각(운영자 기록). 미입금이면 null. */
  paidAt: number | null;
  /** 온체인 기록 시각. */
  recordedAt: number;
  amount: bigint;
  toDividend: bigint;
  toReserve: bigint;
  /** 이 회차 뒤의 연속 정상 입금 횟수. */
  consecutiveNormal: number;
}

const big = (value: BN): bigint => BigInt(value.toString());
const num = (value: BN | number): number => (typeof value === "number" ? value : value.toNumber());

function toBuffer(data: Uint8Array): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

function statusOf(raw: Record<string, unknown>): RoundStatus {
  if ("normal" in raw) return "normal";
  if ("late" in raw) return "late";
  if ("missed" in raw) return "missed";
  throw new Error(`알 수 없는 회차 상태: ${JSON.stringify(raw)}`);
}

export function decodeLeaseAsset(address: PublicKey, data: Uint8Array): LeaseAssetState {
  const a = coder.accounts.decode("leaseAsset", toBuffer(data));
  return {
    address,
    authority: a.authority,
    leaseId: big(a.leaseId),
    vesselName: a.vesselName,
    vesselImo: a.vesselImo,
    usdcMint: a.usdcMint,
    sblMint: a.sblMint,
    vault: a.vault,
    reserve: a.reserve,
    proceedsAccount: a.proceedsAccount,
    unitPrice: big(a.unitPrice),
    maxSupply: big(a.maxSupply),
    tokensSold: big(a.tokensSold),
    firstDueTs: num(a.firstDueTs),
    periodSecs: num(a.periodSecs),
    totalRounds: a.totalRounds,
    lateGracePeriodSecs: num(a.lateGracePeriodSecs),
    lateReserveBps: a.lateReserveBps,
    releaseAfterNormalRounds: a.releaseAfterNormalRounds,
    nextRound: a.nextRound,
    consecutiveNormal: a.consecutiveNormal,
    accDividendPerToken: big(a.accDividendPerToken),
    reserveBalance: big(a.reserveBalance),
    totalSubscribedUsdc: big(a.totalSubscribedUsdc),
    totalDeposited: big(a.totalDeposited),
    totalToDividend: big(a.totalToDividend),
    totalToReserve: big(a.totalToReserve),
    totalReserveReleased: big(a.totalReserveReleased),
    totalClaimed: big(a.totalClaimed),
    subscriptionOpen: a.nextRound === 0,
  };
}

export function decodeInvestorRecord(address: PublicKey, data: Uint8Array): InvestorRecordState {
  const r = coder.accounts.decode("investorRecord", toBuffer(data));
  return {
    address,
    leaseAsset: r.leaseAsset,
    investor: r.investor,
    registeredAt: num(r.registeredAt),
    tokens: big(r.tokens),
    totalSubscribedUsdc: big(r.totalSubscribedUsdc),
    totalClaimed: big(r.totalClaimed),
    claimedThroughRound: r.claimedThroughRound,
  };
}

export function decodePaymentRound(address: PublicKey, data: Uint8Array): PaymentRoundState {
  const p = coder.accounts.decode("paymentRound", toBuffer(data));
  const status = statusOf(p.status);
  return {
    address,
    leaseAsset: p.leaseAsset,
    round: p.round,
    status,
    dueTs: num(p.dueTs),
    paidAt: status === "missed" ? null : num(p.paidAt),
    recordedAt: num(p.recordedAt),
    amount: big(p.amount),
    toDividend: big(p.toDividend),
    toReserve: big(p.toReserve),
    consecutiveNormal: p.consecutiveNormal,
  };
}

function ownedByProgram(info: AccountInfo<Buffer> | null, programId: PublicKey): info is AccountInfo<Buffer> {
  return info !== null && info.owner.equals(programId);
}

/** 리스 자산을 읽는다. 없으면 null. */
export async function fetchLeaseAsset(
  connection: Connection,
  address: PublicKey,
  commitment?: Commitment,
): Promise<LeaseAssetState | null> {
  const info = await connection.getAccountInfo(address, commitment);
  if (!ownedByProgram(info, LEASE_MONITOR_PROGRAM_ID)) return null;
  return decodeLeaseAsset(address, info.data);
}

/** 투자자 기록을 읽는다. null이면 이 리스 자산의 화이트리스트에 없다. */
export async function fetchInvestorRecord(
  connection: Connection,
  leaseAsset: PublicKey,
  investor: PublicKey,
  commitment?: Commitment,
): Promise<InvestorRecordState | null> {
  const [address] = findInvestorRecordPda(leaseAsset, investor);
  const info = await connection.getAccountInfo(address, commitment);
  if (!ownedByProgram(info, LEASE_MONITOR_PROGRAM_ID)) return null;
  return decodeInvestorRecord(address, info.data);
}

/** 회차 0..count-1을 읽는다(보통 count = lease.nextRound). 없는 회차는 건너뛴다. */
export async function fetchPaymentRounds(
  connection: Connection,
  leaseAsset: PublicKey,
  count: number,
  commitment?: Commitment,
): Promise<PaymentRoundState[]> {
  const addresses = Array.from({ length: count }, (_, round) => findPaymentRoundPda(leaseAsset, round)[0]);
  const rounds: PaymentRoundState[] = [];
  // getMultipleAccountsInfo는 한 번에 100개까지 받는다.
  for (let start = 0; start < addresses.length; start += 100) {
    const chunk = addresses.slice(start, start + 100);
    const infos = await connection.getMultipleAccountsInfo(chunk, commitment);
    infos.forEach((info, i) => {
      const address = chunk[i];
      if (address && ownedByProgram(info, LEASE_MONITOR_PROGRAM_ID)) {
        rounds.push(decodePaymentRound(address, info.data));
      }
    });
  }
  return rounds;
}
