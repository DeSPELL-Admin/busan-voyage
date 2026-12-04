import { buildApp } from "./app.js";
import { replayConfigFromEnv } from "./config.js";
import { closeDb } from "./db.js";
import { loadVoyage } from "./load.js";
import type { Voyage } from "./voyage.js";

const port = Number(process.env.PORT ?? 4000);
const replay = replayConfigFromEnv();

let voyage: Voyage | null = null;
let loadError: unknown = null;
try {
  voyage = loadVoyage(process.env, replay);
} catch (e) {
  loadError = e;
}

const app = await buildApp({ voyage, tickMs: replay.tickMs, replayControlToken: process.env.REPLAY_CONTROL_TOKEN || undefined,
  trustLoopback: process.env.REPLAY_TRUST_LOOPBACK === "1",
});
// 리플레이를 못 읽어도 /api/health는 살린다. 선박·구역 경로는 503
if (loadError) app.log.error({ err: loadError }, "리플레이·구역 데이터를 읽지 못했다. DATA_DIR·REPLAY_FILE 확인");

const shutdown = async () => {
  await app.close();
  await closeDb();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port, host: "0.0.0.0" });
