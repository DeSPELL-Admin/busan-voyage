// `anchor migrate`가 부르는 배포 뒤 스크립트. anchor가 Anchor.toml(또는 --provider.*)의 클러스터와 지갑으로
// provider를 만들어 넘긴다. 먼저 `pnpm -r build`로 packages/client/dist를 만들어 둔다.
//
// 아무 환경변수 없이 돌리면 읽기만 한다: 프로그램이 배포됐는지, 리스 자산 주소와 상태를 보여 준다.
// 쓰기는 환경변수로 켠다(devnet에서 돌리는 것은 사람 몫이다):
//   LEASE_INIT=1               리스 자산이 없으면 만든다(있으면 건너뜀). 운영자 USDC 연관 계좌가 없으면 만든다.
//   LEASE_INVESTORS=<a>,<b>    화이트리스트에 올릴 지갑 주소(이미 있으면 건너뜀)
// 리스 조건(기본값):
//   LEASE_ID=1  LEASE_USDC_MINT=<devnet USDC>  LEASE_VESSEL_NAME="Yeongdo Pioneer"  LEASE_VESSEL_IMO=9800002
//   선박 기본값은 지도 데모의 배 B(영도 파이오니어, 부산 → 상하이)다. 웹은 IMO로 지도 배를 찾으므로(apps/web/src/lib/lease/catalog.ts SHIPS)
//   목록에 없는 IMO로 만들면 「지도에 없는 선박」으로 보이고 지도 배·ECA 알림과 이어지지 않는다(DES-935).
//   LEASE_UNIT_PRICE_USDC=1  LEASE_MAX_SUPPLY=100000  LEASE_PERIOD_DAYS=30  LEASE_TOTAL_ROUNDS=24
//   LEASE_FIRST_DUE_TS=<지금 − 180일, UTC 자정>
//   0회차 마감을 과거로 두는 까닭: 지연 판정은 선사 입금 시각(paid_at)으로 하므로 데모에서 정상 → 지연 → 정상을
//   기다림 없이 기록할 수 있고, 미입금도 블록 시계가 마감 + 7일을 넘긴 회차라 바로 기록된다.
//
// 예: LEASE_INIT=1 LEASE_INVESTORS=<지갑> anchor migrate --provider.cluster devnet
//     로컬: LEASE_INIT=1 LEASE_USDC_MINT=<시험 민트> anchor migrate --provider.cluster localnet
import type * as anchor from "@anchor-lang/core";
import { utils } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  PublicKey,
  Transaction,
  TransactionExpiredBlockheightExceededError,
  type TransactionInstruction,
} from "@solana/web3.js";

import * as sdk from "../packages/client/dist/index.js";

const DAY = 86_400;

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function envInt(name: string, fallback: number): number {
  const raw = env(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name}는 0 이상의 정수여야 한다: ${raw}`);
  return value;
}

function envBigInt(name: string, fallback: bigint): bigint {
  const raw = env(name);
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name}는 0 이상의 정수여야 한다: ${raw}`);
  return BigInt(raw);
}

/** "1.5" → 1_500_000 (USDC 소수 6자리). */
function usdcToBaseUnits(name: string, fallback: string): bigint {
  const raw = env(name) ?? fallback;
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(raw);
  if (!match) throw new Error(`${name}는 소수 6자리까지의 USDC 금액이어야 한다: ${raw}`);
  return BigInt(match[1]!) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0") || "0");
}

const formatUsdc = (units: bigint) => `${units / 1_000_000n}.${(units % 1_000_000n).toString().padStart(6, "0")} USDC`;

const SEND_ATTEMPTS = 4; // 처음 한 번 + 새 블록해시로 다시 보내기 최대 3번

/** 블록해시가 RPC 노드에 아직 없거나 만료돼 거래가 들어가지 않은 오류. 새 블록해시로 다시 보내도 된다. */
function isStaleBlockhash(e: unknown): boolean {
  if (e instanceof TransactionExpiredBlockheightExceededError) return true;
  const text = `${e instanceof Error ? e.message : String(e)} ${JSON.stringify((e as { logs?: unknown })?.logs ?? "")}`;
  return /Blockhash not found|block height exceeded/i.test(text);
}

/**
 * 거래 하나를 confirmed까지 보낸다. anchor migrate의 provider는 preflightCommitment가 processed라
 * provider.sendAndConfirm은 processed 블록해시로 거래를 만든다. devnet 공용 RPC는 여러 노드라 시뮬레이션하는
 * 노드가 그 블록해시를 아직 모를 수 있다("Blockhash not found"). 그래서 confirmed 블록해시를 직접 넣고
 * 시뮬레이션·확인도 confirmed로 한다. 블록해시 오류면 앞 거래가 이미 들어갔는지 서명 상태로 먼저 보고,
 * 안 들어갔을 때만 새 블록해시로 다시 보낸다.
 */
async function send(provider: anchor.AnchorProvider, ixs: TransactionInstruction[], label: string): Promise<void> {
  const { connection, wallet } = provider;
  for (let attempt = 1; ; attempt++) {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
    const signed = await wallet.signTransaction(tx);
    const sig = utils.bytes.bs58.encode(signed.signature!);
    try {
      await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" });
      const { value } = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
      if (value.err) throw new Error(`${label} 거래가 실패했다(${sig}): ${JSON.stringify(value.err)}`);
      console.log(`  ${label}: ${sig}`);
      return;
    } catch (e) {
      if (!isStaleBlockhash(e)) throw e;
      const { value: status } = await connection.getSignatureStatus(sig, { searchTransactionHistory: true });
      if (status && !status.err && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
        console.log(`  ${label}: ${sig} (블록해시 오류 뒤 서명 상태로 확인됨)`);
        return;
      }
      if (attempt >= SEND_ATTEMPTS) {
        throw new Error(`${label}: 블록해시 오류로 ${attempt}번 보냈지만 들어가지 않았다(마지막 서명 ${sig}): ${e instanceof Error ? e.message : e}`);
      }
      console.log(`  ${label}: 블록해시 오류, 새 블록해시로 다시 보낸다(${attempt}/${SEND_ATTEMPTS - 1})`);
    }
  }
}

async function run(provider: anchor.AnchorProvider): Promise<void> {
  const { connection } = provider;
  const authority = provider.wallet.publicKey;
  console.log(`클러스터: ${connection.rpcEndpoint}`);
  console.log(`운영자 지갑: ${authority.toBase58()}`);

  const program = await connection.getAccountInfo(sdk.LEASE_MONITOR_PROGRAM_ID, "confirmed");
  if (!program?.executable) {
    throw new Error(`lease_monitor 프로그램(${sdk.LEASE_MONITOR_PROGRAM_ID.toBase58()})이 이 클러스터에 없다. anchor deploy부터 한다.`);
  }
  console.log(`프로그램: ${sdk.LEASE_MONITOR_PROGRAM_ID.toBase58()} (배포됨)`);

  const leaseId = envBigInt("LEASE_ID", 1n);
  const addrs = sdk.deriveLeaseAddresses(authority, leaseId);
  let lease = await sdk.fetchLeaseAsset(connection, addrs.leaseAsset, "confirmed");

  if (!lease && env("LEASE_INIT") === "1") {
    const usdcMint = new PublicKey(env("LEASE_USDC_MINT") ?? sdk.DEVNET_USDC_MINT.toBase58());
    const mintInfo = await connection.getAccountInfo(usdcMint, "confirmed");
    if (!mintInfo?.owner.equals(TOKEN_PROGRAM_ID)) {
      throw new Error(`USDC 민트(${usdcMint.toBase58()})가 이 클러스터의 SPL Token 민트가 아니다. LEASE_USDC_MINT로 넘긴다.`);
    }
    // 청약 대금은 운영자 USDC 연관 계좌로 받는다. SDK depositLeasePaymentIx가 리스료를 꺼내는 기본 계좌와
    // 같은 계좌다(데모는 운영자 지갑 하나로 돈다). 온체인 장부는 배당·유보 금고로 따로 남으므로 섞여도
    // 투자자 몫 계산은 바뀌지 않는다. 대금을 따로 두려면 다른 USDC 계좌를 만들어 그 주소로 바꾼다.
    const proceeds = getAssociatedTokenAddressSync(usdcMint, authority);
    const now = Math.floor(Date.now() / 1000);
    const firstDueTs = envInt("LEASE_FIRST_DUE_TS", Math.floor((now - 180 * DAY) / DAY) * DAY);
    const params: sdk.InitLeaseAssetParams = {
      vesselName: env("LEASE_VESSEL_NAME") ?? "Yeongdo Pioneer",
      vesselImo: envInt("LEASE_VESSEL_IMO", 9_800_002),
      unitPrice: usdcToBaseUnits("LEASE_UNIT_PRICE_USDC", "1"),
      maxSupply: envBigInt("LEASE_MAX_SUPPLY", 100_000n),
      firstDueTs,
      periodSecs: envInt("LEASE_PERIOD_DAYS", 30) * DAY,
      totalRounds: envInt("LEASE_TOTAL_ROUNDS", 24),
    };
    const { ix } = sdk.initLeaseAssetIx({ authority, leaseId, usdcMint, proceedsAccount: proceeds, params });
    console.log(`리스 자산 ${leaseId}을 만든다: ${params.vesselName} (IMO ${params.vesselImo}), 1개 ${formatUsdc(params.unitPrice)}`);
    await send(
      provider,
      [createAssociatedTokenAccountIdempotentInstruction(authority, proceeds, authority, usdcMint), ix],
      "init_lease_asset",
    );
    lease = await sdk.fetchLeaseAsset(connection, addrs.leaseAsset, "confirmed");
  }

  if (!lease) {
    console.log(`리스 자산 ${leaseId}(${addrs.leaseAsset.toBase58()})이 아직 없다. LEASE_INIT=1로 만든다.`);
    return;
  }

  for (const raw of (env("LEASE_INVESTORS") ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const investor = new PublicKey(raw);
    if (await sdk.fetchInvestorRecord(connection, lease.address, investor, "confirmed")) {
      console.log(`  이미 등록됨: ${investor.toBase58()}`);
      continue;
    }
    await send(
      provider,
      [sdk.registerInvestorIx({ authority, leaseAsset: lease.address, investor })],
      `register_investor ${investor.toBase58()}`,
    );
  }

  console.log("리스 자산:");
  console.table({
    leaseAsset: lease.address.toBase58(),
    sblMint: lease.sblMint.toBase58(),
    usdcMint: lease.usdcMint.toBase58(),
    vault: lease.vault.toBase58(),
    reserve: lease.reserve.toBase58(),
    proceedsAccount: lease.proceedsAccount.toBase58(),
    vessel: `${lease.vesselName} (IMO ${lease.vesselImo})`,
    unitPrice: formatUsdc(lease.unitPrice),
    sold: `${lease.tokensSold} / ${lease.maxSupply}`,
    rounds: `${lease.nextRound} / ${lease.totalRounds} 기록됨`,
    firstDue: new Date(lease.firstDueTs * 1000).toISOString(),
    reserveBalance: formatUsdc(lease.reserveBalance),
    subscriptionOpen: String(lease.subscriptionOpen),
  });
}

module.exports = async function (provider: anchor.AnchorProvider): Promise<void> {
  try {
    await run(provider);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
};
