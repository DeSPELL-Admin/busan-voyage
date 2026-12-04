// 가짜 구현: 프로그램이 없을 때 화면을 돌려 보는 용도. 거래를 보내지 않고 브라우저 메모리에서만 바뀐다.
// 화면은 kind === "demo"이면 「데모 모드」를 띄우고 탐색기 링크를 만들지 않는다.
// 규칙은 lease_monitor와 같게 흉내 낸다: 지분 = 내 SBL ÷ 팔린 SBL, claim은 받지 않은 회차를 모아 한 번에,
// 해제된 Reserve 몫도 claim으로 받는다. 단 청약 마감(첫 회차 기록 뒤)은 흉내 내지 않는다.
import type { PublicKey } from "@solana/web3.js";
import { applyBps } from "../money";
import { DEMO_ASSET } from "./catalog";
import type { LeaseSnapshot, LeaseSource, RoundInfo, TxResult } from "./types";

const U = 1_000_000n; // USDC 1개
const DAY = 86_400_000;
/** 다른 투자자가 이미 산 SBL 개수 */
const OTHERS_TOKENS = 30_000n;

interface DemoState {
  sbl: bigint;
  usdc: bigint;
  subscribed: bigint;
  /** 받아 간 회차 수(이 번호 앞 회차는 받음) */
  claimedThrough: number;
  totalClaimed: bigint;
  released: boolean;
  releasedClaimed: boolean;
}

/** 회차 판정 시나리오: 정상 → 지연 → 정상 → 정상, 다음 회차는 입금 전 */
const SCENARIO: { status: Exclude<RoundInfo["status"], "open">; deposited: bigint }[] = [
  { status: "normal", deposited: 30_000n * U },
  { status: "late", deposited: 30_000n * U },
  { status: "normal", deposited: 30_000n * U },
  { status: "normal", deposited: 30_000n * U },
];

const states = new Map<string, DemoState>();
const fresh = (): DemoState => ({
  sbl: 0n,
  usdc: 5_000n * U,
  subscribed: 0n,
  claimedThrough: 0,
  totalClaimed: 0n,
  released: false,
  releasedClaimed: false,
});
const stateOf = (owner: PublicKey) => {
  const k = owner.toBase58();
  let s = states.get(k);
  if (!s) states.set(k, (s = fresh()));
  return s;
};
const fakeSig = (): TxResult => ({ signature: `demo-${Math.random().toString(36).slice(2, 10)}` });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createDemoSource(): LeaseSource {
  const base = DEMO_ASSET;
  const t0 = Date.UTC(2026, 7, 31); // 1회차 마감 8/31

  function snapshot(owner: PublicKey | null): LeaseSnapshot {
    const s = owner ? stateOf(owner) : null;
    const mine = s?.sbl ?? 0n;
    const sold = OTHERS_TOKENS + mine;
    const share = (x: bigint) => (x * mine) / sold;
    const asset = { ...base, tokensSold: sold };
    let consecutive = 0;
    let reserveTotal = 0n;
    const rounds: RoundInfo[] = SCENARIO.map((r, i) => {
      const toReserve = r.status === "late" ? applyBps(r.deposited, asset.reserveBps) : 0n;
      const toDividend = r.deposited - toReserve;
      reserveTotal += toReserve;
      consecutive = r.status === "normal" ? consecutive + 1 : 0;
      const dueAt = new Date(t0 + i * 30 * DAY);
      return {
        index: i + 1,
        dueAt,
        paidAt: r.status === "missed" ? null : new Date(dueAt.getTime() + (r.status === "late" ? 9 : -1) * DAY),
        status: r.status,
        deposited: r.deposited,
        myPayout: share(toDividend),
        myReserved: share(toReserve),
        claimed: !!s && i < s.claimedThrough,
      };
    });
    rounds.push({
      index: SCENARIO.length + 1,
      dueAt: new Date(t0 + SCENARIO.length * 30 * DAY),
      paidAt: null,
      status: "open",
      deposited: 0n,
      myPayout: 0n,
      myReserved: 0n,
      claimed: false,
    });
    const myReserveTotal = share(reserveTotal);
    const unclaimedRounds = s ? rounds.filter((r, i) => r.status !== "open" && i >= s.claimedThrough).reduce((a, r) => a + r.myPayout, 0n) : 0n;
    const releasedOpen = s && s.released && !s.releasedClaimed ? myReserveTotal : 0n;
    return {
      asset,
      investor: s
        ? {
            registered: true,
            sblBalance: s.sbl,
            usdcBalance: s.usdc,
            subscribedTotal: s.subscribed,
            claimable: unclaimedRounds + releasedOpen,
            totalClaimed: s.totalClaimed,
          }
        : null,
      rounds,
      reserve: s
        ? {
            myHeld: s.released ? 0n : myReserveTotal,
            myReleasedTotal: s.released ? myReserveTotal : 0n,
            consecutiveNormal: consecutive,
            releasable: !s.released && reserveTotal > 0n && consecutive >= asset.releaseAfterNormal,
          }
        : null,
    };
  }

  return {
    kind: "demo",
    async load(owner) {
      await wait(150);
      return snapshot(owner);
    },
    async subscribe(signer, tokenAmount) {
      await wait(600);
      const s = stateOf(signer.publicKey);
      const cost = tokenAmount * base.pricePerToken;
      if (tokenAmount <= 0n) throw new Error("1개 이상 사야 해요");
      if (cost > s.usdc) throw new Error("USDC가 모자라요");
      s.usdc -= cost;
      s.subscribed += cost;
      s.sbl += tokenAmount;
      return fakeSig();
    },
    async claim(signer) {
      await wait(600);
      const s = stateOf(signer.publicKey);
      const snap = snapshot(signer.publicKey);
      const amount = snap.investor?.claimable ?? 0n;
      if (amount <= 0n) throw new Error("받을 배당이 없어요");
      s.claimedThrough = snap.rounds.filter((r) => r.status !== "open").length;
      if (s.released) s.releasedClaimed = true;
      s.usdc += amount;
      s.totalClaimed += amount;
      return fakeSig();
    },
    async releaseReserve(signer) {
      await wait(600);
      const s = stateOf(signer.publicKey);
      if (!snapshot(signer.publicKey).reserve?.releasable) throw new Error("아직 해제 조건이 아니에요");
      s.released = true;
      return fakeSig();
    },
  };
}
