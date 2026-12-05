// aisstream.io 메시지 형식 (https://aisstream.io/documentation, 2026-12-04 확인).
// 공지: aisstream.io는 2026-12-31(UTC)에 종료된다.
import type { AisFix } from "@busan-voyage/shared";

export const AISSTREAM_URL = "wss://stream.aisstream.io/v0/stream";
export const AISSTREAM_KEY_ENV = "AISSTREAM_API_KEY";

/** [[남서 위도, 남서 경도], [북동 위도, 북동 경도]]. aisstream은 위도가 먼저다 */
export type LatLonBox = [[number, number], [number, number]];

/** 동아시아 데모 해역(부산~싱가포르). 지도 항로와 ECA 3곳을 덮는다 */
export const DEFAULT_BOXES: LatLonBox[] = [[[0, 100], [40, 132]]];

export interface AisstreamSubscription {
  APIKey: string;
  BoundingBoxes: LatLonBox[];
  FiltersShipMMSI?: string[];
  FilterMessageTypes: string[];
}

/** 접속 뒤 3초 안에 보내야 한다. MMSI 거르기는 200개까지 */
export function buildSubscription(apiKey: string, boxes: LatLonBox[], mmsi: string[] = []): AisstreamSubscription {
  if (mmsi.length > 200) throw new RangeError("FiltersShipMMSI는 200개까지");
  return {
    APIKey: apiKey,
    BoundingBoxes: boxes,
    ...(mmsi.length ? { FiltersShipMMSI: mmsi } : {}),
    FilterMessageTypes: ["PositionReport"],
  };
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * PositionReport 하나를 리플레이 한 줄로. 다른 메시지나 위치가 없는 보고는 null.
 * AIS의 「모름」 값(위도 91, 경도 181, 속력 102.3, 침로 360)은 버리거나 null로 둔다.
 * 시각은 MetaData.time_utc가 읽히면 그것, 아니면 받은 시각.
 */
export function positionReportToFix(msg: unknown, receivedAt: Date): AisFix | null {
  const m = msg as {
    MessageType?: unknown;
    MetaData?: { MMSI?: unknown; time_utc?: unknown };
    Message?: { PositionReport?: Record<string, unknown> };
  } | null;
  if (m?.MessageType !== "PositionReport") return null;
  const pr = m.Message?.PositionReport;
  if (!pr) return null;
  const id = pr.UserID ?? m.MetaData?.MMSI;
  // MMSI는 9자리. AIS UserID(30비트)는 10자리가 될 수 있어 그런 보고는 버린다
  if (!num(id) || !Number.isInteger(id) || id < 0 || id > 999_999_999) return null;
  const lat = pr.Latitude;
  const lon = pr.Longitude;
  if (!num(lat) || !num(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const sog = num(pr.Sog) && pr.Sog < 102.3 ? pr.Sog : null;
  const cog = num(pr.Cog) && pr.Cog < 360 ? pr.Cog : null;
  return { t: parseAisTime(m.MetaData?.time_utc) ?? receivedAt.toISOString(), mmsi: String(id).padStart(9, "0"), lat, lon, sog, cog };
}

/** "2022-12-29 18:22:32.318353 +0000 UTC" 같은 꼴도 읽는다 */
function parseAisTime(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?/.exec(v);
  if (!m) return null;
  const ms = m[3] ? m[3].slice(0, 4) : "";
  const d = new Date(`${m[1]}T${m[2]}${ms}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
