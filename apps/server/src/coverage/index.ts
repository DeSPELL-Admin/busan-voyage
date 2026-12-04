// 선박 위치 → 경제성 게이지. 알림 전용이며 배당 계산에는 쓰지 않는다(HANDOFF 5-1).
// 지금 위치 기준 순간값이다: ECA 안이면 스크러버 가동 0(→ 0×), 밖이면 종일 가동으로 본다.
import { coverage, coverageBand, type CoverageBand } from "@busan-voyage/shared";
import type { ShipConfig } from "../config.js";

export function shipGauge(ship: Pick<ShipConfig, "fuelTonsPerDay" | "fuelSpreadUsdPerTon" | "dailyLeaseUsd">, inEca: boolean): { coverage: number; band: CoverageBand } {
  const value = coverage({
    scrubberHoursRatio: inEca ? 0 : 1,
    fuelTonsPerDay: ship.fuelTonsPerDay,
    fuelSpreadUsdPerTon: ship.fuelSpreadUsdPerTon,
    annualLeaseUsd: ship.dailyLeaseUsd * 365,
  });
  return { coverage: Math.round(value * 1000) / 1000, band: coverageBand(value) };
}
