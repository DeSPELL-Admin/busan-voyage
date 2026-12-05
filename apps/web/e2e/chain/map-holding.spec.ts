// 지도 패널의 「내 보유」를 지갑의 실제 SBL 보유로(DES-940).
// 로컬 validator에 영도 파이오니어(IMO 9800002, 지도 배 B) 리스를 만들고, 지도에서 지갑을 연결해 청약한 뒤
// 지도로 돌아와 그 배 패널에 산 수량·다음 배당일·예상 배당(체인 값)이 보이는지, 다른 배는 「보유 없음」인지 본다.
//
// 돌리기(e2e/README.md): validator를 lease_monitor와 함께 띄운 뒤
//   E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 pnpm e2e chain/map-holding
// 이 시험이 리스를 새로 만들고, 그 주소로 웹(next dev)을 직접 띄운다(NEXT_PUBLIC_ 값은 띄울 때 박히므로).
// AIS 재생 서버는 띄우지 않고 흉내 낸다(e2e/map-mock.ts). 키는 모두 이 프로세스 메모리에서 새로 만든다.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { fetchInvestorRecord } from "@busan-voyage/client";
import { expect, type Page, test } from "@playwright/test";
import { Keypair } from "@solana/web3.js";
import { mockVoyageServer, openMap, pickShip } from "../map-mock";
import { TEST_WALLET_NAME, installTestWallet } from "../test-wallet";
import { type DemoLease, depositNext, localConnection, setupDemoLease, subscribeAs, USDC } from "./localnet";

const RPC = process.env.E2E_RPC ?? "http://127.0.0.1:8989";
const PORT = Number(process.env.WEB_PORT ?? 3101);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS;
const WEB_DIR = path.resolve(__dirname, "../..");
const OUT = process.env.E2E_OUT ?? path.join(WEB_DIR, "test-results");
/** 시험이 띄운 웹(next dev) 출력. 리스·RPC 주소 말고 비밀은 없다 */
const webLog = path.join(OUT, "map-holding-web.log");

test.describe.configure({ mode: "serial" });

let web: ChildProcess | null = null;
let demo: DemoLease;
const investor = Keypair.generate();
const others = Keypair.generate();

/** 띄운 웹이 뜰 때까지 기다린다. 그 프로세스가 먼저 끝나면(포트가 이미 쓰임 등) 바로 실패한다 */
async function waitForWeb(url: string, ms: number, proc: ChildProcess) {
  let exited: string | null = null;
  proc.once("exit", (code, signal) => (exited = `코드 ${code ?? signal}`));
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (exited) throw new Error(`띄운 next dev가 ${exited}로 끝났다(포트 ${PORT}가 이미 쓰이는지 보라). 웹 로그: ${webLog}`);
    let status = 0;
    try {
      status = (await fetch(url)).status;
    } catch {
      // 아직 안 떴다
    }
    if (status >= 200 && status < 300) return;
    if (status >= 500) throw new Error(`웹이 ${status}로 답했다. 웹 로그: ${webLog}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`웹이 ${ms / 1000}초 안에 뜨지 않았다: ${url}`);
}

test.beforeAll(async ({}, info) => {
  info.setTimeout(300_000);
  // 앞 시험이나 개발자의 웹이 같은 포트에 남아 있으면 그 웹을 시험하게 되니 먼저 멈춘다
  const answered = await fetch(BASE).then(
    () => true,
    () => false,
  );
  if (answered) throw new Error(`포트 ${PORT}에서 이미 다른 웹이 답한다. 그 웹을 끄거나 WEB_PORT를 바꿔라`);
  const conn = await localConnection(RPC);
  demo = await setupDemoLease(conn, {
    investors: [
      { wallet: investor.publicKey, usdc: 5_000n * USDC },
      { wallet: others.publicKey, usdc: 10_000n * USDC },
    ],
  });
  // 다른 투자자 7,000개. 내가 3,000개를 사면 팔린 10,000개 중 30%가 내 몫이다
  await subscribeAs(demo, others, 7_000n);

  mkdirSync(OUT, { recursive: true });
  web = spawn(path.join(WEB_DIR, "node_modules/.bin/next"), ["dev", "-p", String(PORT)], {
    cwd: WEB_DIR,
    detached: true,
    stdio: ["ignore", openSync(webLog, "w"), openSync(webLog, "a")],
    env: {
      ...process.env,
      NEXT_PUBLIC_SOLANA_CLUSTER: "localnet",
      NEXT_PUBLIC_SOLANA_RPC_URL: RPC,
      NEXT_PUBLIC_LEASE_SOURCE: "chain",
      NEXT_PUBLIC_LEASE_ASSET: demo.lease.address.toBase58(),
    },
  });
  await waitForWeb(`${BASE}/subscribe`, 180_000, web);
});

test.afterAll(async () => {
  if (!web?.pid || web.exitCode !== null || web.signalCode !== null) return;
  const exited = new Promise((r) => web!.once("exit", r));
  try {
    process.kill(-web.pid, "SIGTERM"); // next dev와 그 자식까지
  } catch {
    return; // 이미 끝났다
  }
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15_000))]);
});

async function shot(page: Page, name: string, phone = false) {
  if (!SHOTS) return;
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }); // next dev 표시는 찍지 않는다
  await page.screenshot({ path: `${SHOTS}/map-holding-${name}-1440.png` });
  if (!phone) return;
  await page.setViewportSize({ width: 360, height: 780 });
  await page.waitForTimeout(800); // 좁은 화면 배치로 다시 그린다
  // 좁은 화면의 패널은 높이 40%에서 스크롤된다. 내 보유 칸이 보이게 내린다
  await page.getByTestId("ship-hold").evaluate((e) => e.scrollIntoView({ block: "end" }));
  await page.screenshot({ path: `${SHOTS}/map-holding-${name}-360.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
}

const SAMPLE_DIGITS = /1,200 토큰|800 토큰|₩38,400|₩25,600/;

test("지갑 없음 → 지도에서 연결 → 청약 3,000 → 지도 영도 파이오니어 패널에 체인 보유, 다른 배는 보유 없음", async ({ page }) => {
  // 지도(3D)를 두 번 띄우고 next dev가 화면 셋을 처음 컴파일한다. 기본 120초로는 모자랄 때가 있다
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  await mockVoyageServer(page);
  await installTestWallet(page, investor);

  // ── ① 지갑 없음: 샘플 숫자 대신 연결 안내와 연결 단추 ─────────────
  await page.goto(`${BASE}/`);
  await openMap(page);
  await expect(page.locator("#fleet .ttl")).toHaveText("리스 선박");
  await expect(page.locator("#fleet .note")).toHaveText("지갑을 연결하면 내 보유가 보여요.");
  await pickShip(page, "B");
  const hold = page.getByTestId("ship-hold");
  await expect(hold).toContainText("지갑을 연결하면 내 보유가 보여요");
  await expect(page.locator("#ship")).not.toContainText(SAMPLE_DIGITS);
  await expect(page.locator("#ship #sub")).toHaveText("청약하기", { timeout: 20_000 }); // 리스를 읽으면 리스 배에만
  await shot(page, "01-no-wallet");

  // 패널의 「지갑 연결」로 지갑을 고른다. 아직 산 것이 없으니 「보유 없음」
  await hold.getByRole("button", { name: "지갑 연결" }).click();
  await page.getByRole("button", { name: new RegExp(TEST_WALLET_NAME) }).click();
  await expect(hold).toContainText("보유 없음", { timeout: 30_000 });
  await expect(hold).toContainText("청약하면 다음 회차부터 배당이 생겨요.");
  // 연결하면 「지갑 연결」 단추가 사라진다. 고르기 창이 초점을 돌려준 그 단추 대신 보유 칸으로 초점이 남는다(body로 떨어지지 않는다)
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("ship-hold");

  // ── 청약 3,000개(패널의 「청약하기」로 청약 화면에 간다) ─────────────
  await page.locator("#ship #sub").click();
  await expect(page).toHaveURL(/\/subscribe$/);
  await page.getByTestId("amount").fill("4,200,000"); // 3,000 USDC(데모 환율 1,400원) = SBL 3,000개
  for (const i of [1, 2, 3]) await page.getByTestId(`risk-${i}`).check();
  await expect(page.getByTestId("pay")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("pay").click();
  await expect(page.getByText("청약했어요!")).toBeVisible({ timeout: 40_000 });
  expect((await fetchInvestorRecord(demo.conn, demo.lease.address, investor.publicKey, "confirmed"))?.tokens).toBe(3_000n);
  // 운영자가 1회차 리스료 30,000 USDC를 정상 입금한다. 내 몫 30% = 9,000 USDC
  await depositNext(demo, "normal");

  // ── ② 지도로 돌아오면 영도 파이오니어 패널에 산 수량·다음 배당일·예상 배당 ─────────────
  await page.getByRole("link", { name: "항해 지도" }).click();
  await openMap(page);
  await expect(page.locator("#fleet .note")).toHaveText("내 보유는 연결한 지갑의 체인 값이에요.");
  await pickShip(page, "B");
  await expect(hold.locator(".big")).toHaveText("3,000 토큰", { timeout: 30_000 });
  await expect(hold).toContainText("내 보유 · SBL-B");
  // 다음 배당은 시험 리스의 2회차. 0회차를 150일 전으로 둔 리스라 마감이 이미 지나 「입금 대기」로 보인다
  await expect(hold).toContainText(/배당 입금 대기 · \d{4}년 \d{1,2}월 \d{1,2}일 마감/);
  await expect(hold).toContainText("예상 9,000 USDC (≈ ₩12,600,000)");
  // 1회차를 기록하면 리스가 청약을 닫는다. 청약 화면이 결제를 막으니 지도에서도 「추가 청약」을 보이지 않는다
  await expect(page.locator("#ship #sub")).toHaveCount(0);
  await expect(page.locator('#fleetList .sc[data-id="B"] [data-testid="fleet-hold"]')).toHaveText("내 보유 3,000");
  await expect(page.locator('#fleetList .sc[data-id="A"] [data-testid="fleet-hold"]')).toHaveCount(0);
  await expect(page.locator("#ship")).not.toContainText(SAMPLE_DIGITS);
  await shot(page, "02-held", true);

  // ── ③ 다른 배(해운대 스타)는 보유 없음, 청약 단추 없음, 샘플 숫자 없음 ─────────────
  await pickShip(page, "A");
  await expect(hold.locator(".big")).toHaveText("보유 없음");
  await expect(hold).toContainText("내 보유 · SBL-A");
  await expect(page.locator("#ship #sub")).toHaveCount(0);
  await expect(page.locator("#ship")).not.toContainText(SAMPLE_DIGITS);
  await shot(page, "03-other-ship");

  expect(errors).toEqual([]);
});
