// 시험용: 샘플 데이터와 손으로 돌리는 벽시계로 Voyage를 만든다
import { loadReplay } from "./ais/replay-file.js";
import { SHIPS } from "./config.js";
import { dataPath } from "./paths.js";
import { Voyage } from "./voyage.js";
import { loadZones } from "./zones/index.js";

export function sampleVoyage(opts: { speed?: number; loop?: boolean } = {}) {
  let wall = 0;
  const voyage = new Voyage({
    zones: loadZones(dataPath("zones.geojson")),
    fixes: loadReplay(dataPath("ais-replay", "sample.ndjson")),
    ships: SHIPS,
    replay: { speed: opts.speed ?? 1, loop: opts.loop ?? false, tickMs: 1000, maxSpeed: 100_000 },
    wallNow: () => wall,
  });
  return { voyage, advance: (ms: number) => (wall += ms) };
}

/** 지금부터 step씩 나아가며 pred가 처음 참이 되는 자리까지 시계를 돌린다. 못 찾으면 던진다 */
export function advanceUntil(v: ReturnType<typeof sampleVoyage>, pred: () => boolean, stepMs = 60_000): void {
  for (let i = 0; i < 20_000; i++) {
    if (pred()) return;
    v.advance(stepMs);
  }
  throw new Error("조건에 닿지 못했다");
}
