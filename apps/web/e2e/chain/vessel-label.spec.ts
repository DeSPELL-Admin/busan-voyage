// 리스 선박과 지도 배 잇기(DES-935): 체인 리스의 vessel_imo가 지도 목록에 있으면 그 배로 잇고,
// 없으면 다른 배(영도 파이오니어)로 보내지 않고 체인에 적힌 이름·IMO와 「지도에 없는 선박」을 보인다.
//
// 돌리기(e2e/README.md): validator를 lease_monitor와 함께 띄운 뒤
//   E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 pnpm e2e chain/vessel-label
// 경우마다 리스를 새로 만들고 그 주소로 웹(next dev)을 띄운다(NEXT_PUBLIC_ 값은 띄울 때 박히므로).
// 키는 모두 이 프로세스 메모리에서 새로 만든다.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { Keypair } from "@solana/web3.js";
import { connectTestWallet, installTestWallet } from "../test-wallet";
import { localConnection, setupDemoLease, subscribeAs, USDC } from "./localnet";

const RPC = process.env.E2E_RPC ?? "http://127.0.0.1:8989";
const PORT = Number(process.env.WEB_PORT ?? 3101);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS;
const WEB_DIR = path.resolve(__dirname, "../..");
const OUT = process.env.E2E_OUT ?? path.join(WEB_DIR, "test-results");

test.describe.configure({ mode: "serial" });

/** 앞 경우의 웹이나 개발자의 웹이 같은 포트에 남아 있으면 그 웹을 시험하게 되니 먼저 멈춘다 */
async function assertPortFree(url: string) {
  const answered = await fetch(url).then(
    () => true,
    () => false,
  );
  if (answered) throw new Error(`포트 ${PORT}에서 이미 다른 웹이 답한다. 그 웹을 끄거나 WEB_PORT를 바꿔라: ${url}`);
}

/** 띄운 웹이 뜰 때까지 기다린다. 그 프로세스가 먼저 끝나면(포트가 이미 쓰임 등) 바로 실패한다 */
async function waitForWeb(url: string, ms: number, proc: ChildProcess, log: string) {
  const state = { exited: proc.exitCode !== null ? `코드 ${proc.exitCode}` : null };
  proc.once("exit", (code, signal) => (state.exited = `코드 ${code ?? signal}`));
  const dead = () => new Error(`띄운 next dev가 ${state.exited}로 끝났다(포트 ${PORT}가 이미 쓰이는지 보라). 웹 로그: ${log}`);
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (state.exited) throw dead();
    let status = 0;
    try {
      status = (await fetch(url)).status;
    } catch {
      // 아직 안 떴다
    }
    if (state.exited) throw dead();
    if (status >= 200 && status < 300) return;
    if (status >= 500) throw new Error(`웹이 ${status}로 답했다. 웹 로그: ${log}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`웹이 ${ms / 1000}초 안에 뜨지 않았다: ${url}`);
}

/** next dev와 그 자식까지 끄고, 다음 경우가 같은 포트를 쓰도록 끝날 때까지 기다린다 */
async function stopWeb(web: ChildProcess | null) {
  if (!web?.pid || web.exitCode !== null || web.signalCode !== null) return;
  const exited = new Promise((r) => web.once("exit", r));
  try {
    process.kill(-web.pid, "SIGTERM");
  } catch {
    return; // 이미 끝났다
  }
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15_000))]);
}

const CASES = [
  // 지도 목록의 배 B(영도 파이오니어). 지금처럼 그 배로 이어진다
  { key: "listed", vessel: { name: "Yeongdo Pioneer", imo: 9_800_002 } },
  // devnet 리스 1·2와 같은 값(migrations/deploy.ts의 옛 기본값). IMO가 목록에 없다
  { key: "unlisted", vessel: { name: "Haeundae Star", imo: 9_876_543 } },
] as const;

for (const c of CASES) {
  test.describe(`리스 선박 ${c.key}`, () => {
    let web: ChildProcess | null = null;
    const investor = Keypair.generate();

    test.beforeAll(async ({}, info) => {
      info.setTimeout(300_000);
      await assertPortFree(BASE); // 리스를 만들기 전에 먼저 본다
      const conn = await localConnection(RPC);
      const demo = await setupDemoLease(conn, { investors: [{ wallet: investor.publicKey, usdc: 5_000n * USDC }], vessel: c.vessel });
      // 보유자여야 내 배의 ECA 알림을 본다
      await subscribeAs(demo, investor, 3_000n);

      const log = path.join(OUT, `vessel-${c.key}-web.log`);
      mkdirSync(OUT, { recursive: true });
      web = spawn(path.join(WEB_DIR, "node_modules/.bin/next"), ["dev", "-p", String(PORT)], {
        cwd: WEB_DIR,
        detached: true,
        stdio: ["ignore", openSync(log, "w"), openSync(log, "a")],
        env: {
          ...process.env,
          NEXT_PUBLIC_SOLANA_CLUSTER: "localnet",
          NEXT_PUBLIC_SOLANA_RPC_URL: RPC,
          NEXT_PUBLIC_LEASE_SOURCE: "chain",
          NEXT_PUBLIC_LEASE_ASSET: demo.lease.address.toBase58(),
        },
      });
      await waitForWeb(`${BASE}/subscribe`, 180_000, web, log);
    });

    test.afterAll(async () => stopWeb(web));

    test(c.key === "listed" ? "목록 IMO면 그 배로 잇고 ECA 알림도 그 배" : "목록에 없는 IMO면 다른 배로 보내지 않는다", async ({ page }) => {
      const warnings: string[] = [];
      page.on("console", (m) => m.type() === "warning" && warnings.push(m.text()));
      // AIS 재생 서버는 띄우지 않는다. 배 B(영도 파이오니어)가 ECA 안에 있다고 답한다
      let shipPolls = 0;
      await page.route("**/api/ships", (r) => {
        shipPolls++;
        return r.fulfill({
          json: {
            ships: [{ id: "B", inEca: true, zoneId: "yangtze", zoneName: "장강 하구 ECA", coverage: 0, band: "danger", sogKn: 12.1, from: "부산", to: "상하이", arrived: false }],
          },
        });
      });
      await page.emulateMedia({ colorScheme: "light" });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
      // 체인 값을 읽기 전 화면에도 다른 배 이름이 한 번이라도 보였는지 적는다(데모 자산으로 먼저 그리면 보인다)
      await page.addInitScript(() => {
        const w = window as unknown as { __bvSeenShips: string[] };
        w.__bvSeenShips = [];
        new MutationObserver(() => {
          const t = document.querySelector("h1")?.textContent ?? "";
          if (t && !w.__bvSeenShips.includes(t)) w.__bvSeenShips.push(t);
        }).observe(document, { subtree: true, childList: true, characterData: true });
      });
      await installTestWallet(page, investor);

      await page.goto(`${BASE}/subscribe`);
      await connectTestWallet(page);
      // 체인에서 읽은 뒤에만 보이는 값: 이 지갑이 청약한 3,000 USDC(데모 환율 1,400원)가 연간 한도에 잡힌다.
      // 읽기 전 화면은 배 칸을 「읽는 중…」으로 두므로, 아래 배 확인은 체인 값을 본다
      await expect(page.getByText("4,200,000 / 100,000,000원")).toBeVisible({ timeout: 30_000 });
      const title = page.getByRole("heading", { level: 1 });

      if (c.key === "listed") {
        await expect(title).toHaveText("영도 파이오니어 스크러버 리스");
        await expect(page.getByText("컨테이너선 · IMO 9800002")).toBeVisible();
        await expect(page.getByTestId("ship-now")).toBeVisible();
        // 내 배(B)가 ECA에 들어갔다는 알림
        const modal = page.getByTestId("alert-modal");
        await expect(modal).toHaveAttribute("data-alert-kind", "eca", { timeout: 20_000 });
        await expect(modal).toContainText("영도 파이오니어");
        await shotPage("eca-alert");
        await page.keyboard.press("Escape");
        await expect(modal).toHaveCount(0);
        await expect(page.getByTestId("ship-not-on-map")).toHaveCount(0);
        await shotPage("page");
        expect(warnings.filter((w) => w.includes("[lease]"))).toEqual([]);
        return;
      }

      await expect(title).toHaveText("Haeundae Star 스크러버 리스");
      // 체인 값을 읽은 뒤에도 배 B가 ECA에 있다는 응답을 두 번 더 받는다. 그래도 내 배 알림이 없어야 한다
      const polled = shipPolls;
      await expect.poll(() => shipPolls, { timeout: 20_000 }).toBeGreaterThanOrEqual(polled + 2);
      await shotPage("page");
      await expect(page.getByText("영도 파이오니어")).toHaveCount(0);
      const seen = await page.evaluate(() => (window as unknown as { __bvSeenShips: string[] }).__bvSeenShips);
      expect(seen.filter((t) => t.includes("영도 파이오니어"))).toEqual([]);
      await expect(page.getByText("부산 → 상하이")).toHaveCount(0);
      await expect(page.getByText("지도에 없는 선박").first()).toBeVisible();
      await expect(page.getByText("IMO 9876543").first()).toBeVisible();
      await expect(page.getByTestId("ship-now")).toHaveCount(0);
      await expect(page.getByTestId("ship-not-on-map")).toBeVisible();
      await expect(page.getByTestId("alert-modal")).toHaveCount(0);
      // 돈 정보는 그대로: 투자 칸이 보이고, 연간 한도에 청약한 금액이 잡혀 있다(위에서 기다린 값)
      await expect(page.getByTestId("amount")).toBeVisible();
      await expect(page.getByText("4,200,000 / 100,000,000원")).toBeVisible();
      expect(warnings.some((w) => w.includes("지도에 없는 선박") && w.includes("9876543") && w.includes("Haeundae Star"))).toBe(true);

      async function shotPage(name: string) {
        if (!SHOTS) return;
        await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }); // next dev 표시는 찍지 않는다
        await page.screenshot({ path: `${SHOTS}/vessel-${c.key}-${name}-1440.png`, fullPage: true });
      }
    });
  });
}
