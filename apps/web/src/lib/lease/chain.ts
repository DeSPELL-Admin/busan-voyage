// 체인 구현: lease_monitor 프로그램(DES-868 @busan-voyage/client)을 읽고 부른다.
// 키는 지갑 안에 있고, 여기서는 instruction을 만들어 지갑에 서명을 부탁한다(lib/solana/send.ts).
import {
  canReleaseReserve,
  claimableAmount,
  claimIx,
  dueTs,
  fetchInvestorRecord,
  fetchLeaseAsset,
  fetchPaymentRounds,
  getAssociatedTokenAddress,
  type LeaseAssetState,
  releaseReserveIx,
  reserveShare,
  SBL_DECIMALS,
  subscribeIx,
  TOKEN_PROGRAM_ID,
  USDC_DECIMALS,
} from "@busan-voyage/client";
import { type Connection, PublicKey, Transaction } from "@solana/web3.js";
import { signAndSend } from "../solana/send";
import { assetShip, sameVesselName, shipLabel } from "./catalog";
import { claimTxFor, createTxHistory } from "./history";
import type { LeaseSnapshot, LeaseSource, RoundInfo, TxSigner } from "./types";

const COMMITMENT = "confirmed" as const;
const DAY_SECS = 86_400;

function parseLease(address: string): PublicKey | null {
  try {
    return new PublicKey(address);
  } catch {
    return null;
  }
}

const share = (amount: bigint, mine: bigint, sold: bigint) => (sold > 0n ? (amount * mine) / sold : 0n);

/** 선박 경고는 선박마다 한 번만(load는 폴링마다 돈다) */
const warnedVessels = new Set<string>();
function vesselShip(imo: number, name: string) {
  const ship = assetShip(imo, name);
  const key = `${imo}:${name}`;
  if (warnedVessels.has(key)) return ship;
  const label = shipLabel(ship.shipCode);
  if (!label) {
    warnedVessels.add(key);
    console.warn(`[lease] 지도에 없는 선박: IMO ${imo}, 이름 "${name}". 지도 배와 잇지 않고 체인 값을 그대로 보인다(lib/lease/catalog.ts SHIPS).`);
  } else if (name.trim() && !sameVesselName(label, name)) {
    // IMO는 맞는데 이름이 다르다: IMO를 잘못 적었을 수 있다. 화면은 IMO대로 그 배로 잇는다
    warnedVessels.add(key);
    console.warn(`[lease] IMO ${imo}는 지도의 ${label.name}(${label.nameEn})인데 체인 이름은 "${name}"이다. IMO대로 ${label.name}로 잇는다.`);
  }
  return ship;
}

export function createChainSource(connection: Connection, leaseAddress: string): LeaseSource {
  const leaseKey = parseLease(leaseAddress);
  const txHistory = createTxHistory(connection, COMMITMENT);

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

  async function load(owner: PublicKey | null): Promise<LeaseSnapshot> {
    const lease = await readLease();
    const [rounds, record, usdc] = await Promise.all([
      fetchPaymentRounds(connection, lease.address, lease.nextRound, COMMITMENT),
      owner ? fetchInvestorRecord(connection, lease.address, owner, COMMITMENT) : Promise.resolve(null),
      owner ? usdcBalance(lease, owner) : Promise.resolve(0n),
    ]);

    // 거래 기록(링크)은 상태가 바뀐 때만 뒤에서 다시 찾고, 그동안은 찾아 둔 기록으로 그린다
    const ownerStr = owner?.toBase58() ?? null;
    const h = txHistory.read({
      key: `${ownerStr ?? "-"}:${lease.nextRound}:${record?.totalClaimed ?? "-"}:${lease.totalReserveReleased}`,
      owner: ownerStr,
      rounds,
      record: record ? { address: record.address, claimedThroughRound: record.claimedThroughRound } : null,
      reserve: lease.reserve,
      totalReserveReleased: lease.totalReserveReleased,
    });
    const myClaims = h.claims;

    const mine = record?.tokens ?? 0n;
    const sold = lease.tokensSold;
    const roundInfos: RoundInfo[] = rounds.map((r) => {
      const myPayout = share(r.toDividend, mine, sold);
      return {
        index: r.round + 1,
        dueAt: new Date(r.dueTs * 1000),
        paidAt: r.paidAt !== null ? new Date(r.paidAt * 1000) : null,
        status: r.status,
        deposited: r.amount,
        myPayout,
        myReserved: share(r.toReserve, mine, sold),
        claimed: !!record && r.round < record.claimedThroughRound,
        depositTx: h.deposit.get(r.round),
        claimTx: claimTxFor(r.round, myPayout, record?.claimedThroughRound ?? null, myClaims),
      };
    });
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
        ...vesselShip(lease.vesselImo, lease.vesselName),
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
      txHistory: { searching: h.searching, error: h.error },
      reserve: owner
        ? {
            myHeld: record ? reserveShare(lease, record) : 0n,
            myReleasedTotal: share(lease.totalReserveReleased, mine, sold),
            consecutiveNormal: lease.consecutiveNormal,
            releasable: canReleaseReserve(lease),
            releaseTx: h.release,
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
