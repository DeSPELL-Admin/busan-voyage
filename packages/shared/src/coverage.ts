// 스크러버 경제성 게이지 (HANDOFF 5-1). 알림 전용이며 배당 계산에는 쓰지 않는다.
//   Coverage = h_d × fuel(t/일) × (VLSFO − HSFO, $/t) ÷ 일 리스료($)

export type CoverageBand = "safe" | "caution" | "danger";

export interface CoverageInput {
  /** 그날 스크러버를 가동한 시간 비율 0~1. ECA 안에서는 0. */
  scrubberHoursRatio: number;
  /** 연료 소모량, t/일 */
  fuelTonsPerDay: number;
  /** VLSFO − HSFO 가격차, $/t */
  fuelSpreadUsdPerTon: number;
  /** 연 리스료, $ */
  annualLeaseUsd: number;
}

export const COVERAGE_SAFE_MIN = 2.0;
export const COVERAGE_CAUTION_MIN = 1.0;

export function coverage(input: CoverageInput): number {
  const { scrubberHoursRatio, fuelTonsPerDay, fuelSpreadUsdPerTon, annualLeaseUsd } = input;
  if (!(annualLeaseUsd > 0)) throw new RangeError("annualLeaseUsd must be > 0");
  const ratio = Math.min(1, Math.max(0, scrubberHoursRatio));
  return (ratio * fuelTonsPerDay * fuelSpreadUsdPerTon) / (annualLeaseUsd / 365);
}

export function coverageBand(value: number): CoverageBand {
  if (value >= COVERAGE_SAFE_MIN) return "safe";
  if (value >= COVERAGE_CAUTION_MIN) return "caution";
  return "danger";
}
