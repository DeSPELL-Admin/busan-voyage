// 지도 항로(꺾은선)를 일정 시간 간격의 AIS 위치로 바꾼다. 샘플 리플레이를 만들 때만 쓴다.
import type { AisFix, LonLat } from "@busan-voyage/shared";

const R_KM = 6371.0088;
const KN_KMH = 1.852;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** a에서 b로 가는 처음 방위, 0~360 */
export function bearingDeg(a: LonLat, b: LonLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * 항로를 kn 속력으로 stepMin분마다 찍는다. 꼭짓점 사이는 경위도 직선 보간.
 * 첫 점은 출발지, 마지막 점은 도착지(마지막 간격은 stepMin보다 짧을 수 있다). 도착 점은 sog 0.
 */
export function resampleRoute(route: LonLat[], opts: { mmsi: string; kn: number; start: Date; stepMin: number }): AisFix[] {
  if (route.length < 2) throw new Error("항로는 두 점 이상");
  const segKm = route.slice(1).map((p, i) => haversineKm(route[i]!, p));
  const totalKm = segKm.reduce((a, b) => a + b, 0);
  const stepKm = opts.kn * KN_KMH * (opts.stepMin / 60);
  const stepMs = opts.stepMin * 60_000;
  const out: AisFix[] = [];
  const push = (ms: number, p: LonLat, sog: number, cog: number) =>
    out.push({ t: new Date(ms).toISOString(), mmsi: opts.mmsi, lat: round(p[1], 5), lon: round(p[0], 5), sog, cog: round(cog, 1) });

  let seg = 0;
  let segStartKm = 0;
  for (let k = 0; k * stepKm < totalKm; k++) {
    const d = k * stepKm;
    while (seg < segKm.length - 1 && segStartKm + segKm[seg]! < d) segStartKm += segKm[seg++]!;
    const a = route[seg]!;
    const b = route[seg + 1]!;
    const f = segKm[seg]! > 0 ? (d - segStartKm) / segKm[seg]! : 0;
    push(opts.start.getTime() + k * stepMs, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], opts.kn, bearingDeg(a, b));
  }
  const last = route[route.length - 1]!;
  const prev = route[route.length - 2]!;
  push(opts.start.getTime() + (totalKm / (opts.kn * KN_KMH)) * 3_600_000, last, 0, bearingDeg(prev, last));
  return out;
}
