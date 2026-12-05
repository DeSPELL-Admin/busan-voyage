// 운영자 입금의 지키는 규칙(DES-888): 보내기 전 막을 까닭, 확인 못 받은 거래 다루기, 다시 보낼 회차.
// 되돌릴 수 없는 기록을 지키는 규칙이라 node --test로 바로 시험한다. 그래서 Node 타입 지우기가 읽는 문법만 쓴다:
// 상대 import는 .ts 확장자를 붙이고, 생성자 매개변수 속성(public readonly x)·enum은 쓰지 않는다.
import type { LeaseAssetState } from "@busan-voyage/client";
import { type Connection, LAMPORTS_PER_SOL, type PublicKey } from "@solana/web3.js";
import { shortAddress } from "../solana/config.ts";
import type { DepositKind, DepositPlan } from "./plan.ts";

/** 회차 계정 임대료와 수수료에 넉넉한 SOL(스크립트와 같은 값) */
export const MIN_OPERATOR_LAMPORTS = 0.01 * LAMPORTS_PER_SOL;

export interface OperatorWallet {
  address: PublicKey;
  /** 이 리스의 운영자(authority)인지 */
  isAuthority: boolean;
  /** 운영자 USDC 연관 계좌(리스료를 여기서 꺼낸다) */
  usdcAccount: PublicKey;
  /** 계좌가 없으면 null */
  usdcBalance: bigint | null;
  lamports: number;
}

const short = (k: PublicKey) => shortAddress(k.toBase58());

/**
 * 보내기 전에 막을 까닭(지갑·계좌 조건). 없으면 null. 회차·판정 조건은 planDeposit이 따로 본다.
 * 순서: 지갑 → 운영자 → 청약 → USDC 계좌 → 잔액 → SOL
 */
export function walletBlocker(
  wallet: OperatorWallet | null,
  lease: Pick<LeaseAssetState, "authority">,
  plan: Pick<DepositPlan, "amount" | "blocker"> | null,
  fmtUsdc: (u: bigint) => string,
): string | null {
  if (!wallet) return "운영자 지갑을 연결해 주세요.";
  if (!wallet.isAuthority) {
    return `연결한 지갑(${short(wallet.address)})은 이 리스의 운영자(${short(lease.authority)})가 아니에요. 운영자 지갑으로 바꿔 연결해 주세요.`;
  }
  if (plan?.blocker) return plan.blocker;
  if (wallet.usdcBalance === null) return `운영자 USDC 계좌(${short(wallet.usdcAccount)})가 없어요. 운영자 지갑에 USDC 계좌를 만들고 USDC를 넣어 주세요.`;
  if (plan && plan.amount > wallet.usdcBalance) return `운영자 USDC가 모자라요: ${fmtUsdc(wallet.usdcBalance)} 있음, ${fmtUsdc(plan.amount)} 필요.`;
  if (wallet.lamports < MIN_OPERATOR_LAMPORTS) return `운영자 SOL이 모자라요(회차 기록 임대료·수수료): ${(wallet.lamports / LAMPORTS_PER_SOL).toFixed(4)} SOL`;
  return null;
}

export class RoundMovedError extends Error {
  readonly expected: number;
  readonly actual: number;
  constructor(expected: number, actual: number) {
    super(`다음 회차가 바뀌었어요(화면 ${expected + 1}회차 → 지금 ${actual + 1}회차). 다른 창에서 이미 기록됐을 수 있어요. 화면을 새로 읽은 뒤 다시 골라 주세요.`);
    this.name = "RoundMovedError";
    this.expected = expected;
    this.actual = actual;
  }
}

/** 리스의 다음 회차가 화면에서 본 회차와 다르면 멈춘다 */
export function assertRound(expected: number, actual: number): void {
  if (actual !== expected) throw new RoundMovedError(expected, actual);
}

/** 확인이 오류로 끝나 결과를 모르는 거래. 서명은 보내기 전에 정해져 있어 탐색기로 볼 수 있다 */
export class UnsureTxError extends Error {
  readonly signature: string;
  readonly round: number;
  constructor(signature: string, round: number, cause: unknown) {
    super(
      `확인을 받지 못했어요(${cause instanceof Error ? cause.message : String(cause)}). 거래가 들어갔을 수 있어요. ` +
        "아래 거래 링크를 먼저 보세요. 다시 누르면 같은 회차일 때만 보내요.",
    );
    this.name = "UnsureTxError";
    this.signature = signature;
    this.round = round;
  }
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** base58(솔라나 서명 표기). 서명을 보내기 전에 화면에 남기려고 쓴다 */
export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export interface SignedTx {
  signature: Uint8Array | null;
  serialize(): Uint8Array;
}

/**
 * 서명된 거래를 보내고 확인을 기다린다. 서명은 보내기 전에 정해진다.
 * - 보내기의 미리보기(시뮬레이션) 거절(logs가 있는 오류)은 들어가지 않은 것이라 그대로 던진다
 * - 그 밖의 보내기·확인 오류는 들어갔을 수 있으므로 UnsureTxError로 서명과 회차를 돌려준다
 * - 확인은 됐지만 체인에서 실패했으면 err를 돌려준다(부르는 쪽이 TxFailedError로 바꾼다)
 */
export async function submitSigned(
  connection: Pick<Connection, "sendRawTransaction" | "confirmTransaction">,
  signed: SignedTx,
  life: { blockhash: string; lastValidBlockHeight: number },
  round: number,
): Promise<{ signature: string; err: unknown }> {
  if (!signed.signature) throw new Error("지갑이 서명하지 않은 거래를 돌려줬어요.");
  const signature = base58(signed.signature);
  try {
    await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" });
  } catch (e) {
    // 로그를 읽어 한국어로 푸는 것은 describeTxError가 한다
    if (Array.isArray((e as { logs?: unknown })?.logs)) throw e;
    throw new UnsureTxError(signature, round, e);
  }
  let res;
  try {
    res = await connection.confirmTransaction({ signature, ...life }, "confirmed");
  } catch (e) {
    throw new UnsureTxError(signature, round, e);
  }
  return { signature, err: res.value.err ?? null };
}

/** 화면에 남은 마지막 결과 */
export type LastResult =
  | { ok: true; kind: DepositKind; round: number; signature: string }
  | { ok: false; kind: DepositKind; message: string }
  | { ok: "unsure"; kind: DepositKind; round: number; signature: string; message: string };

/**
 * 결과를 모르는 거래의 지금 상태.
 *   pending: 리스의 다음 회차가 아직 그 회차다(안 들어갔거나 아직 모름)
 *   mine:    그 회차가 기록됐고 기록 거래가 그 서명이다
 *   other:   그 회차가 다른 거래로 기록됐다(다른 창·스크립트)
 *   landed:  그 회차가 기록됐지만 기록 거래를 아직 못 찾았다
 */
export type UnsureOutcome = "pending" | "mine" | "other" | "landed";

export function unsureOutcome(last: { round: number; signature: string }, nextRound: number, depositTx: string | undefined): UnsureOutcome {
  if (nextRound <= last.round) return "pending";
  if (!depositTx) return "landed";
  return depositTx === last.signature ? "mine" : "other";
}

/** 다음에 보낼 회차. 앞 거래의 결과를 아직 모르면 그 회차로만 보낸다(들어갔으면 RoundMovedError로 멈춰 다음 회차를 잘못 적지 않는다) */
export function retryRound(last: LastResult | null, nextRound: number): number {
  return last?.ok === "unsure" && nextRound <= last.round ? last.round : nextRound;
}
