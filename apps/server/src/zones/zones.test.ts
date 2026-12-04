import { test } from "node:test";
import assert from "node:assert/strict";
import type { LonLat } from "@busan-voyage/shared";
import { dataPath } from "../paths.js";
import { findZone, loadZones, parseZones, pointInPolygon, pointInRing } from "./index.js";

const square: LonLat[] = [[0, 0], [10, 0], [10, 10], [0, 10]];

test("pointInRing: 안·밖, 닫힌 고리와 열린 고리가 같다", () => {
  assert.equal(pointInRing(5, 5, square), true);
  assert.equal(pointInRing(15, 5, square), false);
  assert.equal(pointInRing(5, -1, square), false);
  assert.equal(pointInRing(5, 5, [...square, [0, 0]]), true);
  assert.equal(pointInRing(15, 5, [...square, [0, 0]]), false);
});

test("pointInPolygon: 구멍 안은 밖", () => {
  const hole: LonLat[] = [[4, 4], [6, 4], [6, 6], [4, 6]];
  assert.equal(pointInPolygon(5, 5, [square, hole]), false);
  assert.equal(pointInPolygon(2, 2, [square, hole]), true);
});

test("data/zones.geojson에 ECA 3곳이 있다", () => {
  const zones = loadZones(dataPath("zones.geojson"));
  assert.deepEqual(zones.features.map((f) => f.properties.id), ["cn", "kr", "hk"]);
});

test("항구는 그 ECA 안, 공해는 밖", () => {
  const zones = loadZones(dataPath("zones.geojson"));
  assert.equal(findZone(zones, 129.05, 35.06)?.properties.id, "kr"); // 부산항
  assert.equal(findZone(zones, 122.0, 31.0)?.properties.id, "cn"); // 장강 하구
  assert.equal(findZone(zones, 114.1, 22.3)?.properties.id, "hk"); // 홍콩
  assert.equal(findZone(zones, 125.0, 30.0), null); // 동중국해 공해
  assert.equal(findZone(zones, 110.6, 12.2), null); // 남중국해
});

test("parseZones는 형식이 틀리면 던진다", () => {
  assert.throws(() => parseZones({ type: "Feature" }));
  assert.throws(() => parseZones({ type: "FeatureCollection", features: [{ properties: {}, geometry: { type: "Point" } }] }));
});
