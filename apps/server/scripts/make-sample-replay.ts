// 지도 데모 항로(apps/web/src/components/voyage/data.ts)로 샘플 리플레이를 만든다.
//   pnpm -C apps/server make-sample
// 웹 파일은 읽기만 한다. 실제 녹화본이 생기면 같은 형식으로 교체한다.
import { writeFileSync } from "node:fs";
import { LEASE_SHIPS } from "../../web/src/components/voyage/data.ts";
import type { AisFix } from "@busan-voyage/shared";
import { SHIPS } from "../src/config.ts";
import { resampleRoute } from "../src/ais/sample.ts";
import { formatFix } from "../src/ais/replay-file.ts";
import { dataPath } from "../src/paths.ts";

const START = new Date("2026-12-01T00:00:00Z");
const STEP_MIN = 5;

const all: AisFix[] = [];
for (const cfg of SHIPS) {
  const web = LEASE_SHIPS.find((s) => s.id === cfg.id);
  if (!web) throw new Error(`웹 데모에 선박 ${cfg.id}가 없다`);
  const fixes = resampleRoute(web.route, { mmsi: cfg.mmsi, kn: web.kn, start: START, stepMin: STEP_MIN });
  all.push(...fixes);
  console.log(`${cfg.id} ${cfg.name}: ${fixes.length}점, ${fixes[0]!.t} → ${fixes[fixes.length - 1]!.t}`);
}
// 시각 순, 같은 시각이면 MMSI 순
all.sort((a, b) => a.t.localeCompare(b.t) || a.mmsi.localeCompare(b.mmsi));
const lines = all.map(formatFix);
const out = dataPath("ais-replay", "sample.ndjson");
writeFileSync(out, lines.join("\n") + "\n");
console.log(`→ ${out} (${lines.length}줄)`);
