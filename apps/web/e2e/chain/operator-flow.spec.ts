// 운영자 화면 기능 테스트(DES-888): 로컬 validator에서 운영자 창(/operator)과 투자자 창(/reserve)을 나란히 두고
// 운영자가 정상 → 지연 → 미입금을 화면 단추로 기록하면 투자자 창이 따라 바뀌는지 본다. 운영자가 아닌 지갑은 단추가 꺼진다.
//
// 돌리기(e2e/README.md 「운영자 화면」): validator를 lease_monitor와 함께 띄운 뒤
//   E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 pnpm e2e chain/operator-flow
// 운영자 키·투자자 키는 모두 이 프로세스 메모리에서 새로 만든다. 파일로 쓰지 않는다.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { fetchLeaseAsset } from "@busan-voyage/client";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { Keypair } from "@solana/web3.js";
import { connectTestWallet, installTestWallet } from "../test-wallet";
import { type DemoLease, localConnection, setupDemoLease, subscribeAs, USDC } from "./localnet";

const RPC = process.env.E2E_RPC ?? "http://127.0.0.1:8989";
const PORT = Number(process.env.WEB_PORT ?? 3101);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS;
const WEB_DIR = path.resolve(__dirname, "../..");
const webLog = path.join(process.env.E2E_OUT ?? path.join(WEB_DIR, "test-results"), "operator-web.log");
/** 나란히 찍을 창 하나의 크기 */
const WIN = { width: 960, height: 1150 };

test.describe.configure({ mode: "serial" });

let web: ChildProcess | null = null;
let demo: DemoLease;
const investor = Keypair.generate();
const others = Keypair.generate();
/** 리스와 상관없는 지갑(운영자도 투자자도 아님) */
const stranger = Keypair.generate();

/** 띄우기 전에 그 포트가 비었는지 본다. 다른 웹이 답하면 그 웹을 이 시험의 웹으로 알고 시험하게 된다 */
async function assertPortFree(url: string) {
  const answered = await fetch(url).then(
    () => true,
    () => false,
  );
  if (answered) throw new Error(`포트 ${PORT}에서 이미 다른 웹이 답한다. 그 웹을 끄거나 WEB_PORT를 바꿔라: ${url}`);
}

/** 띄운 웹이 뜰 때까지 기다린다. 그 프로세스가 먼저 끝나면(포트가 이미 쓰임 등) 바로 실패한다 */
async function waitForWeb(url: string, ms: number, proc: ChildProcess) {
  const state = { exited: proc.exitCode !== null ? `코드 ${proc.exitCode}` : null };
  proc.once("exit", (code, signal) => (state.exited = `코드 ${code ?? signal}`));
  const dead = () => new Error(`띄운 next dev가 ${state.exited}로 끝났다(포트 ${PORT}가 이미 쓰이는지 보라). 웹 로그: ${webLog}`);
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
    if (status >= 500) throw new Error(`웹이 ${status}로 답했다. 웹 로그: ${webLog}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`웹이 ${ms / 1000}초 안에 뜨지 않았다: ${url}`);
}

test.beforeAll(async ({}, info) => {
  info.setTimeout(300_000);
  await assertPortFree(BASE); // 리스를 만들기 전에 먼저 본다
  const conn = await localConnection(RPC);
  demo = await setupDemoLease(conn, {
    investors: [
      { wallet: investor.publicKey, usdc: 5_000n * USDC },
      { wallet: others.publicKey, usdc: 30_000n * USDC },
    ],
  });
  // 팔린 30,000개 중 내 3,000개 = 10%
  await subscribeAs(demo, others, 27_000n);
  await subscribeAs(demo, investor, 3_000n);

  mkdirSync(path.dirname(webLog), { recursive: true });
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
  await waitForWeb(`${BASE}/operator`, 180_000, web);
});

test.afterAll(() => {
  if (web?.pid) {
    try {
      process.kill(-web.pid, "SIGTERM"); // next dev와 그 자식까지
    } catch {
      // 이미 끝났다
    }
  }
});

/** 이 시험이 연 창들. 시험마다 닫는다(지갑 창이 남아 validator·/api/ships를 계속 읽지 않게) */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

/** 시험 지갑을 단 새 창(따로 된 브라우저 맥락: 저장소·지갑이 섞이지 않는다) */
async function openWindow(browser: Browser, wallet: Keypair, url: string, errors: string[]): Promise<Page> {
  const ctx = await browser.newContext({ viewport: WIN });
  opened.push(ctx);
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${url}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  // AIS 재생 서버는 띄우지 않는다. 배 B를 정상 항해로 답한다
  await page.route("**/api/ships", (r) =>
    r.fulfill({ json: { ships: [{ id: "B", inEca: false, zoneId: null, zoneName: null, coverage: 2.4, band: "safe", sogKn: 14.2, from: "부산", to: "상하이", arrived: false }] } }),
  );
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  await installTestWallet(page, wallet);
  await page.goto(url);
  await connectTestWallet(page);
  await expect(page.getByText("체인에서 읽는 중…")).toHaveCount(0);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }); // next dev 표시는 찍지 않는다
  return page;
}

/** 운영자 창과 투자자 창을 한 장에 나란히 */
async function sideBySide(browser: Browser, name: string, left: Page, right: Page) {
  if (!SHOTS) return;
  const [a, b] = await Promise.all([left.screenshot(), right.screenshot()]);
  const page = await browser.newPage({ viewport: { width: WIN.width * 2 + 24, height: WIN.height + 56 } });
  const img = (buf: Buffer, label: string) =>
    `<figure><figcaption>${label}</figcaption><img src="data:image/png;base64,${buf.toString("base64")}"></figure>`;
  await page.setContent(
    `<style>body{margin:0;display:flex;gap:24px;background:#2E3A59;font:16px sans-serif}figure{margin:0}figcaption{color:#fff;padding:8px 4px}img{display:block;width:${WIN.width}px}</style>` +
      img(a, "운영자 창 · /operator") +
      img(b, "투자자 창 · /reserve"),
  );
  await page.screenshot({ path: `${SHOTS}/operator-${name}.png` });
  await page.close();
}

const nextRound = async () => (await fetchLeaseAsset(demo.conn, demo.lease.address, "confirmed"))!.nextRound;

test("운영자 화면에서 정상 → 지연 → 미입금을 기록하면 투자자 창이 따라 바뀐다", async ({ browser }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  const op = await openWindow(browser, demo.operator, `${BASE}/operator`, errors);
  const inv = await openWindow(browser, investor, `${BASE}/reserve`, errors);

  await expect(op.getByTestId("op-who-status")).toContainText("운영자예요");
  await expect(op.getByTestId("op-next-round")).toContainText("1회차");
  // 보내기 전 미리보기(스크립트 --dry-run과 같은 계산): 30,000 USDC
  await expect(op.getByTestId("op-normal-dividend")).toHaveText("30,000 USDC");
  await expect(op.getByTestId("op-late-dividend")).toHaveText("21,000 USDC");
  await expect(op.getByTestId("op-late-reserve")).toHaveText("9,000 USDC");
  await expect(op.getByTestId("op-missed-dividend")).toHaveText("0 USDC");
  await sideBySide(browser, "00-before", op, inv);

  // ── 정상 입금 ─────────────────────────────
  await op.getByTestId("op-record-normal").click();
  await expect(op.getByTestId("op-done")).toContainText("1회차 정상 입금을 기록했어요", { timeout: 40_000 });
  await expect(op.getByTestId("op-done").getByTestId("tx-link")).toBeVisible();
  expect(await nextRound()).toBe(1);
  await expect(op.getByTestId("op-next-round")).toContainText("2회차");
  await expect(inv.getByTestId("reserve-round-1")).toContainText("정상 입금", { timeout: 20_000 });
  await expect(inv.getByTestId("reserve-round-1")).toContainText("3,000 USDC");
  await sideBySide(browser, "01-normal", op, inv);

  // ── 지연 입금: 투자자 창에 알림 띠(「자세히」로 모달)와 Reserve ─────────
  await op.getByTestId("op-tab-late").click();
  await op.getByTestId("op-record-late").click();
  await expect(op.getByTestId("op-done")).toContainText("2회차 지연 입금을 기록했어요", { timeout: 40_000 });
  const notice = inv.getByTestId("deposit-notice");
  await expect(notice).toHaveAttribute("data-alert-kind", "late", { timeout: 20_000 });
  await notice.getByRole("button", { name: "자세히" }).click();
  const modal = inv.getByTestId("alert-modal");
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute("data-alert-kind", "late");
  await sideBySide(browser, "02-late", op, inv);
  await modal.getByRole("button", { name: "알림 닫기" }).click();
  await expect(inv.getByTestId("reserve-held")).toHaveText("900 USDC");
  await expect(inv.getByTestId("reserve-round-2")).toContainText("지연");

  // ── 미입금 ─────────────────────────────
  await op.getByTestId("op-tab-missed").click();
  await op.getByTestId("op-record-missed").click();
  await expect(op.getByTestId("op-done")).toContainText("3회차 미입금을 기록했어요", { timeout: 40_000 });
  await expect(notice).toHaveAttribute("data-alert-kind", "missed", { timeout: 20_000 });
  await notice.getByRole("button", { name: "자세히" }).click();
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute("data-alert-kind", "missed");
  await sideBySide(browser, "03-missed", op, inv);
  await modal.getByRole("button", { name: "알림 닫기" }).click();
  await expect(inv.getByTestId("reserve-round-3")).toContainText("미입금");
  await expect(op.getByTestId("op-round-3")).toContainText("미입금");
  await expect(op.getByTestId("op-round-3").getByTestId("tx-link")).toBeVisible({ timeout: 20_000 });
  expect(await nextRound()).toBe(3);

  // ── 390px ─────────────────────────────
  await op.setViewportSize({ width: 390, height: 844 });
  await op.getByTestId("op-tab-normal").click();
  await expect(op.getByTestId("op-record-normal")).toBeVisible();
  const overflow = await op.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (SHOTS) await op.screenshot({ path: `${SHOTS}/operator-04-phone.png`, fullPage: true });

  expect(errors).toEqual([]);
});

test("운영자가 아닌 지갑이면 기록 단추가 꺼지고 까닭이 보인다", async ({ browser }) => {
  const errors: string[] = [];
  const page = await openWindow(browser, stranger, `${BASE}/operator`, errors);
  await expect(page.getByTestId("op-who-status")).toContainText("운영자가 아니에요");
  await expect(page.getByTestId("op-blocked")).toContainText("이 리스의 운영자");
  for (const kind of ["normal", "late", "missed"]) await expect(page.getByTestId(`op-record-${kind}`)).toBeDisabled();
  // 까닭은 위 한 줄만. 그 지갑 잔액으로 「USDC가 모자라요」를 따로 보이지 않는다
  await expect(page.getByText("USDC가 모자라요")).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/operator-05-not-operator.png`, fullPage: true });
  expect(errors).toEqual([]);
});
