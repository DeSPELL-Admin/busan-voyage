import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { NO_KEY_MESSAGE, main, parseArgs } from "./recorder.js";

const run = promisify(execFile);

test("키 없이 녹화기를 돌리면 안내만 하고 0으로 끝난다(접속하지 않음)", async () => {
  const env = { ...process.env };
  delete env.AISSTREAM_API_KEY;
  const { stdout } = await run(process.execPath, [fileURLToPath(new URL("./recorder.js", import.meta.url))], { env, timeout: 10_000 });
  assert.match(stdout, /AISSTREAM_API_KEY가 없어 녹화하지 않고 끝냅니다/);
});

test("빈 키·공백 키도 키 없음으로 본다", async () => {
  assert.equal(await main([], { AISSTREAM_API_KEY: "  " }), 0);
  assert.ok(NO_KEY_MESSAGE.includes("aisstream.io"));
});

test("인자: 출력 파일·분·MMSI", () => {
  const a = parseArgs(["out.ndjson", "--minutes", "5", "--mmsi", "1,2"]);
  assert.deepEqual(a, { out: "out.ndjson", minutes: 5, mmsi: ["1", "2"] });
  assert.match(parseArgs([]).out, /ais-replay[/\\]recorded-.+\.ndjson$/);
  assert.throws(() => parseArgs(["--minutes", "0"]));
});
