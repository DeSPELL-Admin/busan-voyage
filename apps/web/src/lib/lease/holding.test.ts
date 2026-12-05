import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_ASSET } from "./catalog.ts";
import { fleetMark, fleetNote, mapHoldings as mapHoldingsAt, shipHolding, shareOf } from "./holding.ts";
import type { AssetInfo, LeaseSnapshot, RoundInfo } from "./types.ts";

const USDC = 1_000_000n;
const A = { mapId: "A", code: "SBL-A" };
const B = { mapId: "B", code: "SBL-B" };
const SAMPLE_A = { hold: 1200, est: 38400 };
const SAMPLE_B = { hold: 800, est: 25600 };
const SAMPLE_DIGITS = /1,200|800|38,400|25,600/;
/** 시험의 지금 시각. 2회차 마감(12/31) 전 */
const NOW = new Date("2026-12-06T00:00:00Z");
const mapHoldings = (input: Omit<Parameters<typeof mapHoldingsAt>[0], "now">, now = NOW) => mapHoldingsAt({ ...input, now });

function round(index: number, status: RoundInfo["status"], deposited: bigint, due: string): RoundInfo {
  return { index, dueAt: new Date(due), paidAt: null, status, deposited, myPayout: 0n, myReserved: 0n, claimed: false };
}

/** 영도 파이오니어(IMO 9800002, 지도 B) 리스. 팔린 10,000개 중 mine개, 1회차 30,000 USDC 입금, 2회차 열림 */
function snap(mine: bigint | null, asset: Partial<AssetInfo> = {}, rounds?: RoundInfo[]): LeaseSnapshot {
  return {
    asset: { ...DEMO_ASSET, tokensSold: 10_000n, ...asset },
    investor:
      mine === null ? null : { registered: true, sblBalance: mine, usdcBalance: 0n, subscribedTotal: mine * USDC, claimable: 0n, totalClaimed: 0n },
    rounds: rounds ?? [round(1, "normal", 30_000n * USDC, "2026-11-01T00:00:00Z"), round(2, "open", 0n, "2026-12-31T00:00:00Z")],
    reserve: null,
  };
}

test("체인 + 지갑 + 보유: 리스 배에 실제 개수·다음 배당일·예상 배당, 샘플 숫자 없음", () => {
  const h = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n), loadError: null });
  assert.deepEqual(h, {
    mode: "chain",
    leaseMapId: "B",
    subscriptionOpen: true,
    wallet: "ready",
    held: { tokens: 3_000n, nextDue: new Date("2026-12-31T00:00:00Z"), nextDuePassed: false, estUsdc: 9_000n * USDC, usdcDecimals: 6 },
  });
  const p = shipHolding(h, B, SAMPLE_B);
  assert.equal(p.mine?.big, "3,000 토큰");
  assert.equal(p.mine?.sub, "내 보유 · SBL-B");
  // 30,000 USDC × 3,000 / 10,000 = 9,000 USDC, 데모 환율 1,400원
  assert.deepEqual(p.mine?.lines, ["다음 배당 2026년 12월 31일", "예상 9,000 USDC (≈ ₩12,600,000)"]);
  assert.equal(p.mine?.connect, false);
  assert.equal(p.subscribe, "추가 청약");
  assert.doesNotMatch(JSON.stringify(p), SAMPLE_DIGITS);
  assert.equal(fleetMark(h, "B"), "내 보유 3,000");
  assert.equal(fleetNote(h), "내 보유는 연결한 지갑의 체인 값이에요.");
});

test("체인 + 지갑 + 보유: 다른 배는 「보유 없음」이고 청약 단추를 감춘다", () => {
  const h = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n), loadError: null });
  const p = shipHolding(h, A, SAMPLE_A);
  assert.equal(p.mine?.big, "보유 없음");
  assert.deepEqual(p.mine?.lines, []);
  assert.equal(p.subscribe, null);
  assert.doesNotMatch(JSON.stringify(p), SAMPLE_DIGITS);
  assert.equal(fleetMark(h, "A"), null);
});

test("체인 + 지갑 + 보유 없음: 어느 배든 「보유 없음」, 리스 배는 「청약하기」", () => {
  const h = mapHoldings({ kind: "chain", connected: true, snap: snap(0n), loadError: null });
  assert.equal(h.mode === "chain" && h.held, null);
  const b = shipHolding(h, B, SAMPLE_B);
  assert.equal(b.mine?.big, "보유 없음");
  assert.deepEqual(b.mine?.lines, ["청약하면 다음 회차부터 배당이 생겨요."]);
  assert.equal(b.subscribe, "청약하기");
  assert.equal(shipHolding(h, A, SAMPLE_A).mine?.big, "보유 없음");
  assert.equal(fleetMark(h, "B"), null);
});

test("체인 + 지갑 없음: 연결 안내와 연결 단추, 샘플 숫자 없음", () => {
  const h = mapHoldings({ kind: "chain", connected: false, snap: snap(null), loadError: null });
  for (const [ship, sample] of [[A, SAMPLE_A], [B, SAMPLE_B]] as const) {
    const p = shipHolding(h, ship, sample);
    assert.deepEqual(p.mine, { sub: "내 보유", big: null, lines: ["지갑을 연결하면 내 보유가 보여요"], note: null, connect: true });
    assert.doesNotMatch(JSON.stringify(p), SAMPLE_DIGITS);
  }
  assert.equal(shipHolding(h, B, SAMPLE_B).subscribe, "청약하기");
  assert.equal(shipHolding(h, A, SAMPLE_A).subscribe, null);
  assert.equal(fleetNote(h), "지갑을 연결하면 내 보유가 보여요.");
  assert.equal(fleetMark(h, "B"), null);
});

test("체인 + 지갑, 아직 못 읽음·읽기 실패: 숫자 없이 상태 한 줄", () => {
  const reading = shipHolding(mapHoldings({ kind: "chain", connected: true, snap: null, loadError: null }), B, SAMPLE_B);
  assert.deepEqual(reading.mine?.lines, ["체인에서 읽는 중…"]);
  assert.equal(reading.mine?.big, null);
  // 리스를 아직 모르면 어느 배가 청약 대상인지 모르니 단추를 감춘다
  assert.equal(reading.subscribe, null);
  const failed = shipHolding(mapHoldings({ kind: "chain", connected: true, snap: null, loadError: "RPC 오류" }), B, SAMPLE_B);
  assert.deepEqual(failed.mine?.lines, ["보유를 읽지 못했어요. 잠시 뒤 다시 읽어요."]);
  assert.doesNotMatch(JSON.stringify([reading, failed]), SAMPLE_DIGITS);
});

test("데모 모드: 지금처럼 샘플 숫자와 「데모용 샘플」 안내", () => {
  for (const connected of [false, true]) {
    const h = mapHoldings({ kind: "demo", connected, snap: snap(connected ? 3_000n : null), loadError: null });
    assert.deepEqual(h, { mode: "demo" });
    assert.deepEqual(shipHolding(h, A, SAMPLE_A), {
      mine: { sub: "내 보유 · SBL-A", big: "1,200 토큰", lines: ["다음 배당 12/31 · 예상 ₩38,400"], note: "배당은 선사의 실제 리스료 입금 기준이에요.", connect: false },
      subscribe: "추가 청약",
    });
    assert.equal(shipHolding(h, B, SAMPLE_B).mine?.big, "800 토큰");
    assert.equal(fleetNote(h), "보유·배당은 데모용 샘플이에요.");
    assert.equal(fleetMark(h, "A"), null);
  }
});

test("리스가 지도에 없는 선박(DES-935)이면 어느 배에도 보유를 붙이지 않는다", () => {
  const h = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n, { shipCode: null, shipName: "Haeundae Star", shipImo: 9_876_543 }), loadError: null });
  assert.equal(h.mode === "chain" && h.leaseMapId, null);
  for (const [ship, sample] of [[A, SAMPLE_A], [B, SAMPLE_B]] as const) {
    const p = shipHolding(h, ship, sample);
    assert.equal(p.mine?.big, "보유 없음");
    assert.equal(p.subscribe, null);
    assert.equal(fleetMark(h, ship.mapId), null);
  }
});

test("예상 배당: 입금된 회차가 없으면 숫자 대신 안내, 남은 회차가 없으면 그렇게", () => {
  const before = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n, {}, [round(1, "open", 0n, "2026-12-31T00:00:00Z")]), loadError: null });
  assert.deepEqual(shipHolding(before, B, null).mine?.lines, ["다음 배당 2026년 12월 31일", "예상은 첫 리스료 입금 뒤 보여요"]);
  // 미입금 회차는 건너뛰고 마지막으로 입금된 회차로 잰다
  const missed = mapHoldings({
    kind: "chain",
    connected: true,
    snap: snap(3_000n, {}, [
      round(1, "late", 20_000n * USDC, "2026-10-01T00:00:00Z"),
      round(2, "missed", 0n, "2026-11-01T00:00:00Z"),
      round(3, "open", 0n, "2026-12-01T00:00:00Z"),
    ]),
    loadError: null,
  });
  assert.equal(missed.mode === "chain" && missed.held?.estUsdc, 6_000n * USDC);
  const ended = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n, {}, [round(1, "normal", 30_000n * USDC, "2026-11-01T00:00:00Z")]), loadError: null });
  assert.deepEqual(shipHolding(ended, B, null).mine?.lines, ["남은 배당 회차가 없어요"]);
  // 예상 줄이 없으면 예상을 설명하지 않는다
  assert.equal(shipHolding(ended, B, null).mine?.note, "배당은 선사의 실제 리스료 입금 기준이에요.");
});

test("다음 회차 마감이 지났는데 기록 전이면 앞으로 올 배당처럼 보이지 않는다", () => {
  const h = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n), loadError: null }, new Date("2027-01-05T00:00:00Z"));
  assert.deepEqual(shipHolding(h, B, null).mine?.lines, ["배당 입금 대기 · 2026년 12월 31일 마감", "예상 9,000 USDC (≈ ₩12,600,000)"]);
});

test("청약이 마감된 리스: 청약 단추를 감추고, 보유가 없으면 마감 안내", () => {
  const held = mapHoldings({ kind: "chain", connected: true, snap: snap(3_000n, { subscriptionOpen: false }), loadError: null });
  assert.equal(shipHolding(held, B, null).subscribe, null);
  assert.equal(shipHolding(held, B, null).mine?.big, "3,000 토큰");
  const none = mapHoldings({ kind: "chain", connected: true, snap: snap(0n, { subscriptionOpen: false }), loadError: null });
  assert.deepEqual(shipHolding(none, B, null).mine?.lines, ["청약이 마감된 리스예요."]);
  assert.equal(shipHolding(none, B, null).subscribe, null);
  const noWallet = mapHoldings({ kind: "chain", connected: false, snap: snap(null, { subscriptionOpen: false }), loadError: null });
  assert.equal(shipHolding(noWallet, B, null).subscribe, null);
});

test("예상 배당의 원화는 그 USDC의 소수 자릿수로 바꾼다", () => {
  // 소수 2자리 USDC: 30,000.00 USDC 입금 × 30% = 9,000.00 USDC ≈ ₩12,600,000
  const h = mapHoldings({
    kind: "chain",
    connected: true,
    snap: snap(3_000n, { usdcDecimals: 2 }, [round(1, "normal", 3_000_000n, "2026-11-01T00:00:00Z"), round(2, "open", 0n, "2026-12-31T00:00:00Z")]),
    loadError: null,
  });
  assert.deepEqual(shipHolding(h, B, null).mine?.lines[1], "예상 9,000 USDC (≈ ₩12,600,000)");
});

test("shareOf: 팔린 개수가 0이면 0, 내림", () => {
  assert.equal(shareOf(100n, 1n, 0n), 0n);
  assert.equal(shareOf(100n, 1n, 3n), 33n);
});
