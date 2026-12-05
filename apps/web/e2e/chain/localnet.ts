// 로컬 validator에서 데모 리스를 차리고 운영자 입금을 흉내 낸다(시험 전용).
// 키는 모두 이 프로세스에서 새로 만들고 메모리에만 둔다. 파일로 쓰지 않는다.
// 로컬(127.0.0.1·localhost)이 아니거나 메인넷 제네시스면 아무것도 하지 않고 멈춘다.
import {
  depositLeasePaymentIx,
  dueTs,
  fetchLeaseAsset,
  initLeaseAssetIx,
  type LeaseAssetState,
  LEASE_MONITOR_PROGRAM_ID,
  registerInvestorIx,
  subscribeIx,
} from "@busan-voyage/client";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, Transaction, type TransactionInstruction } from "@solana/web3.js";

const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const DAY = 86_400;
export const USDC = 1_000_000n;

export async function localConnection(rpcUrl: string): Promise<Connection> {
  const host = new URL(rpcUrl).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`로컬 validator에서만 돈다: ${host}`);
  const conn = new Connection(rpcUrl, "confirmed");
  if ((await conn.getGenesisHash()) === MAINNET_GENESIS) throw new Error("메인넷이다. 멈춘다.");
  const prog = await conn.getAccountInfo(LEASE_MONITOR_PROGRAM_ID);
  if (!prog?.executable) throw new Error(`lease_monitor 프로그램(${LEASE_MONITOR_PROGRAM_ID.toBase58()})이 이 validator에 없다`);
  return conn;
}

export async function airdrop(conn: Connection, to: PublicKey, sol = 10): Promise<void> {
  const sig = await conn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash("confirmed");
  await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
}

async function send(conn: Connection, payer: Keypair, ixs: TransactionInstruction[], signers: Keypair[] = []): Promise<string> {
  return sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [payer, ...signers], { commitment: "confirmed" });
}

export interface DemoLease {
  conn: Connection;
  operator: Keypair;
  usdcMint: PublicKey;
  lease: LeaseAssetState;
}

export interface DemoLeaseOptions {
  /** 투자자 지갑(화이트리스트에 올리고 USDC를 준다) */
  investors: { wallet: PublicKey; usdc: bigint }[];
  totalRounds?: number;
  /** 리스 선박(체인 vessel_name·vessel_imo). 없으면 지도 데모의 선박 B(영도 파이오니어) */
  vessel?: { name: string; imo: number };
}

/**
 * 시험 USDC 민트(소수 6)를 만들고, 0회차 마감을 150일 전으로 둔 리스를 만든다.
 * 지연 판정은 선사 입금 시각(paid_at)으로 하므로 과거 마감이면 정상·지연을 기다림 없이 기록할 수 있다.
 */
export async function setupDemoLease(conn: Connection, opts: DemoLeaseOptions): Promise<DemoLease> {
  const operator = Keypair.generate();
  await airdrop(conn, operator.publicKey, 20);
  const usdcMint = await createMint(conn, operator, operator.publicKey, null, 6);
  const proceeds = await getOrCreateAssociatedTokenAccount(conn, operator, usdcMint, operator.publicKey);
  await mintTo(conn, operator, usdcMint, proceeds.address, operator, 10_000_000n * USDC);

  const now = Math.floor(Date.now() / 1000);
  const leaseId = BigInt(now);
  const { ix, leaseAsset } = initLeaseAssetIx({
    authority: operator.publicKey,
    leaseId,
    usdcMint,
    proceedsAccount: proceeds.address,
    params: {
      // 기본은 지도 데모의 선박 B(부산 → 상하이). 웹 이름표(catalog)와 IMO로 이어진다
      vesselName: opts.vessel?.name ?? "Yeongdo Pioneer",
      vesselImo: opts.vessel?.imo ?? 9_800_002,
      unitPrice: 1n * USDC,
      maxSupply: 100_000n,
      firstDueTs: Math.floor((now - 150 * DAY) / DAY) * DAY,
      periodSecs: 30 * DAY,
      totalRounds: opts.totalRounds ?? 6,
    },
  });
  await send(conn, operator, [ix]);

  for (const inv of opts.investors) {
    await airdrop(conn, inv.wallet, 5);
    await send(conn, operator, [registerInvestorIx({ authority: operator.publicKey, leaseAsset, investor: inv.wallet })]);
    if (inv.usdc > 0n) {
      const ata = await getOrCreateAssociatedTokenAccount(conn, operator, usdcMint, inv.wallet);
      await mintTo(conn, operator, usdcMint, ata.address, operator, inv.usdc);
    }
  }
  const lease = await fetchLeaseAsset(conn, leaseAsset, "confirmed");
  if (!lease) throw new Error("리스 자산을 만들지 못했다");
  return { conn, operator, usdcMint, lease };
}

/** Node 쪽 투자자(다른 투자자 흉내)가 청약한다 */
export async function subscribeAs(d: DemoLease, investor: Keypair, tokenAmount: bigint): Promise<string> {
  return send(d.conn, investor, [subscribeIx({ lease: d.lease, investor: investor.publicKey, tokenAmount })]);
}

/**
 * 운영자가 다음 회차 리스료를 기록한다(데모 4·5·6단계).
 *   normal: 마감 하루 전 입금 / late: 마감 9일 뒤 입금(유예 7일 넘김) / missed: amount 0
 */
export async function depositNext(d: DemoLease, kind: "normal" | "late" | "missed", amount = 30_000n * USDC): Promise<{ round: number; signature: string }> {
  const lease = await fetchLeaseAsset(d.conn, d.lease.address, "confirmed");
  if (!lease) throw new Error("리스 자산이 없다");
  const round = lease.nextRound;
  const due = dueTs(lease, round);
  const paidAt = kind === "late" ? due + 9 * DAY : due - DAY;
  const signature = await send(d.conn, d.operator, [
    depositLeasePaymentIx({ lease, round, amount: kind === "missed" ? 0n : amount, paidAt: kind === "missed" ? 0 : paidAt }),
  ]);
  return { round, signature };
}
