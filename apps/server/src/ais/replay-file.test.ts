import { test } from "node:test";
import assert from "node:assert/strict";
import { dataPath } from "../paths.js";
import { formatFix, loadReplay, parseFix, parseReplay } from "./replay-file.js";

const line = '{"t":"2026-12-01T00:05:00.000Z","mmsi":"990000001","lat":35.03621,"lon":129.03966,"sog":18.2,"cog":199.7}';

test("한 줄을 읽고 같은 줄로 다시 쓴다", () => {
  assert.equal(formatFix(parseFix(line)), line);
});

test("sog·cog는 null을 받는다", () => {
  const f = parseFix('{"t":"2026-12-01T00:00:00Z","mmsi":"990000001","lat":1,"lon":2,"sog":null,"cog":null}');
  assert.equal(f.sog, null);
  assert.equal(f.t, "2026-12-01T00:00:00.000Z");
});

test("빈 줄·주석은 건너뛰고, 틀린 줄은 줄 번호와 함께 던진다", () => {
  assert.equal(parseReplay(`# 주석\n\n${line}\n`).length, 1);
  assert.throws(() => parseReplay(`${line}\n{"t":"x","mmsi":"1","lat":0,"lon":0,"sog":null,"cog":null}`), /2번째 줄/);
  assert.throws(() => parseFix('{"t":"2026-12-01T00:00:00Z","mmsi":990000001,"lat":0,"lon":0,"sog":null,"cog":null}'), /mmsi/);
  assert.throws(() => parseFix('{"t":"2026-12-01T00:00:00Z","mmsi":"990000001","lat":95,"lon":0,"sog":null,"cog":null}'), /lat/);
});

test("샘플 리플레이: 2척, 시각 순, 부산에서 출발", () => {
  const fixes = loadReplay(dataPath("ais-replay", "sample.ndjson"));
  assert.deepEqual([...new Set(fixes.map((f) => f.mmsi))].sort(), ["990000001", "990000002"]);
  for (let i = 1; i < fixes.length; i++) assert.ok(fixes[i - 1]!.t <= fixes[i]!.t, `${i}번째 줄 시각 역순`);
  const first = fixes.filter((f) => f.t === fixes[0]!.t);
  assert.ok(first.every((f) => f.lon === 129.05 && f.lat === 35.06));
});
