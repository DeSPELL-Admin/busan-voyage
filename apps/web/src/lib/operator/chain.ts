// 운영자 화면의 체인 창구(DES-888). 리스·블록 시계·운영자 계좌를 읽고, 다음 회차 입금 거래를 지갑에 서명받아 보낸다.
// 운영자 키는 브라우저 지갑 안에 있다. 여기서는 instruction을 만들어 서명을 부탁만 한다(lib/solana/send.ts).
import {
  depositLeasePaymentIx,
  fetchLeaseAsset,
  fetchPaymentRounds,
  getAssociatedTokenAddress,
  type LeaseAssetState,
  type PaymentRoundState,
  TOKEN_PROGRAM_ID,
} from "@busan-voyage/client";
import { type Connection, LAMPORTS_PER_SOL, PublicKey, SYSVAR_CLOCK_PUBKEY, Transaction } from "@solana/web3.js";
import type { TxSigner } from "../lease/types";
import { shortAddress, solanaConfigError } from "../solana/config";
import { assertNotMainnet, TxFailedError } from "../solana/send";
import { type DepositKind, type DepositPlan, planDeposit, type PlanText } from "./plan";

const COMMITMENT = "confirmed" as const;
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

export interface OperatorSnapshot {
  lease: LeaseAssetState;
  /** 블록 시계(유닉스 초). 판정은 이 시계로 한다 */
  chainNow: number;
  /** 기록된 회차, 오래된 것부터 */
  rounds: PaymentRoundState[];
  /** 지갑을 안 붙였으면 null */
  wallet: OperatorWallet | null;
}

export function parseLeaseAddress(raw: string): PublicKey | null {
  try {
    return raw.trim() ? new PublicKey(raw.trim()) : null;
  } catch {
    return null;
  }
}

/** Clock 시스템 계정의 unix_timestamp(오프셋 32, i64). 브라우저에는 전역 Buffer가 없어 DataView로 읽는다 */
export async function readChainNow(connection: Connection): Promise<number> {
  const info = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, COMMITMENT);
  if (!info || info.data.length < 40) throw new Error("체인 시계(Clock 시스템 계정)를 읽지 못했어요. RPC를 확인해 주세요.");
  return Number(new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength).getBigInt64(32, true));
}

async function tokenBalance(connection: Connection, account: PublicKey): Promise<bigint | null> {
  const info = await connection.getAccountInfo(account, COMMITMENT);
  if (!info) return null;
  if (!info.owner.equals(TOKEN_PROGRAM_ID) || info.data.length < 72) throw new Error("운영자 USDC 계좌 모양이 예상과 달라요.");
  // SPL Token 계좌: mint 32 · owner 32 · amount u64(LE)
  return new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength).getBigUint64(64, true);
}

async function readLease(connection: Connection, leaseKey: PublicKey | null): Promise<LeaseAssetState> {
  if (!leaseKey) throw new Error("리스 자산 주소(NEXT_PUBLIC_LEASE_ASSET)가 비었거나 올바르지 않아요.");
  const lease = await fetchLeaseAsset(connection, leaseKey, COMMITMENT);
  if (!lease) throw new Error("이 망에서 리스 자산을 찾지 못했어요. 주소와 망(devnet·로컬)을 확인해 주세요.");
  return lease;
}

async function readWallet(connection: Connection, lease: LeaseAssetState, owner: PublicKey): Promise<OperatorWallet> {
  const usdcAccount = getAssociatedTokenAddress(lease.usdcMint, owner, TOKEN_PROGRAM_ID);
  const [usdcBalance, lamports] = await Promise.all([tokenBalance(connection, usdcAccount), connection.getBalance(owner, COMMITMENT)]);
  return { address: owner, isAuthority: lease.authority.equals(owner), usdcAccount, usdcBalance, lamports };
}

export async function loadOperator(connection: Connection, leaseKey: PublicKey | null, owner: PublicKey | null): Promise<OperatorSnapshot> {
  // 메인넷이면 읽지도 않는다(설정 글자 검사와 따로 실제 망을 본다)
  await assertNotMainnet(connection);
  const lease = await readLease(connection, leaseKey);
  const [chainNow, rounds, wallet] = await Promise.all([
    readChainNow(connection),
    fetchPaymentRounds(connection, lease.address, lease.nextRound, COMMITMENT),
    owner ? readWallet(connection, lease, owner) : Promise.resolve(null),
  ]);
  return { lease, chainNow, rounds, wallet };
}

/**
 * 보내기 전에 막을 까닭(지갑·계좌 조건). 없으면 null. 회차·판정 조건은 planDeposit이 따로 본다.
 * 순서: 지갑 → 운영자 → 청약 → USDC 계좌 → 잔액 → SOL
 */
export function walletBlocker(wallet: OperatorWallet | null, lease: LeaseAssetState, plan: DepositPlan | null, fmtUsdc: (u: bigint) => string): string | null {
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

const short = (k: PublicKey) => shortAddress(k.toBase58());

export class RoundMovedError extends Error {
  constructor(
    public readonly expected: number,
    public readonly actual: number,
  ) {
    super(`다음 회차가 바뀌었어요(화면 ${expected + 1}회차 → 지금 ${actual + 1}회차). 다른 창에서 이미 기록됐을 수 있어요. 화면을 새로 읽은 뒤 다시 골라 주세요.`);
    this.name = "RoundMovedError";
  }
}

/** 확인이 오류로 끝나 결과를 모르는 거래. 서명은 보내기 전에 정해져 있어 탐색기로 볼 수 있다 */
export class UnsureTxError extends Error {
  constructor(
    public readonly signature: string,
    public readonly round: number,
    cause: unknown,
  ) {
    super(
      `확인을 받지 못했어요(${cause instanceof Error ? cause.message : String(cause)}). 거래가 들어갔을 수 있어요. ` +
        "아래 거래 링크를 먼저 보세요. 다시 누르면 같은 회차일 때만 보내요.",
    );
    this.name = "UnsureTxError";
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

/**
 * 다음 회차를 기록한다. 화면에서 본 회차(expectRound)가 그대로일 때만, 리스·시계·계좌를 다시 읽고 계획을 다시 세워 보낸다.
 * 프로그램이 판정과 나누기를 다시 하므로 화면 계산은 미리보기일 뿐이다.
 * 서명은 보내기 전에 정해진다. 보내기·확인이 오류로 끝나면(미리보기 거절은 빼고) 들어갔을 수 있으므로 UnsureTxError로 서명을 돌려준다.
 */
export async function sendDeposit(
  connection: Connection,
  signer: TxSigner,
  leaseKey: PublicKey | null,
  input: { kind: DepositKind; amount: bigint; expectRound: number },
  text: PlanText,
  fmtUsdc: (u: bigint) => string,
): Promise<{ signature: string; plan: DepositPlan }> {
  if (solanaConfigError) throw new Error(`솔라나 설정이 잘못돼 거래를 보내지 않아요: ${solanaConfigError}`);
  await assertNotMainnet(connection);
  const lease = await readLease(connection, leaseKey);
  if (lease.nextRound !== input.expectRound) throw new RoundMovedError(input.expectRound, lease.nextRound);
  const [now, wallet] = await Promise.all([readChainNow(connection), readWallet(connection, lease, signer.publicKey)]);
  const plan = planDeposit(lease, input.kind, input.kind === "missed" ? 0n : input.amount, now, text);
  const blocked = walletBlocker(wallet, lease, plan, fmtUsdc);
  if (blocked) throw new Error(blocked);
  if (!signer.signTransaction) throw new Error("이 지갑은 서명만 하는 방식(signTransaction)을 지원하지 않아 쓸 수 없어요.");

  const ix = depositLeasePaymentIx({ lease, round: plan.round, amount: plan.amount, paidAt: plan.paidAt, authorityUsdc: wallet.usdcAccount });
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash(COMMITMENT);
  const tx = new Transaction({ feePayer: signer.publicKey, blockhash, lastValidBlockHeight }).add(ix);
  // 서명만 받고 보내기는 우리 RPC로 한다(lib/solana/send.ts와 같은 까닭: 지갑이 망을 고르게 두지 않는다)
  const signed = await signer.signTransaction(tx);
  if (!signed.signature) throw new Error("지갑이 서명하지 않은 거래를 돌려줬어요.");
  const signature = base58(signed.signature);
  try {
    await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: COMMITMENT });
  } catch (e) {
    // 미리보기(시뮬레이션) 거절은 들어가지 않은 것이다. 로그를 읽어 한국어로 푸는 것은 describeTxError가 한다
    if (Array.isArray((e as { logs?: unknown })?.logs)) throw e;
    throw new UnsureTxError(signature, plan.round, e);
  }
  let res;
  try {
    res = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, COMMITMENT);
  } catch (e) {
    throw new UnsureTxError(signature, plan.round, e);
  }
  if (res.value.err) throw new TxFailedError(signature, res.value.err);
  return { signature, plan };
}

/** 회차 기록 거래 = 회차 PDA를 만든 거래 = 그 계정의 가장 오래된 성공 거래. 다른 거래가 그 계정을 건드렸어도 끝까지 거슬러 간다 */
export async function findDepositTx(connection: Connection, round: PaymentRoundState): Promise<string | undefined> {
  let before: string | undefined;
  let oldest: string | undefined;
  for (let page = 0; page < 5; page++) {
    const sigs = await connection.getSignaturesForAddress(round.address, { limit: 1000, before }, COMMITMENT);
    const ok = sigs.filter((s) => !s.err);
    if (ok.length) oldest = ok.at(-1)!.signature;
    if (sigs.length < 1000) return oldest;
    before = sigs.at(-1)!.signature;
  }
  return oldest;
}
