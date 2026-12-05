// 지도 화면 시험용 AIS 재생 서버 흉내(DES-940). 서버(DES-869)를 띄우지 않고 REST·WS를 Playwright가 답한다.
// 두 배 모두 공해에서 정상 항해 중(ECA 알림이 뜨지 않게). 구역은 서버와 같은 data/zones.geojson을 준다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

const ZONES = readFileSync(path.resolve(__dirname, "../../../data/zones.geojson"), "utf8");

const START = "2026-12-14T00:00:00Z";
const NOW = "2026-12-15T00:00:00Z";
const END = "2026-12-17T00:00:00Z";
const replay = { now: NOW, start: START, end: END, speed: 600, loop: true, ended: false, progress: 1 / 3 };

const SHIPS = [
  { id: "A", name: "해운대 스타", code: "SBL-A", imo: "IMO 9800001", mmsi: "440000001", from: "부산", to: "싱가포르", lon: 124.5, lat: 28, coverage: 5.2, band: "safe", sogKn: 13.4 },
  { id: "B", name: "영도 파이오니어", code: "SBL-B", imo: "IMO 9800002", mmsi: "440000002", from: "부산", to: "상하이", lon: 125.6, lat: 32.4, coverage: 1.6, band: "caution", sogKn: 14.2 },
].map((s) => ({ ...s, cogDeg: 230, at: NOW, inEca: false, zoneId: null, zoneName: null, arrived: false }));

const TRACKS: Record<string, [number, number, string][]> = {
  A: [[129.05, 35.06, START], [124.5, 28, NOW], [114.4, 20.5, "2026-12-16T00:00:00Z"], [103.85, 1.29, END]],
  B: [[129.05, 35.06, START], [125.6, 32.4, NOW], [121.9, 31.2, END]],
};

export async function mockVoyageServer(page: Page): Promise<void> {
  await page.route("**/api/ships", (r) => r.fulfill({ json: { replay, ships: SHIPS } }));
  await page.route(/\/api\/ships\/[^/]+\/track/, (r) => {
    const id = decodeURIComponent(new URL(r.request().url()).pathname.split("/").at(-2) ?? "");
    const pts = TRACKS[id];
    if (!pts) return r.fulfill({ status: 404, json: { error: "not found" } });
    return r.fulfill({ json: { id, now: NOW, range: "all", points: pts.map(([lon, lat, t]) => ({ t, lon, lat, inEca: false })) } });
  });
  await page.route("**/api/zones", (r) => r.fulfill({ contentType: "application/json", body: ZONES }));
  await page.routeWebSocket(/\/api\/ws$/, (ws) => {
    ws.send(JSON.stringify({ type: "snapshot", replay, ships: SHIPS }));
  });
}

/** 지도가 뜨고 두 배가 함대 목록에 올 때까지 기다리고, 처음 뜨는 항해 투어는 닫는다 */
export async function openMap(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__voyageReady === true, null, { timeout: 60_000 });
  await expect(page.locator("#fleetList .sc")).toHaveCount(2, { timeout: 30_000 });
  // 투어는 육지를 그리고 3.2초 뒤 저절로 뜬다. 뜨면 닫고, 안 뜨면 그대로 간다
  const skip = page.locator("#cap.on #capX");
  await skip.waitFor({ timeout: 6_000 }).then(
    () => skip.click(),
    () => undefined,
  );
}

/** 함대 목록에서 배를 고른다(지도 id A·B) */
export async function pickShip(page: Page, id: "A" | "B"): Promise<void> {
  await page.locator(`#fleetList .sc[data-id="${id}"]`).click();
  await expect(page.locator("#ship h2")).toHaveText(SHIPS.find((s) => s.id === id)!.name);
}
