import { test } from "node:test";
import assert from "node:assert/strict";
import type { ShipTrackResponse, ShipsResponse, WsServerMessage, ZonesResponse } from "@busan-voyage/shared";
import type { RawData } from "ws";
import { buildApp } from "./app.js";
import { bearerMatches } from "./api/index.js";
import { sampleVoyage } from "./testing.js";

test("GET /api/health는 DB가 없어도 ok와 db 상태를 돌려준다", async () => {
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const app = await buildApp({ logger: false });
  try {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true, db: "down" });
  } finally {
    await app.close();
    if (saved !== undefined) process.env.DATABASE_URL = saved;
  }
});

test("리플레이가 없으면 선박·구역 경로는 503", async () => {
  const app = await buildApp({ logger: false, voyage: null });
  try {
    assert.equal((await app.inject("/api/ships")).statusCode, 503);
    assert.equal((await app.inject("/api/zones")).statusCode, 503);
  } finally {
    await app.close();
  }
});

test("GET /api/zones, /api/ships, /api/ships/:id/track", async () => {
  const { voyage } = sampleVoyage();
  const app = await buildApp({ logger: false, voyage });
  try {
    const zones = (await app.inject("/api/zones")).json() as ZonesResponse;
    assert.equal(zones.type, "FeatureCollection");
    assert.equal(zones.features.length, 3);

    const ships = (await app.inject("/api/ships")).json() as ShipsResponse;
    assert.equal(ships.replay.start, "2026-12-01T00:00:00.000Z");
    assert.deepEqual(ships.ships.map((s) => [s.id, s.inEca, s.coverage]), [["A", true, 0], ["B", true, 0]]);

    const one = await app.inject("/api/ships/A");
    assert.equal(one.json().name, "해운대 스타");
    assert.equal((await app.inject("/api/ships/Z")).statusCode, 404);

    const track = (await app.inject("/api/ships/B/track?range=all")).json() as ShipTrackResponse;
    assert.equal(track.range, "all");
    assert.ok(track.points.some((p) => p.inEca) && track.points.some((p) => !p.inEca));
    assert.equal((await app.inject("/api/ships/B/track?range=nope")).statusCode, 400);
    assert.equal((await app.inject("/api/ships/Z/track")).statusCode, 404);
  } finally {
    await app.close();
  }
});

test("POST /api/replay: 배속·처음부터, 틀린 값은 400", async () => {
  const v = sampleVoyage({ speed: 60 });
  const app = await buildApp({ logger: false, voyage: v.voyage, trustLoopback: true });
  try {
    v.advance(60_000);
    const sped = await app.inject({ method: "POST", url: "/api/replay", payload: { speed: 3600 } });
    assert.equal(sped.statusCode, 200);
    assert.equal(sped.json().speed, 3600);
    assert.equal(sped.json().now, "2026-12-01T01:00:00.000Z");
    const re = await app.inject({ method: "POST", url: "/api/replay", payload: { restart: true } });
    assert.equal(re.json().now, "2026-12-01T00:00:00.000Z");
    assert.equal((await app.inject({ method: "POST", url: "/api/replay", payload: { speed: -1 } })).statusCode, 400);
    assert.equal((await app.inject({ method: "POST", url: "/api/replay", payload: { speed: "fast" } })).statusCode, 400);
    // 모르는 필드는 400, 본문이 없으면 상태만
    const typo = await app.inject({ method: "POST", url: "/api/replay", payload: { sped: 10 } });
    assert.equal(typo.statusCode, 400);
    assert.match(typo.json().message, /sped/);
    const bare = await app.inject({ method: "POST", url: "/api/replay" });
    assert.equal(bare.statusCode, 200);
    assert.equal(bare.json().speed, 3600);
    assert.equal((await app.inject("/api/replay")).json().speed, 3600);
  } finally {
    await app.close();
  }
});

test("WS /api/ws: 접속하면 snapshot, 그 뒤 틱마다 ships", async () => {
  const v = sampleVoyage();
  const app = await buildApp({ logger: false, voyage: v.voyage, tickMs: 20 });
  await app.ready();
  const got: WsServerMessage[] = [];
  let resolveTwo!: () => void;
  const two = new Promise<void>((r) => (resolveTwo = r));
  // 접속 직후 오는 snapshot을 놓치지 않게 열리기 전에 듣는다
  const ws = await app.injectWS("/api/ws", {}, {
    onInit: (sock) =>
      sock.on("message", (data: RawData) => {
        got.push(JSON.parse(String(data)) as WsServerMessage);
        if (got.length >= 2) resolveTwo();
      }),
  });
  try {
    await Promise.race([two, new Promise((_, rej) => setTimeout(() => rej(new Error("WS 메시지가 오지 않음")), 2000))]);
    assert.equal(got[0]!.type, "snapshot");
    assert.equal(got[1]!.type, "ships");
    assert.equal(got[0]!.ships.length, 2);
    assert.equal(got[0]!.ships[0]!.inEca, true);
  } finally {
    ws.terminate();
    await app.close();
  }
});

test("POST /api/replay: 토큰이 있으면 Bearer, 없으면 trustLoopback일 때 루프백만", async () => {
  assert.equal(bearerMatches("Bearer s3cret", "s3cret"), true);
  assert.equal(bearerMatches("Bearer s3cre", "s3cret"), false);
  assert.equal(bearerMatches(undefined, "s3cret"), false);
  assert.equal(bearerMatches("s3cret", "s3cret"), false);

  const withToken = await buildApp({ logger: false, voyage: sampleVoyage().voyage, replayControlToken: "s3cret" });
  try {
    const post = (headers: Record<string, string>) =>
      withToken.inject({ method: "POST", url: "/api/replay", payload: { restart: true }, headers });
    assert.equal((await post({})).statusCode, 401);
    // 권한 검사가 본문 검사보다 먼저
    assert.equal((await withToken.inject({ method: "POST", url: "/api/replay", payload: { bogus: 1 } })).statusCode, 401);
    assert.equal((await post({ authorization: "Bearer nope" })).statusCode, 401);
    assert.equal((await post({ authorization: "Bearer s3cret" })).statusCode, 200);
  } finally {
    await withToken.close();
  }

  // 기본: 토큰도 루프백 신뢰도 없으면 같은 기계여도 거절(역프록시 뒤를 막는다)
  const locked = await buildApp({ logger: false, voyage: sampleVoyage().voyage });
  try {
    const local = await locked.inject({ method: "POST", url: "/api/replay", payload: { restart: true }, remoteAddress: "127.0.0.1" });
    assert.equal(local.statusCode, 403);
    // 읽기는 누구나
    assert.equal((await locked.inject({ url: "/api/replay", remoteAddress: "203.0.113.7" })).statusCode, 200);
  } finally {
    await locked.close();
  }

  const dev = await buildApp({ logger: false, voyage: sampleVoyage().voyage, trustLoopback: true });
  try {
    const post = (remoteAddress: string) => dev.inject({ method: "POST", url: "/api/replay", payload: { restart: true }, remoteAddress });
    assert.equal((await post("127.0.0.1")).statusCode, 200);
    assert.equal((await post("::1")).statusCode, 200);
    assert.equal((await post("203.0.113.7")).statusCode, 403);
  } finally {
    await dev.close();
  }
});
