// 체인 모드에는 「지갑 없이 체험하기」와 체험 지갑이 없다(DES-975).
// 웹을 NEXT_PUBLIC_LEASE_SOURCE=chain으로 직접 띄운다(NEXT_PUBLIC_ 값은 띄울 때 박히므로). 리스·validator는 쓰지 않는다:
// 리스 자산 주소를 비워 두면 화면은 「읽지 못했어요」로 뜨지만, 지갑 단추·고르기 창·빈 화면 안내는 그대로 그려진다.
//
// 돌리기(e2e/README.md): 3101에 다른 웹이 떠 있으면 먼저 끈다
//   E2E_MODE=chain pnpm e2e chain/trial-wallet-absent
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const PORT = Number(process.env.WEB_PORT ?? 3101);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS;
const WEB_DIR = path.resolve(__dirname, "../..");
const OUT = process.env.E2E_OUT ?? path.join(WEB_DIR, "test-results");
/** 데모 모드의 체험 지갑 이름(lib/solana/trial-wallet.ts의 TRIAL_WALLET_NAME) */
const TRIAL_WALLET_NAME = "체험 지갑(데모)";

let web: ChildProcess | null = null;

test.beforeAll(async ({}, info) => {
  info.setTimeout(240_000);
  const answered = await fetch(BASE).then(
    () => true,
    () => false,
  );
  if (answered) throw new Error(`포트 ${PORT}에서 이미 다른 웹이 답한다. 그 웹을 끄거나 WEB_PORT를 바꿔라: ${BASE}`);
  const log = path.join(OUT, "trial-absent-web.log");
  mkdirSync(OUT, { recursive: true });
  web = spawn(path.join(WEB_DIR, "node_modules/.bin/next"), ["dev", "-p", String(PORT)], {
    cwd: WEB_DIR,
    detached: true,
    stdio: ["ignore", openSync(log, "w"), openSync(log, "a")],
    env: {
      ...process.env,
      // 망에 나가지 않게 로컬 RPC(떠 있지 않아도 된다)
      NEXT_PUBLIC_SOLANA_CLUSTER: "localnet",
      NEXT_PUBLIC_SOLANA_RPC_URL: process.env.E2E_RPC ?? "http://127.0.0.1:8989",
      NEXT_PUBLIC_LEASE_SOURCE: "chain",
      NEXT_PUBLIC_LEASE_ASSET: "",
    },
  });
  const proc = web;
  let exited: string | null = null;
  proc.once("exit", (code, signal) => (exited = `코드 ${code ?? signal}`));
  const until = Date.now() + 180_000;
  for (;;) {
    if (exited) throw new Error(`띄운 next dev가 ${exited}로 끝났다. 웹 로그: ${log}`);
    const status = await fetch(`${BASE}/subscribe`).then(
      (r) => r.status,
      () => 0,
    );
    if (status >= 200 && status < 300) break;
    if (status >= 500) throw new Error(`웹이 ${status}로 답했다. 웹 로그: ${log}`);
    if (Date.now() > until) throw new Error(`웹이 180초 안에 뜨지 않았다: ${BASE}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
});

test.afterAll(async () => {
  if (!web?.pid || web.exitCode !== null || web.signalCode !== null) return;
  const exited = new Promise((r) => web!.once("exit", r));
  try {
    process.kill(-web.pid, "SIGTERM"); // next dev와 그 자식까지
  } catch {
    return;
  }
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15_000))]);
});

test("체인 모드: 「지갑 없이 체험하기」 단추와 체험 지갑이 없다", async ({ page }) => {
  await page.route("**/api/ships", (r) => r.fulfill({ json: { replay: null, ships: [] } }));
  // 데모 모드에서 체험 지갑을 골라 둔 브라우저라도(같은 주소에서 모드를 바꿔 빌드한 경우) 자동으로 붙지 않아야 한다
  await page.addInitScript((name) => {
    window.localStorage.setItem("bv.tutorial.seen", "1");
    window.localStorage.setItem("bv.walletName", JSON.stringify(name));
  }, TRIAL_WALLET_NAME);

  await page.goto("/subscribe");
  await expect(page.getByTestId("pay")).toBeVisible();
  await expect(page.getByText("데모 모드")).toHaveCount(0); // 정말 체인 모드로 떴는지
  for (const i of [1, 2, 3]) await page.getByTestId(`risk-${i}`).check();
  await expect(page.getByText("오른쪽 위 「지갑 연결」로 지갑을 먼저 연결해 주세요.")).toBeVisible();
  await expect(page.getByRole("button", { name: "지갑 연결" })).toBeVisible();
  await expect(page.getByTestId("trial-mark")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "지갑 없이 체험하기" })).toHaveCount(0);

  await page.getByRole("button", { name: "지갑 연결" }).click();
  const picker = page.getByRole("dialog");
  await expect(picker).toContainText("이 브라우저에 솔라나 지갑이 없어요.");
  await expect(picker.getByTestId("trial-choice")).toHaveCount(0);
  await expect(picker).not.toContainText(TRIAL_WALLET_NAME);
  if (SHOTS) {
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.screenshot({ path: `${SHOTS}/chain-trial-absent-picker.png` });
  }
  await picker.getByRole("button", { name: "닫기" }).click();

  for (const [link, text] of [
    ["배당", "지갑을 연결하면 내 배당이 보여요."],
    ["Reserve", "지갑을 연결하면 보관 중인 내 몫이 보여요."],
  ] as const) {
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByRole("button", { name: "지갑 없이 체험하기" })).toHaveCount(0);
  }
});
