import { test } from "node:test";
import assert from "node:assert/strict";
import { loadVoyage } from "./load.js";

test("compose가 넘기는 빈 환경변수는 없는 것으로 본다(샘플·기본 배속)", () => {
  const v = loadVoyage({ REPLAY_FILE: "", REPLAY_SPEED: "", REPLAY_LOOP: "", REPLAY_TICK_MS: "" });
  const s = v.status();
  assert.equal(s.speed, 60);
  assert.equal(s.loop, true);
  assert.deepEqual(v.ships().map((x) => x.id), ["A", "B"]);
});
