// 지도 패널·함대 목록의 「내 보유」를 무엇으로 채울지 고른다(DES-940).
// 데모 모드는 배마다 고정된 샘플(components/voyage/data.ts SHIP_SAMPLES)을 그대로 보이고,
// 체인 모드는 연결한 지갑의 실제 SBL 보유를 리스 계정의 선박(IMO)으로 찾은 지도 배에만 붙인다. 샘플 숫자는 섞지 않는다.
// node --test로 바로 돌도록 상대 import는 .ts까지 적는다.
import { DEMO_KRW_PER_USDC, formatAmount, usdcUnitsToKrw } from "../money.ts";
import { shipLabel } from "./catalog.ts";
import type { LeaseSnapshot } from "./types.ts";

/** 내 몫 = 금액 × 내 개수 ÷ 팔린 개수(내림). 배당 화면의 회차별 내 배당(chain.ts)과 같은 식 */
export const shareOf = (amount: bigint, mine: bigint, sold: bigint): bigint => (sold > 0n ? (amount * mine) / sold : 0n);

const dateFmt = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Seoul" });
/** 화면 날짜(한국 시각). 없으면 「—」 */
export const fmtDate = (d: Date | null) => (d ? dateFmt.format(d) : "—");

const n0 = new Intl.NumberFormat("ko-KR");

export interface Held {
  /** 가진 SBL 개수 */
  tokens: bigint;
  /** 다음 회차 마감일. 남은 회차가 없으면 null */
  nextDue: Date | null;
  /** 다음 회차 마감일이 지났는데 운영자가 아직 입금을 기록하지 않았다 */
  nextDuePassed: boolean;
  /** 직전에 입금된 회차 리스료의 내 몫(USDC 최소 단위). 아직 입금된 회차가 없으면 null */
  estUsdc: bigint | null;
  usdcDecimals: number;
}

/** 지도 전체에 한 번 계산해 넘기는 보유 상태 */
export type MapHoldings =
  | { mode: "demo" }
  | {
      mode: "chain";
      /** 리스 계정의 선박이 지도 배면 그 배 id(A·B). 아직 못 읽었거나 지도에 없는 선박(DES-935)이면 null */
      leaseMapId: string | null;
      /** 리스가 아직 청약을 받는지. 첫 회차를 기록하면 닫힌다(못 읽었으면 false) */
      subscriptionOpen: boolean;
      /** none: 지갑 없음 · reading: 지갑 값 읽는 중 · error: 읽지 못함 · ready: 읽음 */
      wallet: "none" | "reading" | "error" | "ready";
      /** ready이고 SBL이 1개 이상일 때만 */
      held: Held | null;
    };

/** LeaseProvider·지갑 값에서 지도 보유 상태를 만든다. snap은 지금 지갑으로 읽은 상태다(지갑이 바뀌면 다시 읽을 때까지 null) */
export function mapHoldings(input: {
  kind: "demo" | "chain";
  connected: boolean;
  snap: LeaseSnapshot | null;
  loadError: string | null;
  /** 다음 회차 마감이 지났는지 잴 지금 시각(시험이 고정한다) */
  now?: Date;
}): MapHoldings {
  if (input.kind === "demo") return { mode: "demo" };
  const { snap } = input;
  const leaseMapId = snap ? (shipLabel(snap.asset.shipCode)?.mapId ?? null) : null;
  const base = { mode: "chain" as const, leaseMapId, subscriptionOpen: snap?.asset.subscriptionOpen ?? false };
  if (!input.connected) return { ...base, wallet: "none", held: null };
  if (!snap || !snap.investor) return { ...base, wallet: input.loadError ? "error" : "reading", held: null };
  const tokens = snap.investor.sblBalance;
  if (tokens <= 0n) return { ...base, wallet: "ready", held: null };
  const next = snap.rounds.find((r) => r.status === "open");
  const paid = snap.rounds.filter((r) => (r.status === "normal" || r.status === "late") && r.deposited > 0n).at(-1);
  return {
    ...base,
    wallet: "ready",
    held: {
      tokens,
      nextDue: next?.dueAt ?? null,
      nextDuePassed: next?.dueAt ? next.dueAt.getTime() < (input.now ?? new Date()).getTime() : false,
      estUsdc: paid ? shareOf(paid.deposited, tokens, snap.asset.tokensSold) : null,
      usdcDecimals: snap.asset.usdcDecimals,
    },
  };
}

/** 데모 샘플(서버가 주지 않는 값) 중 보유 칸에 쓰는 것 */
export interface HoldSample {
  hold: number;
  est: number;
}

/** 선택 선박 패널의 「내 보유」 칸. null이면 칸을 그리지 않는다 */
export interface MineView {
  /** 칸 머리(「내 보유 · SBL-B」) */
  sub: string;
  /** 큰 숫자(「3,000 토큰」·「보유 없음」). null이면 큰 글자 없이 line만 */
  big: string | null;
  /** 큰 숫자 아래 줄들(다음 배당일, 예상 배당, 안내) */
  lines: string[];
  /** 아래 작은 회색 글 */
  note: string | null;
  /** 지갑 연결 단추를 보일지 */
  connect: boolean;
}

export interface PanelHolding {
  mine: MineView | null;
  /** 청약 단추 글자. null이면 단추를 감춘다(이 배는 청약할 리스가 아니다) */
  subscribe: string | null;
}

const NOTE_PAID = "배당은 선사의 실제 리스료 입금 기준이에요.";

/**
 * 배 하나(지도 id·코드)의 패널 보유 칸과 청약 단추.
 * 체인 모드: 리스 배에만 지갑의 실제 보유를 붙이고, 다른 배는 「보유 없음」, 지갑이 없으면 연결 안내. 샘플 숫자는 보이지 않는다.
 */
export function shipHolding(h: MapHoldings, ship: { mapId: string; code: string }, sample: HoldSample | null): PanelHolding {
  if (h.mode === "demo") {
    return {
      mine: sample
        ? { sub: `내 보유 · ${ship.code}`, big: `${n0.format(sample.hold)} 토큰`, lines: [`다음 배당 12/31 · 예상 ₩${n0.format(sample.est)}`], note: NOTE_PAID, connect: false }
        : null,
      subscribe: "추가 청약",
    };
  }
  const isLease = h.leaseMapId !== null && h.leaseMapId === ship.mapId;
  const held = isLease ? h.held : null;
  // 청약이 닫힌 리스(첫 회차 기록 뒤)는 청약 화면이 결제를 막으니 단추를 감춘다
  const subscribe = isLease && h.subscriptionOpen ? (held ? "추가 청약" : "청약하기") : null;
  const sub = `내 보유 · ${ship.code}`;
  if (h.wallet === "none") return { mine: { sub: "내 보유", big: null, lines: ["지갑을 연결하면 내 보유가 보여요"], note: null, connect: true }, subscribe };
  if (h.wallet === "reading") return { mine: { sub: "내 보유", big: null, lines: ["체인에서 읽는 중…"], note: null, connect: false }, subscribe };
  if (h.wallet === "error") return { mine: { sub: "내 보유", big: null, lines: ["보유를 읽지 못했어요. 잠시 뒤 다시 읽어요."], note: null, connect: false }, subscribe };
  if (!held) {
    return {
      mine: { sub, big: "보유 없음", lines: isLease ? [h.subscriptionOpen ? "청약하면 다음 회차부터 배당이 생겨요." : "청약이 마감된 리스예요."] : [], note: null, connect: false },
      subscribe,
    };
  }
  // 예상 줄이 실제로 보일 때만 예상을 설명한다
  const note = held.nextDue && held.estUsdc !== null ? NOTE_EST : NOTE_PAID;
  return { mine: { sub, big: `${n0.format(held.tokens)} 토큰`, lines: heldLines(held), note, connect: false }, subscribe };
}

const NOTE_EST = "예상은 직전 회차 리스료 입금을 내 지분만큼 나눈 값이에요. 배당은 실제 입금으로 정해져요.";

function heldLines(held: Held): string[] {
  if (!held.nextDue) return ["남은 배당 회차가 없어요"];
  const est =
    held.estUsdc !== null
      ? `예상 ${formatAmount(held.estUsdc, held.usdcDecimals)} USDC (≈ ₩${n0.format(usdcUnitsToKrw(held.estUsdc, DEMO_KRW_PER_USDC, held.usdcDecimals))})`
      : "예상은 첫 리스료 입금 뒤 보여요";
  // 마감이 지났는데 아직 기록되지 않은 회차를 앞으로 올 배당처럼 보이지 않는다
  const due = held.nextDuePassed ? `배당 입금 대기 · ${fmtDate(held.nextDue)} 마감` : `다음 배당 ${fmtDate(held.nextDue)}`;
  return [due, est];
}

/** 함대 목록 카드의 보유 표시. 체인 모드에서 실제 보유가 있는 배에만(데모 모드는 지금처럼 표시 없음) */
export function fleetMark(h: MapHoldings, mapId: string): string | null {
  if (h.mode !== "chain" || !h.held || h.leaseMapId !== mapId) return null;
  return `내 보유 ${n0.format(h.held.tokens)}`;
}

/** 함대 목록 아래 안내 한 줄 */
export function fleetNote(h: MapHoldings): string {
  if (h.mode === "demo") return "보유·배당은 데모용 샘플이에요.";
  if (h.wallet === "none") return "지갑을 연결하면 내 보유가 보여요.";
  return "내 보유는 연결한 지갑의 체인 값이에요.";
}
