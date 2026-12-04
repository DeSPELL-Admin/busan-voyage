// 서버 REST/WS 응답 타입 (DES-869). 웹과 서버가 같이 쓴다.
import type { CoverageBand } from "./coverage.js";

/** [경도, 위도] */
export type LonLat = [number, number];

/** 리플레이 한 줄 = AIS 위치 보고 하나 (data/ais-replay/README.md) */
export interface AisFix {
  /** 보고 시각, ISO 8601 UTC */
  t: string;
  /** 9자리 MMSI 문자열 */
  mmsi: string;
  lat: number;
  lon: number;
  /** 대지속력, 노트. 모르면 null */
  sog: number | null;
  /** 대지침로, 도(0~360). 모르면 null */
  cog: number | null;
}

/** 선박 한 척의 지금 상태 */
export interface ShipState {
  /** 서버 안 선박 id ("A", "B"). 지도 데모 데이터의 id와 같다 */
  id: string;
  name: string;
  code: string;
  imo: string;
  mmsi: string;
  from: string;
  to: string;
  lon: number;
  lat: number;
  sogKn: number | null;
  cogDeg: number | null;
  /** 이 위치의 시각(리플레이 시계), ISO 8601 UTC. 아직 출항 전이면 첫 위치 시각 */
  at: string;
  inEca: boolean;
  /** 들어가 있는 ECA id (data/zones.geojson의 properties.id). 밖이면 null */
  zoneId: string | null;
  zoneName: string | null;
  /** 지금 위치 기준 경제성 게이지(×). ECA 안이면 0. 알림 전용, 배당과 무관 */
  coverage: number;
  band: CoverageBand;
  /** 항적이 끝났으면 true (도착) */
  arrived: boolean;
}

export interface ReplayStatus {
  /** 리플레이 시계의 지금, ISO 8601 UTC */
  now: string;
  /** 리플레이 처음·끝 시각 */
  start: string;
  end: string;
  /** 배속. 1이면 실제 시간, 60이면 1초에 1분 */
  speed: number;
  /** 끝에 닿으면 처음부터 다시 도는지 */
  loop: boolean;
  /** 끝에 닿아 멈췄으면 true (loop가 false일 때만) */
  ended: boolean;
  /** 0~1, 처음에서 끝까지 진행 비율 */
  progress: number;
}

/** GET /api/ships */
export interface ShipsResponse {
  replay: ReplayStatus;
  ships: ShipState[];
}

export interface TrackPoint {
  t: string;
  lon: number;
  lat: number;
  inEca: boolean;
}

/** GET /api/ships/:id/track. 기본은 지금까지 지나온 점, ?range=all이면 리플레이 전체 */
export interface ShipTrackResponse {
  id: string;
  now: string;
  range: "past" | "all";
  points: TrackPoint[];
}

/** POST /api/replay 본문. 둘 다 빼면 상태만 돌려준다 */
export interface ReplayControlRequest {
  /** 0보다 크고 REPLAY_MAX_SPEED 이하 */
  speed?: number;
  /** true면 처음부터 다시 재생 */
  restart?: boolean;
  loop?: boolean;
}

/** data/zones.geojson 한 구역의 properties */
export interface ZoneProperties {
  id: string;
  name: string;
  openLoopScrubber: "forbidden" | "allowed";
  source: string;
}

export interface ZoneFeature {
  type: "Feature";
  properties: ZoneProperties;
  geometry:
    | { type: "Polygon"; coordinates: LonLat[][] }
    | { type: "MultiPolygon"; coordinates: LonLat[][][] };
}

/** GET /api/zones (GeoJSON FeatureCollection) */
export interface ZonesResponse {
  type: "FeatureCollection";
  features: ZoneFeature[];
}

/** WS /api/ws 로 서버가 보내는 메시지. 접속하면 snapshot 하나, 그 뒤 매 틱 ships */
export type WsServerMessage =
  | { type: "snapshot"; replay: ReplayStatus; ships: ShipState[] }
  | { type: "ships"; replay: ReplayStatus; ships: ShipState[] };
