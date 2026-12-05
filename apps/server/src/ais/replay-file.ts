// 리플레이 파일(NDJSON) 읽고 쓰기. 형식은 data/ais-replay/README.md
import { readFileSync } from "node:fs";
import type { AisFix } from "@busan-voyage/shared";

const MMSI = /^\d{9}$/;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** 한 줄을 AisFix로. 틀리면 까닭과 함께 던진다 */
export function parseFix(line: string): AisFix {
  const o = JSON.parse(line) as Record<string, unknown>;
  const { t, mmsi, lat, lon, sog, cog } = o;
  if (typeof t !== "string" || Number.isNaN(Date.parse(t))) throw new Error("t가 ISO 시각이 아니다");
  if (typeof mmsi !== "string" || !MMSI.test(mmsi)) throw new Error("mmsi가 9자리 문자열이 아니다");
  if (!num(lat) || lat < -90 || lat > 90) throw new Error("lat 범위 밖");
  if (!num(lon) || lon < -180 || lon > 180) throw new Error("lon 범위 밖");
  if (sog !== null && !num(sog)) throw new Error("sog는 숫자나 null");
  if (cog !== null && !num(cog)) throw new Error("cog는 숫자나 null");
  return { t: new Date(t).toISOString(), mmsi, lat, lon, sog, cog };
}

/** 빈 줄과 #로 시작하는 줄은 건너뛴다 */
export function parseReplay(text: string): AisFix[] {
  const out: AisFix[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    try {
      out.push(parseFix(line));
    } catch (e) {
      throw new Error(`리플레이 ${i + 1}번째 줄: ${(e as Error).message}`);
    }
  });
  return out;
}

export function loadReplay(file: string): AisFix[] {
  return parseReplay(readFileSync(file, "utf8"));
}

/** 필드 순서를 고정해 한 줄로 */
export function formatFix(f: AisFix): string {
  return JSON.stringify({ t: f.t, mmsi: f.mmsi, lat: f.lat, lon: f.lon, sog: f.sog, cog: f.cog });
}
