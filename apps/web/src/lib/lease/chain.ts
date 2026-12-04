// 체인 구현: lease_monitor 프로그램(DES-868 @busan-voyage/client)을 읽고 부른다.
// 키는 지갑 안에 있고, 여기서는 instruction을 만들어 지갑에 서명을 부탁한다(lib/solana/send.ts).
import {
  canReleaseReserve,
  claimableAmount,
  claimIx,
  coder,
  dueTs,
  fetchInvestorRecord,
  fetchLeaseAsset,
  fetchPaymentRounds,
  getAssociatedTokenAddress,
  type InvestorRecordState,
  type LeaseAssetState,
  type PaymentRoundState,
  releaseReserveIx,
  reserveShare,
  SBL_DECIMALS,
  subscribeIx,
  TOKEN_PROGRAM_ID,
  USDC_DECIMALS,
} from "@busan-voyage/client";
import { type Connection, PublicKey, Transaction } from "@solana/web3.js";
import { signAndSend } from "../solana/send";
import { shipCodeForVessel, shipLabel } from "./catalog";
import type { LeaseSnapshot, LeaseSource, RoundInfo, TxSigner } from "./types";

const COMMITMENT = "confirmed" as const;
const DAY_SECS = 86_400;
/** 빠진 거래 링크를 같은 상태에서 다시 찾는 횟수(읽기마다 한 번) */
const MAX_HISTORY_RETRIES = 3;

/** 거래 기록(탐색기 링크). 상태가 바뀔 때만 다시 찾는다. */
interface History {
  /** 다시 찾을지 가르는 값. 빠진 링크가 있으면(RPC 색인이 늦음) 비워 두어 다음 읽기에 또 찾는다 */
  key: string;
  /** claims를 찾은 지갑. 다른 지갑 화면에는 쓰지 않는다 */
  owner: string | null;
  /** 빠진 링크를 다시 찾는 중인 상태 key와 그 횟수. 몇 번 뒤에는 그 상태에서 그만 찾는다 */
  retryKey?: string;
  retries?: number;
  deposit: Map<number, string>;
  /** claim 거래와 그때 받아 간 회차 수(DividendClaimed 이벤트), 오래된 것부터 */
  claims: { sig: string; through: number }[];
  release?: string;
}

function parseLease(address: string): PublicKey | null {
  try {
    return new PublicKey(address);
  } catch {
    return null;
  }
}

/** 거래 로그의 Anchor 이벤트("Program data: …")를 읽는다 */
function eventsOf(logs: readonly string[] | null | undefined): { name: string; data: Record<string, unknown> }[] {
  const out: { name: string; data: Record<string, unknown> }[] = [];
  for (const line of logs ?? []) {
    const m = /^Program data: (.+)$/.exec(line);
    if (!m) continue;
    try {
      const ev = coder.events.decode(m[1]!);
      if (ev) out.push({ name: ev.name, data: ev.data as Record<string, unknown> });
    } catch {
      // 다른 프로그램 데이터는 건너뛴다
    }
  }
  return out;
}

const share = (amount: bigint, mine: bigint, sold: bigint) => (sold > 0n ? (amount * mine) / sold : 0n);

export function createChainSource(connection: Connection, leaseAddress: string): LeaseSource {
  const leaseKey = parseLease(leaseAddress);
  let history: History | null = null;
  let historyJob: Promise<void> | null = null;

  async function readLease(): Promise<LeaseAssetState> {
    if (!leaseKey) throw new Error("리스 자산 주소(NEXT_PUBLIC_LEASE_ASSET)가 비었거나 올바르지 않아요.");
    const lease = await fetchLeaseAsset(connection, leaseKey, COMMITMENT);
    if (!lease) throw new Error("이 망에서 리스 자산을 찾지 못했어요. 주소와 망(devnet·로컬)을 확인해 주세요.");
    return lease;
  }

  async function usdcBalance(lease: LeaseAssetState, owner: PublicKey): Promise<bigint> {
    const ata = getAssociatedTokenAddress(lease.usdcMint, owner, TOKEN_PROGRAM_ID);
    // 계좌가 없을 때만 0. RPC 오류는 그대로 던져 「잔액 부족」으로 보이지 않게 한다
    const info = await connection.getAccountInfo(ata, COMMITMENT);
    if (!info) return 0n;
    if (!info.owner.equals(TOKEN_PROGRAM_ID) || info.data.length < 72) throw new Error("USDC 계좌 모양이 예상과 달라요.");
    // SPL Token 계좌: mint 32 · owner 32 · amount u64(LE). 브라우저에는 전역 Buffer가 없어 DataView로 읽는다
    return new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength).getBigUint64(64, true);
  }

  async function sigsOf(address: PublicKey, limit = 50) {
    return connection.getSignaturesForAddress(address, { limit }, COMMITMENT);
  }

  /** 회차 입금·내 claim·Reserve 해제 거래를 찾는다. 실패해도 화면은 링크 없이 돈다. */
  async function loadHistory(
    lease: LeaseAssetState,
    rounds: PaymentRoundState[],
    record: InvestorRecordState | null,
    owner: string | null,
    key: string,
  ) {
    const prev = history;
    const deposit = new Map(prev?.deposit ?? []);
    for (const r of rounds) {
      if (deposit.has(r.round)) continue;
      // 회차 PDA는 입금 거래가 만들고 다른 instruction은 건드리지 않는다
      const sigs = await sigsOf(r.address, 5);
      const first = sigs.filter((s) => !s.err).at(-1);
      if (first) deposit.set(r.round, first.signature);
    }
    // 내 claim은 이 지갑 것만. 지갑이 바뀌었거나 등록 기록이 없으면 비운다
    let claims: History["claims"] = prev && prev.owner === owner && record ? prev.claims : [];
    if (record) {
      const sigs = (await sigsOf(record.address)).filter((s) => !s.err).reverse();
      const txs = sigs.length ? await connection.getTransactions(sigs.map((s) => s.signature), { commitment: COMMITMENT, maxSupportedTransactionVersion: 0 }) : [];
      claims = [];
      txs.forEach((tx, i) => {
        for (const ev of eventsOf(tx?.meta?.logMessages)) {
          if (ev.name === "dividendClaimed" && typeof ev.data.claimedThroughRound === "number") {
            claims.push({ sig: sigs[i]!.signature, through: ev.data.claimedThroughRound });
          }
        }
      });
    }
    let release = prev?.release;
    if (lease.totalReserveReleased > 0n) {
      const sigs = (await sigsOf(lease.reserve, 20)).filter((s) => !s.err);
      const txs = sigs.length ? await connection.getTransactions(sigs.map((s) => s.signature), { commitment: COMMITMENT, maxSupportedTransactionVersion: 0 }) : [];
      // 최신이 앞이다
      const hit = txs.findIndex((tx) => eventsOf(tx?.meta?.logMessages).some((e) => e.name === "reserveReleased"));
      if (hit >= 0) release = sigs[hit]!.signature;
    }
    const complete =
      rounds.every((r) => deposit.has(r.round)) &&
      (lease.totalReserveReleased === 0n || release !== undefined) &&
      (!record || record.totalClaimed === 0n || claims.length > 0);
    // 빠진 링크가 있으면(색인이 늦음) 다음 읽기에 다시 찾되, 같은 상태에서 MAX_HISTORY_RETRIES번 뒤에는 그만 찾는다
    // (해제 거래가 최근 기록 밖으로 밀려난 경우 6초마다 거래 수십 건을 다시 읽지 않게)
    const retries = complete ? 0 : prev?.retryKey === key ? (prev.retries ?? 0) + 1 : 1;
    const giveUp = retries >= MAX_HISTORY_RETRIES;
    history = { key: complete || giveUp ? key : "", owner, deposit, claims, release, retryKey: key, retries };
  }

  async function load(owner: PublicKey | null): Promise<LeaseSnapshot> {
    const lease = await readLease();
    const [rounds, record, usdc] = await Promise.all([
      fetchPaymentRounds(connection, lease.address, lease.nextRound, COMMITMENT),
      owner ? fetchInvestorRecord(connection, lease.address, owner, COMMITMENT) : Promise.resolve(null),
      owner ? usdcBalance(lease, owner) : Promise.resolve(0n),
    ]);

    // 거래 기록은 상태가 바뀐 때만 다시 찾고, 그동안은 옛 기록으로 그린다
    const ownerStr = owner?.toBase58() ?? null;
    const key = `${ownerStr ?? "-"}:${lease.nextRound}:${record?.totalClaimed ?? "-"}:${lease.totalReserveReleased}`;
    if (history?.key !== key && !historyJob) {
      historyJob = loadHistory(lease, rounds, record, ownerStr, key)
        .catch(() => {})
        .finally(() => {
          historyJob = null;
        });
    }
    const h = history;
    // 다른 지갑으로 찾은 claim 기록은 쓰지 않는다(지갑을 바꾼 바로 뒤, 새 기록을 찾는 동안)
    const myClaims = h && h.owner === ownerStr ? h.claims : [];

    const mine = record?.tokens ?? 0n;
    const sold = lease.tokensSold;
    const label = shipLabel(shipCodeForVessel(lease.vesselImo, lease.vesselName));
    const roundInfos: RoundInfo[] = rounds.map((r) => ({
      index: r.round + 1,
      dueAt: new Date(r.dueTs * 1000),
      paidAt: r.paidAt !== null ? new Date(r.paidAt * 1000) : null,
      status: r.status,
      deposited: r.amount,
      myPayout: share(r.toDividend, mine, sold),
      myReserved: share(r.toReserve, mine, sold),
      claimed: !!record && r.round < record.claimedThroughRound,
      depositTx: h?.deposit.get(r.round),
      claimTx: record && r.round < record.claimedThroughRound ? myClaims.find((c) => c.through > r.round)?.sig : undefined,
    }));
    if (lease.nextRound < lease.totalRounds) {
      roundInfos.push({
        index: lease.nextRound + 1,
        dueAt: new Date(dueTs(lease, lease.nextRound) * 1000),
        paidAt: null,
        status: "open",
        deposited: 0n,
        myPayout: 0n,
        myReserved: 0n,
        claimed: false,
      });
    }

    return {
      asset: {
        address: lease.address.toBase58(),
        shipName: label.name,
        shipCode: label.code,
        shipKind: label.kind,
        sblMint: lease.sblMint.toBase58(),
        sblDecimals: SBL_DECIMALS,
        usdcMint: lease.usdcMint.toBase58(),
        usdcDecimals: USDC_DECIMALS,
        pricePerToken: lease.unitPrice,
        lateAfterDays: Math.round(lease.lateGracePeriodSecs / DAY_SECS),
        reserveBps: lease.lateReserveBps,
        releaseAfterNormal: lease.releaseAfterNormalRounds,
        subscriptionOpen: lease.subscriptionOpen,
        tokensSold: sold,
        maxSupply: lease.maxSupply,
      },
      investor: owner
        ? {
            registered: !!record,
            sblBalance: mine,
            usdcBalance: usdc,
            subscribedTotal: record?.totalSubscribedUsdc ?? 0n,
            claimable: record ? claimableAmount(lease, record) : 0n,
            totalClaimed: record?.totalClaimed ?? 0n,
          }
        : null,
      rounds: roundInfos,
      reserve: owner
        ? {
            myHeld: record ? reserveShare(lease, record) : 0n,
            myReleasedTotal: share(lease.totalReserveReleased, mine, sold),
            consecutiveNormal: lease.consecutiveNormal,
            releasable: canReleaseReserve(lease),
            releaseTx: h?.release,
          }
        : null,
    };
  }

  async function send(signer: TxSigner, build: (lease: LeaseAssetState) => Transaction) {
    const lease = await readLease();
    const signature = await signAndSend(connection, signer, build(lease));
    return { signature };
  }

  return {
    kind: "chain",
    load,
    async subscribe(signer, tokenAmount) {
      if (tokenAmount <= 0n) throw new Error("1개 이상 사야 해요.");
      return send(signer, (lease) => new Transaction().add(subscribeIx({ lease, investor: signer.publicKey, tokenAmount })));
    },
    async claim(signer) {
      return send(signer, (lease) => new Transaction().add(claimIx({ lease, investor: signer.publicKey })));
    },
    async releaseReserve(signer) {
      return send(signer, (lease) => new Transaction().add(releaseReserveIx({ lease })));
    },
  };
}
