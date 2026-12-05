// 리스 선박 설정. 이름·MMSI는 데모용 가짜다(실제 선박 아님). 연료·가격차·리스료는 지도 데모 값
// (apps/web/src/components/voyage/data.ts)과 같은 고정값이다. fuel-spread.csv는 아직 없다.
export interface ShipConfig {
  id: string;
  name: string;
  code: string;
  imo: string;
  /** 가짜 MMSI. 99로 시작하는 9자리라 실제 선박 번호와 겹치지 않게 했다 */
  mmsi: string;
  from: string;
  to: string;
  /** 샘플 항적을 만들 때 쓴 속력, 노트 */
  kn: number;
  /** 연료 소모 t/일 */
  fuelTonsPerDay: number;
  /** VLSFO − HSFO 가격차 $/t */
  fuelSpreadUsdPerTon: number;
  /** 일 리스료 $ */
  dailyLeaseUsd: number;
}

export const SHIPS: ShipConfig[] = [
  {
    id: "A", name: "해운대 스타", code: "SBL-A", imo: "IMO 9800001", mmsi: "990000001", from: "부산", to: "싱가포르",
    kn: 18.2, fuelTonsPerDay: 45, fuelSpreadUsdPerTon: 120, dailyLeaseUsd: 986,
  },
  {
    id: "B", name: "영도 파이오니어", code: "SBL-B", imo: "IMO 9800002", mmsi: "990000002", from: "부산", to: "상하이",
    kn: 15.4, fuelTonsPerDay: 22, fuelSpreadUsdPerTon: 120, dailyLeaseUsd: 986,
  },
];

/** 배속 상한. 100000이면 1초에 약 28시간 */
export const MAX_REPLAY_SPEED = 100_000;

export interface ReplayConfig {
  speed: number;
  loop: boolean;
  tickMs: number;
  maxSpeed: number;
}

export function replayConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ReplayConfig {
  const n = (v: string | undefined, d: number) => (v !== undefined && Number(v) > 0 ? Number(v) : d);
  return {
    speed: Math.min(n(env.REPLAY_SPEED, 60), MAX_REPLAY_SPEED),
    loop: env.REPLAY_LOOP !== "0",
    // WS 갱신은 100ms보다 잦게 하지 않는다
    tickMs: Math.max(n(env.REPLAY_TICK_MS, 1000), 100),
    maxSpeed: MAX_REPLAY_SPEED,
  };
}
