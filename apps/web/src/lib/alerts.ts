// 알림 모달에 올릴 알림을 고른다. 두 갈래다.
//   경제성 알림: 서버 /api/ships의 ECA 진입·게이지 위험. 알림 전용이라 배당은 그대로다(HANDOFF 5-1).
//   입금 지연 알림: 온체인 회차 판정이 지연·미입금. 이때만 배당이 바뀐다(HANDOFF 5-2).
// 화면 글자를 만드는 데 필요한 사실만 담고, 문장은 AlertModal이 만든다.
// 다른 모듈을 값으로 import하지 않는다(node --test로 바로 돈다).

export type GaugeBand = "safe" | "caution" | "danger";

/** 서버 ShipState(packages/shared api.ts) 중 알림에 쓰는 칸 */
export interface ShipGaugeInput {
  id: string;
  inEca: boolean;
  zoneId: string | null;
  zoneName: string | null;
  coverage: number;
  band: GaugeBand;
}

export interface RoundInput {
  index: number;
  status: "normal" | "late" | "missed" | "open";
  dueAt: Date | null;
  paidAt: Date | null;
  myPayout: bigint;
  myReserved: bigint;
}

export type InvestorAlert =
  | { kind: "eca"; key: string; shipId: string; zoneName: string; coverage: number }
  | { kind: "gauge"; key: string; shipId: string; coverage: number }
  | { kind: "late"; key: string; round: number; daysLate: number | null; myPayout: bigint; myReserved: bigint }
  | { kind: "missed"; key: string; round: number };

/**
 * 경제성 알림. 같은 사건은 한 번만 띄운다(seen에 key가 있으면 건너뜀).
 * ECA 안이면 경제성이 0×라 위험 구간이기도 하지만 ECA 알림 하나로 묶는다.
 * 사건이 끝나면(ECA를 나오거나 위험을 벗어나면) 그 key를 seen에서 빼서 다음에 다시 울리게 한다.
 */
export function gaugeAlerts(ships: ShipGaugeInput[], watch: ReadonlySet<string>, seen: Set<string>): InvestorAlert[] {
  const out: InvestorAlert[] = [];
  for (const s of ships) {
    if (!watch.has(s.id)) continue;
    const ecaKey = `eca:${s.id}`;
    const dangerKey = `gauge:${s.id}`;
    if (s.inEca) {
      if (!seen.has(ecaKey)) {
        seen.add(ecaKey);
        out.push({ kind: "eca", key: ecaKey, shipId: s.id, zoneName: s.zoneName ?? "배출규제해역", coverage: s.coverage });
      }
      continue;
    }
    seen.delete(ecaKey);
    if (s.band === "danger") {
      if (!seen.has(dangerKey)) {
        seen.add(dangerKey);
        out.push({ kind: "gauge", key: dangerKey, shipId: s.id, coverage: s.coverage });
      }
    } else {
      seen.delete(dangerKey);
    }
  }
  return out;
}

/** 입금 지연·미입금 회차 알림. 회차마다 한 번(seen은 브라우저에 남긴다). */
export function depositAlerts(assetAddress: string, rounds: RoundInput[], seen: Set<string>): InvestorAlert[] {
  const out: InvestorAlert[] = [];
  for (const r of rounds) {
    if (r.status !== "late" && r.status !== "missed") continue;
    const key = `${r.status}:${assetAddress}:${r.index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (r.status === "late") {
      const daysLate = r.dueAt && r.paidAt ? Math.max(0, Math.floor((r.paidAt.getTime() - r.dueAt.getTime()) / 86_400_000)) : null;
      out.push({ kind: "late", key, round: r.index, daysLate, myPayout: r.myPayout, myReserved: r.myReserved });
    } else {
      out.push({ kind: "missed", key, round: r.index });
    }
  }
  return out;
}

/** 판정이 끝난 마지막 회차(입금 전 회차는 뺀다) */
export function lastSettledRound<T extends { status: RoundInput["status"] }>(rounds: T[]): T | null {
  for (let i = rounds.length - 1; i >= 0; i--) if (rounds[i]!.status !== "open") return rounds[i]!;
  return null;
}
