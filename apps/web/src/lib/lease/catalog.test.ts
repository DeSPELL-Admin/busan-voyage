import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_ASSET, SHIPS, assetShip, imoText, sameVesselName, shipForVessel, shipLabel } from "./catalog.ts";

test("목록 IMO면 그 배(이름이 달라도 IMO가 맞으면 그 배)", () => {
  assert.equal(shipForVessel(9_800_002, "Yeongdo Pioneer")?.code, "SBL-B");
  assert.equal(shipForVessel(9_800_001, "Haeundae Star")?.code, "SBL-A");
  assert.equal(shipForVessel(9_800_002, "Renamed Vessel")?.code, "SBL-B");
});

test("IMO가 목록에 없으면 이름이 같아도 잇지 않는다(이름 같은 다른 배)", () => {
  assert.equal(shipForVessel(9_876_543, "Haeundae Star"), null);
  assert.equal(shipForVessel(9_876_543, "해운대 스타"), null);
});

test("IMO가 0(미기재)이면 이름으로 찾는다: 한글·영문, 앞뒤 공백·대소문자 무시", () => {
  assert.equal(shipForVessel(0, "Yeongdo Pioneer")?.code, "SBL-B");
  assert.equal(shipForVessel(0, "  haeundae STAR ")?.code, "SBL-A");
  assert.equal(shipForVessel(0, "영도 파이오니어")?.code, "SBL-B");
});

test("IMO도 이름도 모르면 null: 기본 배(영도 파이오니어)로 보내지 않는다", () => {
  assert.equal(shipForVessel(1_234_567, "Unknown Vessel"), null);
  assert.equal(shipForVessel(0, "Unknown Vessel"), null);
  assert.equal(shipForVessel(0, "   "), null);
});

test("assetShip: 목록 배면 한글 이름·코드, 지도에 없는 선박이면 체인 값 그대로와 코드 null", () => {
  assert.deepEqual(assetShip(9_800_002, "Yeongdo Pioneer"), { shipName: "영도 파이오니어", shipCode: "SBL-B", shipKind: "컨테이너선", shipImo: 9_800_002 });
  assert.deepEqual(assetShip(0, "Yeongdo Pioneer"), { shipName: "영도 파이오니어", shipCode: "SBL-B", shipKind: "컨테이너선", shipImo: 9_800_002 });
  assert.deepEqual(assetShip(9_876_543, " Haeundae Star "), { shipName: "Haeundae Star", shipCode: null, shipKind: "", shipImo: 9_876_543 });
  assert.deepEqual(assetShip(0, ""), { shipName: "이름 없는 선박", shipCode: null, shipKind: "", shipImo: 0 });
});

test("shipLabel은 모르는 코드나 null을 다른 배로 대신하지 않는다", () => {
  assert.equal(shipLabel("SBL-B")?.name, "영도 파이오니어");
  assert.equal(shipLabel(null), null);
  assert.equal(shipLabel("SBL-Z"), null);
});

test("데모 자산은 지금대로 영도 파이오니어", () => {
  assert.equal(DEMO_ASSET.shipCode, "SBL-B");
  assert.equal(DEMO_ASSET.shipImo, 9_800_002);
});

test("imoText: 0은 미기재", () => {
  assert.equal(imoText(9_876_543), "IMO 9876543");
  assert.equal(imoText(0), "IMO 미기재");
});

test("sameVesselName: 한글·영문 이름, 앞뒤 공백·대소문자 무시. 다른 이름은 아니다", () => {
  const b = SHIPS["SBL-B"]!;
  assert.equal(sameVesselName(b, " YEONGDO pioneer "), true);
  assert.equal(sameVesselName(b, "영도 파이오니어"), true);
  assert.equal(sameVesselName(b, "Busan Glory"), false);
});
