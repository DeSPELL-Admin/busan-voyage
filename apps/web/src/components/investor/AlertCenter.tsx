"use client";

// 알림을 모은다. 지도 화면에서도 뜨도록 루트에 깐다.
//   경제성 알림: 서버 /api/ships를 몇 초마다 읽어 내가 가진 배가 ECA에 들어가거나 게이지가 위험이면 모달로 띄운다.
//     읽은 선박 상태는 청약 화면의 「지금 선박 상태」도 같이 쓴다.
//   입금 지연 알림: 판정이 끝난 마지막 회차가 지연·미입금이면 투자자 화면 맨 위 띠(DepositNotice)로 알린다.
//     모달은 띠의 「자세히」를 눌렀을 때만 연다. 띠의 ×나 모달 닫기로 닫으면 회차마다 브라우저에 기억한다.
import { useWallet } from "@solana/wallet-adapter-react";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { depositAlerts, gaugeAlerts, lastSettledRound, type InvestorAlert, type ShipGaugeInput } from "@/lib/alerts";
import { DEMO_ASSET, shipLabel } from "@/lib/lease/catalog";
import { NoticeBar } from "@/components/bv/NoticeBar";
import { AlertBody, alertHeadline } from "./AlertModal";
import { Dialog } from "./Dialog";
import { useLease } from "./LeaseProvider";

const SHIPS_POLL_MS = 3000;
const SHIPS_MAX_BACKOFF_MS = 60_000;

/** 서버 ShipState(packages/shared api.ts) 중 화면에 쓰는 칸 */
export interface ShipStatus extends ShipGaugeInput {
  sogKn: number | null;
  from: string | null;
  to: string | null;
  arrived: boolean;
}

interface AlertCtx {
  /** 이미 지난 알림을 다시 띄운다(배당 화면의 「왜 보관됐나요?」) */
  show(alert: InvestorAlert): void;
  /** 서버에서 마지막으로 읽은 선박 상태. 아직 못 읽었으면 null */
  ships: ShipStatus[] | null;
  /** 마지막 읽기가 실패했는지 */
  shipsDown: boolean;
  /** 띠로 알릴 입금 지연·미입금 알림(모달로 연 동안은 null) */
  deposit: InvestorAlert | null;
  /** 띠를 닫는다(그 회차는 다시 알리지 않음) */
  dismissDeposit(): void;
}
const Ctx = createContext<AlertCtx>({ show() {}, ships: null, shipsDown: false, deposit: null, dismissDeposit() {} });
export const useAlerts = () => useContext(Ctx);

type StoreKind = "localStorage" | "sessionStorage";
/** 저장소를 꺼내는 것부터 막힐 수 있다(사이트 데이터 차단이면 window.localStorage getter가 SecurityError). 모두 try 안에서 */
function loadSet(kind: StoreKind, key: string): Set<string> {
  try {
    const v = JSON.parse(window[kind].getItem(key) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
function saveSet(kind: StoreKind, key: string, set: Set<string>) {
  try {
    window[kind].setItem(key, JSON.stringify([...set]));
  } catch {
    // 저장이 막히면 이번 탭에서만 기억한다
  }
}

// 닫은 입금 알림 key. 브라우저에 남기고(저장이 막히면 이 탭 메모리에만), 바뀌면 구독자에게 알린다.
const EMPTY: ReadonlySet<string> = new Set();
const dismissedCache = new Map<string, ReadonlySet<string>>();
const dismissedListeners = new Set<() => void>();
const subscribeDismissed = (fn: () => void) => {
  dismissedListeners.add(fn);
  return () => {
    dismissedListeners.delete(fn);
  };
};
function dismissedOf(storeKey: string): ReadonlySet<string> {
  let s = dismissedCache.get(storeKey);
  if (!s) dismissedCache.set(storeKey, (s = loadSet("localStorage", storeKey)));
  return s;
}
function addDismissed(storeKey: string, key: string) {
  const next = new Set(dismissedOf(storeKey));
  next.add(key);
  dismissedCache.set(storeKey, next);
  saveSet("localStorage", storeKey, next);
  dismissedListeners.forEach((l) => l());
}

/** 다른 서비스가 준 값이라 알림에 쓰는 칸만 골라 확인한다 */
function readShips(body: unknown): ShipStatus[] {
  const ships = (body as { ships?: unknown })?.ships;
  if (!Array.isArray(ships)) return [];
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return ships.flatMap((s): ShipStatus[] => {
    if (!s || typeof s !== "object") return [];
    const o = s as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.inEca !== "boolean" || typeof o.coverage !== "number") return [];
    const band = o.band === "safe" || o.band === "caution" || o.band === "danger" ? o.band : "safe";
    return [
      {
        id: o.id,
        inEca: o.inEca,
        zoneId: str(o.zoneId),
        zoneName: str(o.zoneName),
        coverage: o.coverage,
        band,
        sogKn: typeof o.sogKn === "number" ? o.sogKn : null,
        from: str(o.from),
        to: str(o.to),
        arrived: o.arrived === true,
      },
    ];
  });
}

export function AlertCenter({ children }: { children: ReactNode }) {
  const { snap } = useLease();
  const { publicKey } = useWallet();
  const owner = publicKey?.toBase58() ?? null;
  // 지갑을 바꾸면 옛 지갑 알림은 보이지 않게 owner를 같이 둔다
  const [queue, setQueue] = useState<{ owner: string | null; alert: InvestorAlert }[]>([]);
  const titleId = useId();

  const push = useCallback(
    (who: string | null, items: InvestorAlert[]) => {
      if (!items.length) return;
      setQueue((q) => [...q, ...items.filter((a) => !q.some((x) => x.owner === who && x.alert.key === a.key)).map((alert) => ({ owner: who, alert }))]);
    },
    [],
  );

  const [ships, setShips] = useState<ShipStatus[] | null>(null);
  const [shipsDown, setShipsDown] = useState(false);
  const holder = !!snap?.investor && snap.investor.sblBalance > 0n;
  // 내가 가진 배만 경제성 알림을 띄운다. 지도에 없는 선박이면 지도 배의 알림을 띄우지 않는다(DES-935)
  const watchId = holder && owner && snap ? (shipLabel(snap.asset.shipCode)?.mapId ?? null) : null;

  // 선박 상태 읽기 + 경제성 알림
  useEffect(() => {
    const storeKey = watchId ? `bv.alerts.gauge.${owner}` : null;
    const seen = storeKey ? loadSet("sessionStorage", storeKey) : new Set<string>();
    const watch = new Set(watchId ? [watchId] : []);
    const ctrl = new AbortController();
    let alive = true;
    let delay = SHIPS_POLL_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch("/api/ships", { cache: "no-store", signal: ctrl.signal });
          if (!res.ok) throw new Error(`ships ${res.status}`);
          const list = readShips(await res.json());
          if (!alive) return;
          setShips(list);
          setShipsDown(false);
          if (storeKey) {
            const found = gaugeAlerts(list, watch, seen);
            saveSet("sessionStorage", storeKey, seen);
            push(owner, found);
          }
          delay = SHIPS_POLL_MS;
        } catch {
          if (!alive) return;
          setShipsDown(true);
          // 서버가 꺼져 있으면 점점 드물게 다시 본다
          delay = Math.min(delay * 2, SHIPS_MAX_BACKOFF_MS);
        }
      }
      if (alive) timer = setTimeout(tick, delay);
    };
    void tick();
    return () => {
      alive = false;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [watchId, owner, push]);

  // 입금 지연 알림: 판정이 끝난 마지막 회차가 지연·미입금이고 아직 닫지 않았으면 띄운다(상태로 쌓지 않고 끌어낸다)
  const depositKey = owner ? `bv.alerts.deposit.${owner}` : null;
  const dismissed = useSyncExternalStore(
    subscribeDismissed,
    () => (depositKey ? dismissedOf(depositKey) : EMPTY),
    () => EMPTY,
  );
  const lastRound = snap ? lastSettledRound(snap.rounds) : null;
  const depositAlert =
    owner && snap && lastRound && (holder || lastRound.myPayout + lastRound.myReserved > 0n)
      ? (depositAlerts(snap.asset.address, [lastRound], new Set(dismissed))[0] ?? null)
      : null;

  const mine = queue.filter((x) => x.owner === owner);
  const current = mine[0]?.alert ?? null;
  const deposit = depositAlert && !mine.some((x) => x.alert.key === depositAlert.key) ? depositAlert : null;
  const depositKeyOf = deposit?.key ?? null;
  const dismissDeposit = useCallback(() => {
    if (depositKey && depositKeyOf) addDismissed(depositKey, depositKeyOf);
  }, [depositKey, depositKeyOf]);
  const dismiss = useCallback(() => {
    if (!current) return;
    // 입금 알림은 「왜 보관됐나요?」로 다시 띄운 것이든 저절로 뜬 것이든 닫으면 기억한다
    if ((current.kind === "late" || current.kind === "missed") && depositKey) addDismissed(depositKey, current.key);
    setQueue((q) => q.filter((x) => !(x.owner === owner && x.alert.key === current.key)));
  }, [current, depositKey, owner]);
  const ctx = useMemo<AlertCtx>(
    () => ({
      show: (alert) => setQueue((q) => [{ owner, alert }, ...q.filter((x) => !(x.owner === owner && x.alert.key === alert.key))]),
      ships,
      shipsDown,
      deposit,
      dismissDeposit,
    }),
    // deposit은 렌더마다 새 객체라 key로만 비교한다(배 폴링마다 소비자가 다시 그려지지 않게)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [owner, ships, shipsDown, depositKeyOf, dismissDeposit],
  );

  return (
    <Ctx.Provider value={ctx}>
      {children}
      <Dialog open={current !== null} onClose={dismiss} labelledBy={titleId} className="max-w-[min(36rem,calc(100vw-24px))]">
        {current ? <AlertBody key={current.key} alert={current} asset={snap?.asset ?? DEMO_ASSET} titleId={titleId} onClose={dismiss} /> : null}
      </Dialog>
    </Ctx.Provider>
  );
}

/** 투자자 화면 맨 위 띠: 입금 지연·미입금. 「자세히」를 누르면 그때 모달을 연다(참고: Drift 맨 위 알림 띠) */
export function DepositNotice() {
  const { deposit, show, dismissDeposit } = useAlerts();
  if (!deposit) return null;
  return (
    <NoticeBar
      tone={deposit.kind === "missed" ? "danger" : "warning"}
      onMore={() => show(deposit)}
      onDismiss={dismissDeposit}
      data-testid="deposit-notice"
      data-alert-kind={deposit.kind}
    >
      {alertHeadline(deposit)}
    </NoticeBar>
  );
}
