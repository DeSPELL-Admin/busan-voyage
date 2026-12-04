// ECA 안/밖 판정. data/zones.geojson의 폴리곤은 지도 프로토타입을 단순화한 것이다(가정, 실제 규정 경계 아님).
import { readFileSync } from "node:fs";
import type { LonLat, ZoneFeature, ZonesResponse } from "@busan-voyage/shared";

/** 짝홀 규칙(ray casting). 고리는 닫혀 있어도(첫 점 = 끝 점) 열려 있어도 된다. 경계 위의 점은 어느 쪽이든 될 수 있다. */
export function pointInRing(lon: number, lat: number, ring: readonly LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** GeoJSON 폴리곤: 첫 고리가 바깥, 나머지는 구멍 */
export function pointInPolygon(lon: number, lat: number, rings: readonly (readonly LonLat[])[]): boolean {
  const [outer, ...holes] = rings;
  if (!outer || !pointInRing(lon, lat, outer)) return false;
  return !holes.some((h) => pointInRing(lon, lat, h));
}

export function pointInZone(lon: number, lat: number, zone: ZoneFeature): boolean {
  const g = zone.geometry;
  if (g.type === "Polygon") return pointInPolygon(lon, lat, g.coordinates);
  return g.coordinates.some((poly) => pointInPolygon(lon, lat, poly));
}

/** 점이 들어 있는 첫 구역. 없으면 null */
export function findZone(zones: ZonesResponse, lon: number, lat: number): ZoneFeature | null {
  return zones.features.find((z) => pointInZone(lon, lat, z)) ?? null;
}

export function parseZones(json: unknown): ZonesResponse {
  const fc = json as Partial<ZonesResponse> | null;
  if (fc?.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
    throw new Error("zones: FeatureCollection이 아니다");
  }
  for (const f of fc.features) {
    const t = f?.geometry?.type;
    if (typeof f?.properties?.id !== "string" || (t !== "Polygon" && t !== "MultiPolygon")) {
      throw new Error(`zones: 구역 형식이 틀렸다 (${JSON.stringify(f?.properties?.id)})`);
    }
  }
  return fc as ZonesResponse;
}

export function loadZones(file: string): ZonesResponse {
  return parseZones(JSON.parse(readFileSync(file, "utf8")));
}
