// 체인 기능 테스트(데모 2·4·5·6단계): 로컬 validator의 lease_monitor에 시험 지갑으로 청약하고,
// 운영자 입금(정상 → 지연 → 정상 2번 → 미입금)을 스크립트로 넣으며 배당 claim·Reserve 해제까지 화면으로 한다.
//
// 돌리기(e2e/README.md): validator를 lease_monitor와 함께 띄운 뒤
//   E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 pnpm e2e
// E2E_MODE=chain일 때만 playwright.config가 이 파일을 고른다. 이 시험이 리스를 새로 만들고, 그 주소로 웹(next dev)을 직접 띄운다(NEXT_PUBLIC_ 값은 띄울 때 박히므로).
// 키는 모두 이 프로세스 메모리에서 새로 만든다. 운영자 키도, 투자자 키도 파일로 쓰지 않는다.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { fetchInvestorRecord, fetchLeaseAsset } from "@busan-voyage/client";
import { expect, type Page, test } from "@playwright/test";
import { Keypair } from "@solana/web3.js";
import { connectTestWallet, installTestWallet } from "../test-wallet";
import { type DemoLease, depositNext, localConnection, setupDemoLease, subscribeAs, USDC } from "./localnet";

const RPC = process.env.E2E_RPC ?? "http://127.0.0.1:8989";
const PORT = Number(process.env.WEB_PORT ?? 3101);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS;
const WEB_DIR = path.resolve(__dirname, "../..");
/** 시험이 띄운 웹(next dev) 출력. 리스·RPC 주소 말고 비밀은 없다 */
const webLog = path.join(process.env.E2E_OUT ?? path.join(WEB_DIR, "test-results"), "chain-web.log");

test.describe.configure({ mode: "serial" });

let web: ChildProcess | null = null;
let demo: DemoLease;
const investor = Keypair.generate();
const others = Keypair.generate();

async function waitForWeb(url: string, ms: number) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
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
  const conn = await localConnection(RPC);
  demo = await setupDemoLease(conn, {
    investors: [
      { wallet: investor.publicKey, usdc: 5_000n * USDC },
      { wallet: others.publicKey, usdc: 30_000n * USDC },
    ],
  });
  // 다른 투자자 27,000개. 내가 3,000개를 사면 팔린 30,000개 중 10%가 내 몫이다
  await subscribeAs(demo, others, 27_000n);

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
  await waitForWeb(`${BASE}/subscribe`, 180_000);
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

/** 데스크톱으로 찍고, 같은 화면을 390px로 한 번 더 찍는다 */
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }); // next dev 표시는 찍지 않는다
  await page.screenshot({ path: `${SHOTS}/chain-desktop-${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${SHOTS}/chain-phone-${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 860 });
}

/**
 * 거래 단추를 누르기 전에 건다. 화면이 바뀔 때마다(React가 그린 뒤) 결과 문구가 보이는 순간의 단추 글자와 숫자를 적는다.
 * 결과 문구가 보이는 모든 순간에 「지갑 서명을 기다리는 중…」이 없고 숫자가 이미 새 값인지 본다(DES-887).
 */
async function watchResult(page: Page, okText: string, testid: string) {
  await page.evaluate(
    ({ okText, testid }) => {
      const w = window as unknown as { __bvFrames: { result: boolean; signing: boolean; value: string | null; record: boolean; seen: string }[]; __bvObs?: MutationObserver };
      w.__bvObs?.disconnect();
      w.__bvFrames = [];
      const obs = new MutationObserver(() => {
        // 보이는 것만 센다. Next는 지나온 화면을 숨긴 채 남겨 두고(Activity), 숨은 화면은 한발 늦게 다시 그린다
        const visible = (sel: string) => [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility());
        const hit = visible('[role="status"]').find((e) => e.textContent?.includes(okText) && e.querySelector('[data-testid="tx-link"]'));
        const result = !!hit;
        const buttons = visible("button").map((b) => b.textContent ?? "");
        const record = buttons.some((t) => t.includes("체인에 기록하는 중"));
        if (!result && !record) return;
        w.__bvFrames.push({
          result,
          signing: buttons.some((t) => t.includes("지갑 서명을 기다리는 중")),
          value: visible(`[data-testid="${testid}"]`)[0]?.textContent ?? null,
          record,
          // 실패했을 때 무엇이 보였는지
          seen: `${hit?.textContent ?? ""} | ${buttons.filter((t) => /기다리는 중|기록하는 중/.test(t)).join(", ")}`,
        });
      });
      obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      w.__bvObs = obs;
    },
    { okText, testid },
  );
}

/** watchResult 뒤 결과가 뜬 순간들: 서명 문구가 없고, 숫자가 처음부터 want였는지(null이면 그 요소가 없어야 함) */
async function expectSettledResult(page: Page, want: string | null) {
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __bvFrames: { result: boolean; signing: boolean; value: string | null; record: boolean; seen: string }[]; __bvObs?: MutationObserver };
    w.__bvObs?.disconnect();
    return w.__bvFrames;
  });
  const shown = frames.filter((f) => f.result);
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.filter((f) => f.signing || f.record)).toEqual([]);
  // 서명 뒤 「체인에 기록하는 중…」으로 바뀌었다
  expect(frames.some((f) => f.record)).toBe(true);
  expect(shown.map((f) => f.value).filter((v) => v !== want)).toEqual([]);
}

const record = () => fetchInvestorRecord(demo.conn, demo.lease.address, investor.publicKey, "confirmed");
const lease = () => fetchLeaseAsset(demo.conn, demo.lease.address, "confirmed");

test("청약 → 정상 입금 claim → 지연 입금 Reserve·알림 → 정상 2번 뒤 해제 → claim", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  // AIS 재생 서버(DES-869)는 이 시험에서 띄우지 않는다. 청약 대상 배 B를 정상 항해로 답한다
  await page.route("**/api/ships", (r) =>
    r.fulfill({
      json: {
        ships: [{ id: "B", inEca: false, zoneId: null, zoneName: null, coverage: 2.4, band: "safe", sogKn: 14.2, from: "부산", to: "상하이", arrived: false }],
      },
    }),
  );
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  await installTestWallet(page, investor);

  // ── 2단계: 지갑 연결 → 청약 ─────────────────────────────
  await page.goto(`${BASE}/subscribe`);
  await connectTestWallet(page);
  await expect(page.getByText("체인에서 읽는 중…")).toHaveCount(0);
  await page.getByTestId("amount").fill("4,200,000"); // 3,000 USDC(데모 환율 1,400원) = SBL 3,000개
  for (const i of [1, 2, 3]) await page.getByTestId(`risk-${i}`).check();
  const pay = page.getByTestId("pay");
  await expect(pay).toBeEnabled();
  await shot(page, "01-subscribe-ready");
  await pay.click();
  await expect(page.getByText("청약했어요!")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("status").filter({ hasText: "체인에 기록됐어요" }).getByTestId("tx-link")).toBeVisible();
  expect((await record())?.tokens).toBe(3_000n);
  await shot(page, "02-subscribed");

  // ── 4단계: 정상 입금 → 배당 받기 ───────────────────────
  await depositNext(demo, "normal");
  await page.getByRole("link", { name: "배당", exact: true }).click();
  const claimAll = page.getByTestId("claim-all");
  await expect(claimAll).toBeVisible();
  await expect(page.getByText("3,000 USDC").first()).toBeVisible();
  await shot(page, "03-dividends-normal");
  await watchResult(page, "배당을 받았어요", "claimed-total");
  await claimAll.click();
  await expect(page.getByRole("status").filter({ hasText: "받았어요" }).getByTestId("tx-link")).toBeVisible({ timeout: 40_000 });
  await expectSettledResult(page, "3,000 USDC");
  await shot(page, "03a-dividends-claimed-at-once");
  expect((await record())?.totalClaimed).toBe(3_000n * USDC);
  await expect(page.getByText("받았어요 ✓").first()).toBeVisible();
  await shot(page, "04-dividends-claimed");

  // ── 5단계: 지연 입금 → 맨 위 알림 띠 → 「자세히」로 모달 → Reserve ─────────────
  await depositNext(demo, "late");
  const notice = page.getByTestId("deposit-notice");
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toHaveAttribute("data-alert-kind", "late");
  const modal = page.getByTestId("alert-modal");
  await expect(modal).toHaveCount(0); // 띠만 뜨고 모달은 저절로 열지 않는다
  await shot(page, "05a-notice-late");
  await notice.getByRole("button", { name: "자세히" }).click();
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute("data-alert-kind", "late");
  await expect(modal).toContainText("왜?");
  await expect(modal).toContainText("지금은?");
  await expect(modal).toContainText("내 배당");
  await shot(page, "05-alert-late");
  await modal.getByRole("link", { name: "Reserve 보기" }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId("reserve-held")).toHaveText("900 USDC");
  await expect(page.getByTestId("reserve-round-2")).toContainText("지연");
  await expect(page.getByTestId("reserve-round-2").getByTestId("tx-link")).toBeVisible();
  await shot(page, "06-reserve-held");

  // ── 6단계: 정상 입금 2번 → 해제 → 받기 ─────────────────
  await depositNext(demo, "normal");
  await expect(page.getByText("정상 입금 1/2번")).toBeVisible({ timeout: 20_000 });
  await depositNext(demo, "normal");
  const release = page.getByTestId("release");
  await expect(release).toBeVisible({ timeout: 20_000 });
  await shot(page, "07-reserve-releasable");
  await watchResult(page, "보관분이 풀렸어요", "reserve-held");
  await release.click();
  await expect(page.getByRole("status").filter({ hasText: "보관분이 풀렸어요" }).getByTestId("tx-link")).toBeVisible({ timeout: 40_000 });
  await expectSettledResult(page, "0 USDC");
  await shot(page, "07a-reserve-released");
  const afterRelease = await lease();
  expect(afterRelease?.reserveBalance).toBe(0n);
  expect(afterRelease?.totalReserveReleased).toBe(9_000n * USDC);
  await expect(page.getByTestId("reserve-held")).toHaveText("0 USDC");
  // 남은 배당 2,100 + 3,000 + 3,000에 풀린 몫 900
  await expect(page.getByTestId("reserve-claim")).toHaveText("9,000 USDC 받기");
  await watchResult(page, "받았어요", "reserve-claim");
  await page.getByTestId("reserve-claim").click();
  await expect(page.getByRole("status").filter({ hasText: "받았어요" }).getByTestId("tx-link").first()).toBeVisible({ timeout: 40_000 });
  // 받은 뒤 받기 단추는 결과 문구와 같은 순간에 사라진다(옛 금액 단추가 남지 않음)
  await expectSettledResult(page, null);
  await shot(page, "08a-reserve-claimed-at-once");
  expect((await record())?.totalClaimed).toBe(12_000n * USDC);
  await expect(page.getByTestId("reserve-claim")).toHaveCount(0);
  await shot(page, "08-reserve-released-claimed");

  // ── 미입금 회차: 표에 「미입금」, 알림 모달 ───────────
  await depositNext(demo, "missed");
  await expect(notice).toHaveAttribute("data-alert-kind", "missed", { timeout: 30_000 });
  await notice.getByRole("button", { name: "자세히" }).click();
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute("data-alert-kind", "missed");
  await shot(page, "09-alert-missed");
  await modal.getByRole("button", { name: "알림 닫기" }).click();
  await expect(notice).toHaveCount(0); // 모달을 닫으면 그 회차 띠도 다시 뜨지 않는다
  await expect(page.getByTestId("reserve-round-5")).toContainText("미입금");
  await page.getByRole("link", { name: "배당", exact: true }).click();
  await expect(page.getByText("받았어요 ✓").first()).toBeVisible();
  await shot(page, "10-dividends-timeline");

  expect(errors).toEqual([]);
});
