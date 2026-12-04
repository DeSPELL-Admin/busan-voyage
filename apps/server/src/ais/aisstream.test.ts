import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BOXES, buildSubscription, positionReportToFix } from "./aisstream.js";

const received = new Date("2026-12-04T01:02:03.000Z");
// https://aisstream.io/documentation 의 PositionReport 예
const doc = {
  MessageType: "PositionReport",
  MetaData: { MMSI: 368207620, ShipName: "EXAMPLE VESSEL", Latitude: 25.7617, Longitude: -80.1918 },
  Message: { PositionReport: { MessageID: 1, UserID: 368207620, Sog: 12.4, Cog: 86.7, TrueHeading: 87, Valid: true, Latitude: 25.7617, Longitude: -80.1918 } },
};

test("PositionReport → 리플레이 한 줄", () => {
  assert.deepEqual(positionReportToFix(doc, received), {
    t: "2026-12-04T01:02:03.000Z", mmsi: "368207620", lat: 25.7617, lon: -80.1918, sog: 12.4, cog: 86.7,
  });
});

test("MetaData.time_utc가 있으면 그 시각을 쓴다", () => {
  const m = { ...doc, MetaData: { ...doc.MetaData, time_utc: "2022-12-29 18:22:32.318353 +0000 UTC" } };
  assert.equal(positionReportToFix(m, received)?.t, "2022-12-29T18:22:32.318Z");
});

test("다른 메시지·위치 모름은 버리고, 속력·침로 모름은 null", () => {
  assert.equal(positionReportToFix({ MessageType: "ShipStaticData", Message: {} }, received), null);
  assert.equal(positionReportToFix(null, received), null);
  const noPos = { ...doc, Message: { PositionReport: { ...doc.Message.PositionReport, Latitude: 91, Longitude: 181 } } };
  assert.equal(positionReportToFix(noPos, received), null);
  const noSpeed = { ...doc, Message: { PositionReport: { ...doc.Message.PositionReport, Sog: 102.3, Cog: 360 } } };
  const f = positionReportToFix(noSpeed, received);
  assert.equal(f?.sog, null);
  assert.equal(f?.cog, null);
});

test("MMSI는 9자리 문자열로 채운다", () => {
  const m = { ...doc, Message: { PositionReport: { ...doc.Message.PositionReport, UserID: 2573001 } } };
  assert.equal(positionReportToFix(m, received)?.mmsi, "002573001");
});

test("구독 메시지: 위도 먼저, MMSI는 있을 때만", () => {
  const s = buildSubscription("k", DEFAULT_BOXES);
  assert.deepEqual(s, { APIKey: "k", BoundingBoxes: [[[0, 100], [40, 132]]], FilterMessageTypes: ["PositionReport"] });
  assert.deepEqual(buildSubscription("k", DEFAULT_BOXES, ["990000001"]).FiltersShipMMSI, ["990000001"]);
  assert.throws(() => buildSubscription("k", DEFAULT_BOXES, Array(201).fill("990000001")));
});

test("9자리를 넘는 UserID는 버린다(리플레이 형식이 9자리 MMSI만 받음)", () => {
  const m = { ...doc, Message: { PositionReport: { ...doc.Message.PositionReport, UserID: 1_000_000_001 } } };
  assert.equal(positionReportToFix(m, received), null);
});
