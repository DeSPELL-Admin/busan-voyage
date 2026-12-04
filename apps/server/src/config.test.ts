import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_REPLAY_SPEED, replayConfigFromEnv } from "./config.js";

test("리플레이 환경변수: 기본값, 배속 상한, 갱신 간격 하한", () => {
  assert.deepEqual(replayConfigFromEnv({}), { speed: 60, loop: true, tickMs: 1000, maxSpeed: MAX_REPLAY_SPEED });
  const c = replayConfigFromEnv({ REPLAY_SPEED: "1e9", REPLAY_TICK_MS: "0.5", REPLAY_LOOP: "0" });
  assert.equal(c.speed, MAX_REPLAY_SPEED);
  assert.equal(c.tickMs, 100);
  assert.equal(c.loop, false);
  assert.equal(replayConfigFromEnv({ REPLAY_SPEED: "-3" }).speed, 60);
});
