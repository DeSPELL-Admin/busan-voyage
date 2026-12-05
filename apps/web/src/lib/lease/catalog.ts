// 화면에 쓰는 리스 선박 이름표. 선박명·IMO는 데모 샘플이다(HANDOFF 10절 「가정」).
// 온체인 LeaseAsset에는 영문 이름과 IMO 숫자만 있어서, IMO로 이 표를 찾아 한글 이름·항로·지도 배를 붙인다.
import type { AssetInfo } from "./types";

export interface ShipLabel {
  code: string;
  name: string;
  /** 체인 vessel_name에 쓰는 영문 이름(IMO가 비었을 때만 이름으로 찾는다) */
  nameEn: string;
  kind: string;
  imo: string;
  route: string;
  /** 지도 선박 id(서버 /api/ships의 id와 같다고 본다) */
  mapId: string;
}

export const SHIPS: Record<string, ShipLabel> = {
  "SBL-A": { code: "SBL-A", name: "해운대 스타", nameEn: "Haeundae Star", kind: "벌크선", imo: "IMO 9800001", route: "부산 → 싱가포르", mapId: "A" },
  "SBL-B": { code: "SBL-B", name: "영도 파이오니어", nameEn: "Yeongdo Pioneer", kind: "컨테이너선", imo: "IMO 9800002", route: "부산 → 상하이", mapId: "B" },
};

/** 데모 청약 대상. 상하이행 영도 파이오니어가 데모 3단계에서 ECA에 들어가고 5단계에서 입금이 늦는다. */
export const DEFAULT_SHIP_CODE = "SBL-B";

/** 선박 코드로 이름표 찾기. 코드가 없으면(지도에 없는 선박) null이고, 다른 배로 대신하지 않는다 */
export function shipLabel(code: string | null | undefined): ShipLabel | null {
  return (code && SHIPS[code]) || null;
}

/** 가짜 구현이 쓰는 자산. 규칙 값은 DES-868 constants.rs(지연 7일·유보 30%·정상 2회 연속 해제, SBL 소수 0)와 같다. */
export const DEMO_ASSET: AssetInfo = {
  address: "DemoLeaseAsset1111111111111111111111111111",
  shipName: SHIPS[DEFAULT_SHIP_CODE]!.name,
  shipCode: DEFAULT_SHIP_CODE,
  shipKind: SHIPS[DEFAULT_SHIP_CODE]!.kind,
  shipImo: imoNumber(SHIPS[DEFAULT_SHIP_CODE]!),
  sblMint: "DemoSbLMint11111111111111111111111111111111",
  sblDecimals: 0,
  usdcMint: "DemoUsdcMint1111111111111111111111111111111",
  usdcDecimals: 6,
  pricePerToken: 1_000_000n,
  subscriptionOpen: true,
  tokensSold: 30_000n,
  maxSupply: 100_000n,
  lateAfterDays: 7,
  reserveBps: 3000,
  releaseAfterNormal: 2,
};

/** 지도·서버 선박 id(A·B)로 이름표 찾기 */
export function shipByMapId(id: string): ShipLabel | null {
  return Object.values(SHIPS).find((s) => s.mapId === id) ?? null;
}

function imoNumber(s: ShipLabel): number {
  return Number(s.imo.replace(/\D/g, ""));
}

/**
 * 온체인 LeaseAsset의 선박(IMO 숫자·이름)으로 지도 목록의 배 찾기(DES-935).
 * IMO가 있으면 IMO로만 찾는다. 이름이 같아도 IMO가 다르면 다른 배라 잇지 않는다.
 * IMO가 0(미기재)일 때만 이름(한글·영문, 대소문자 무시)으로 찾는다. 못 찾으면 null: 다른 배로 대신하지 않는다.
 */
export function shipForVessel(imo: number, name: string): ShipLabel | null {
  const ships = Object.values(SHIPS);
  if (imo !== 0) return ships.find((s) => imoNumber(s) === imo) ?? null;
  if (!name.trim()) return null;
  return ships.find((s) => sameVesselName(s, name)) ?? null;
}

/** 체인 이름이 이 배의 한글·영문 이름과 같은지(앞뒤 공백·대소문자 무시) */
export function sameVesselName(ship: ShipLabel, name: string): boolean {
  const n = name.trim().toLowerCase();
  return ship.name.toLowerCase() === n || ship.nameEn.toLowerCase() === n;
}

/** 리스 자산 화면 정보의 선박 칸. 지도에 없는 선박이면 체인에 적힌 이름·IMO를 그대로 쓰고 shipCode는 null */
export function assetShip(imo: number, name: string): Pick<AssetInfo, "shipName" | "shipCode" | "shipKind" | "shipImo"> {
  const ship = shipForVessel(imo, name);
  if (ship) return { shipName: ship.name, shipCode: ship.code, shipKind: ship.kind, shipImo: imo || imoNumber(ship) };
  return { shipName: name.trim() || "이름 없는 선박", shipCode: null, shipKind: "", shipImo: imo };
}

/** 화면에 쓰는 IMO 글자. 0이면 미기재 */
export function imoText(imo: number): string {
  return imo > 0 ? `IMO ${imo}` : "IMO 미기재";
}
