// data/에서 구역과 리플레이를 읽어 Voyage를 만든다
import { loadReplay } from "./ais/replay-file.js";
import { SHIPS, replayConfigFromEnv, type ReplayConfig } from "./config.js";
import { dataPath } from "./paths.js";
import { Voyage } from "./voyage.js";
import { loadZones } from "./zones/index.js";

/** REPLAY_FILE이 없거나 비었으면(compose는 빈 값을 넘긴다) data/ais-replay/sample.ndjson */
export function loadVoyage(env: NodeJS.ProcessEnv = process.env, replay: ReplayConfig = replayConfigFromEnv(env)): Voyage {
  const zones = loadZones(dataPath("zones.geojson"));
  const fixes = loadReplay(env.REPLAY_FILE || dataPath("ais-replay", "sample.ndjson"));
  return new Voyage({ zones, fixes, ships: SHIPS, replay });
}
