// 데모 모드(가짜 구현) 화면 점검: 체인 없이 화면·지갑 연결·청약 단추 조건·알림 모달·콘솔 오류를 본다.
// 웹을 NEXT_PUBLIC_LEASE_SOURCE 없이(=demo) 띄운다. E2E_MODE=chain이면 playwright.config가 이 파일을 고르지 않는다.
import { expect, test } from "@playwright/test";
import { Keypair } from "@solana/web3.js";
import { mockVoyageServer, openMap, pickShip } from "./map-mock";
import { connectTestWallet, installTestWallet } from "./test-wallet";

const SHOTS = process.env.E2E_SHOTS;

test("데모: 튜토리얼 → 지갑 연결 → 청약 → 배당 받기 → Reserve 해제", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name: string) => {
    if (!SHOTS) return;
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }); // next dev 표시는 찍지 않는다
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png`, fullPage: true });
  };
  // 서버(/api/ships)는 이 시험에서 띄우지 않으니 빈 목록으로 답한다
  await page.route("**/api/ships", (r) => r.fulfill({ json: { replay: null, ships: [] } }));
  await installTestWallet(page, Keypair.generate());

  await page.goto("/subscribe");
  const tut = page.getByRole("dialog");
  await expect(tut.getByRole("heading", { name: "배에 다는 배기가스 세탁기" })).toBeVisible();
  await shot("01-tutorial-1");
  await tut.getByRole("button", { name: "다음" }).click();
  await expect(tut.getByRole("heading", { name: "정수기 렌탈과 같은 구조예요" })).toBeVisible();
  await tut.getByRole("button", { name: "다음" }).click();
  await expect(tut.getByRole("heading", { name: "경보는 미리, 보호는 규칙대로" })).toBeVisible();
  await shot("02-tutorial-3");
  await tut.getByRole("link", { name: "청약 보러 가기" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await connectTestWallet(page);
  await page.locator(".wal").click();
  await expect(page.getByTestId("wallet-address")).toHaveText(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  await page.locator(".wal").click();

  const pay = page.getByTestId("pay");
  await page.getByTestId("quick-100000").click();
  await expect(pay).toBeDisabled();
  await page.getByTestId("risk-1").check();
  await page.getByTestId("risk-2").check();
  await expect(pay).toBeDisabled();
  await page.getByTestId("risk-3").check();
  await expect(pay).toBeEnabled();
  await shot("03-subscribe-ready");
  await pay.click();
  await expect(page.getByText("청약했어요!")).toBeVisible();
  await shot("04-subscribed");

  // 데모 시나리오의 마지막 판정 회차는 정상이라 입금 알림은 안 뜬다. 배당 화면의 「왜 보관됐나요?」로 같은 모달을 연다
  await page.getByRole("link", { name: "배당", exact: true }).click();
  await page.getByRole("button", { name: "왜 보관됐나요?" }).click();
  const modal = page.getByTestId("alert-modal");
  await expect(modal).toContainText("왜?");
  await expect(modal).toContainText("지금은?");
  await expect(modal).toContainText("내 배당");
  await shot("05-alert-late");
  await modal.getByRole("button", { name: "알림 닫기" }).click();

  await page.getByTestId("claim-all").click();
  await expect(page.getByRole("status").filter({ hasText: "데모로 처리했어요" })).toBeVisible();
  await shot("06-dividends-claimed");

  await page.getByRole("link", { name: "Reserve", exact: true }).click();
  await expect(page.getByTestId("reserve-held")).not.toHaveText("0 USDC");
  await shot("07-reserve");
  await page.getByTestId("release").click();
  await expect(page.getByTestId("reserve-held")).toHaveText("0 USDC");
  await page.getByTestId("reserve-claim").click();
  await expect(page.getByRole("status").filter({ hasText: "데모로 처리했어요" })).toBeVisible();
  await shot("08-reserve-released");

  expect(errors).toEqual([]);
});

test("데모: 경제성 알림(ECA 진입)은 「변화 없어요」 모달로 뜬다", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  let inEca = false;
  await page.route("**/api/ships", (r) =>
    r.fulfill({
      json: {
        ships: [
          { id: "B", inEca, zoneId: inEca ? "yangtze" : null, zoneName: inEca ? "장강 하구" : null, coverage: inEca ? 0 : 2.4, band: inEca ? "danger" : "safe", sogKn: 14.2, from: "부산", to: "상하이", arrived: false },
        ],
      },
    }),
  );
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  await installTestWallet(page, Keypair.generate());
  await page.goto("/subscribe");
  await connectTestWallet(page);
  await expect(page.getByTestId("ship-now")).toContainText("정상 항해 중");
  await expect(page.getByTestId("ship-now-gauge")).toHaveText("2.4×");
  await page.getByTestId("quick-100000").click();
  for (const i of [1, 2, 3]) await page.getByTestId(`risk-${i}`).check();
  await page.getByTestId("pay").click();
  await expect(page.getByText("청약했어요!")).toBeVisible();
  inEca = true;
  const modal = page.getByTestId("alert-modal");
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute("data-alert-kind", "eca");
  await expect(modal).toContainText("변화 없어요");
  // 게이지는 지도 배지와 같은 말 「ECA 안 · 쉬는 중」(DES-922, 전에는 「쉬는 중」만)
  await expect(page.getByTestId("ship-now-gauge")).toHaveText("ECA 안 · 쉬는 중");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-09-alert-eca.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test("데모: 지도 패널의 내 보유는 지금처럼 샘플 숫자와 「데모용 샘플」 안내(DES-940)", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  await mockVoyageServer(page);
  // 데모 모드는 지갑을 붙여도 샘플을 보인다
  await installTestWallet(page, Keypair.generate());
  await page.goto("/subscribe");
  await connectTestWallet(page);
  await page.getByRole("link", { name: "항해 지도" }).click();
  await openMap(page);
  await pickShip(page, "B");
  const hold = page.getByTestId("ship-hold");
  await expect(hold.locator(".big")).toHaveText("800 토큰");
  await expect(hold).toContainText("다음 배당 12/31 · 예상 ₩25,600");
  await expect(page.locator("#ship #sub")).toHaveText("추가 청약");
  await expect(page.getByTestId("fleet-hold")).toHaveCount(0);
  if (info.project.name === "desktop") {
    await expect(page.locator("#fleet .ttl")).toHaveText("내 리스 선박");
    await expect(page.locator("#fleet .note")).toHaveText("보유·배당은 데모용 샘플이에요.");
  }
  if (SHOTS) {
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-map-holding-04-demo.png` });
  }
  await pickShip(page, "A");
  await expect(hold.locator(".big")).toHaveText("1,200 토큰");
  expect(errors).toEqual([]);
});

// DES-975: 지갑 확장이 없는 사람(시험 지갑을 넣지 않음)이 「지갑 없이 체험하기」로 청약 → 배당 → Reserve까지 끝까지 간다
test("데모: 지갑 확장 없이 「지갑 없이 체험하기」로 청약 → 배당 받기 → Reserve 해제·받기(DES-975)", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name: string) => {
    if (!SHOTS) return;
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.evaluate(() => window.scrollTo(0, 0)); // 내려간 채 찍으면 머리글이 가운데 끼어 찍힌다
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-trial-${name}.png`, fullPage: true });
  };
  // 지나온 화면은 숨긴 채 DOM에 남는다(Activity). 보이는 단추만 본다
  const trialBtn = page.getByTestId("trial-wallet").filter({ visible: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/api/ships", (r) => r.fulfill({ json: { replay: null, ships: [] } }));
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));

  // 배당·Reserve의 「지갑을 연결하면…」 안내 옆에 단추가 있다
  await page.goto("/dividends");
  await expect(page.getByText("지갑을 연결하면 내 배당이 보여요.")).toBeVisible();
  await expect(trialBtn).toBeVisible();
  await shot("01-dividends-empty");
  await page.getByRole("link", { name: "Reserve", exact: true }).click();
  await expect(page.getByText("지갑을 연결하면 보관 중인 내 몫이 보여요.")).toBeVisible();
  await expect(trialBtn).toBeVisible();

  // 지갑 고르기: 설치한 지갑이 없다는 안내 아래에 체험 단추
  await page.getByRole("link", { name: "청약", exact: true }).click();
  await page.getByRole("button", { name: "지갑 연결" }).click();
  const picker = page.getByRole("dialog");
  await expect(picker).toContainText("이 브라우저에 솔라나 지갑이 없어요.");
  await expect(picker.getByTestId("trial-wallet-picker")).toBeVisible();
  await shot("02-picker-no-wallet");
  await picker.getByRole("button", { name: "닫기" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // 청약 화면의 결제 단추 아래 체험 단추 → 바로 연결, 지갑 칩에 「체험」
  await expect(trialBtn).toBeVisible();
  await shot("03-subscribe-not-connected");
  await trialBtn.click();
  await expect(page.locator(".wal").first()).toBeVisible();
  await expect(page.getByTestId("trial-mark")).toHaveText("체험");
  await expect(trialBtn).toHaveCount(0);
  await page.locator(".wal").first().click();
  await expect(page.getByTestId("wallet-address")).toHaveText(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  await expect(page.getByTestId("trial-note")).toContainText("실제 돈이 아니고");
  await page.locator(".wal").first().click();

  await page.getByTestId("quick-100000").click();
  for (const i of [1, 2, 3]) await page.getByTestId(`risk-${i}`).check();
  await expect(page.getByTestId("pay")).toBeEnabled();
  await page.getByTestId("pay").click();
  await expect(page.getByText("청약했어요!")).toBeVisible();
  await shot("04-subscribed");

  await page.getByRole("link", { name: "배당", exact: true }).click();
  await page.getByTestId("claim-all").click();
  await expect(page.getByRole("status").filter({ hasText: "데모로 처리했어요" })).toBeVisible();
  await shot("05-dividends-claimed");

  await page.getByRole("link", { name: "Reserve", exact: true }).click();
  await expect(page.getByTestId("reserve-held")).not.toHaveText("0 USDC");
  await shot("06-reserve");
  await page.getByTestId("release").click();
  await expect(page.getByTestId("reserve-held")).toHaveText("0 USDC");
  await page.getByTestId("reserve-claim").click();
  await expect(page.getByRole("status").filter({ hasText: "데모로 처리했어요" })).toBeVisible();
  await shot("07-reserve-released");

  // 새로고침하면 키가 없어져 새 체험 주소로 처음부터(데모 기록도 메모리라 같다)
  const before = await page.locator(".wal").first().getAttribute("title");
  await page.reload();
  await expect(page.getByTestId("trial-mark")).toBeVisible();
  await expect(page.locator(".wal").first()).not.toHaveAttribute("title", before ?? "");
  await page.getByRole("link", { name: "배당", exact: true }).click();
  await expect(page.getByTestId("claimed-total")).toHaveText("0 USDC");

  // 연결 끊기 → 다시 단추가 보인다
  await page.locator(".wal").first().click();
  await page.getByRole("button", { name: "연결 끊기" }).click();
  await expect(trialBtn).toBeVisible();

  expect(errors).toEqual([]);
});

// DES-975: 폰 폭 지도 화면에서도 머리글 메뉴로 청약·배당 내역·Reserve에 간다(데스크톱 메뉴는 그대로)
test("지도: 머리글 메뉴로 청약·배당 내역·Reserve에 간다(폰은 제목 아래 줄, DES-975)", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  await mockVoyageServer(page);
  await page.goto("/");
  await openMap(page);

  const nav = page.locator(".vm #hdr nav");
  await expect(nav).toBeVisible();
  for (const name of ["항해 지도", "청약", "배당 내역", "Reserve"]) await expect(nav.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 1 });
  // 메뉴 줄이 시계 패널·확대 단추·함대 목록을 덮지 않는다
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const hdr = await box(".vm #hdr");
  for (const sel of [".vm #clk", ".vm #nav", ".vm #fleet"]) {
    const b = await box(sel);
    const overlap = b.x < hdr.x + hdr.width && hdr.x < b.x + b.width && b.y < hdr.y + hdr.height && hdr.y < b.y + b.height;
    expect(overlap, `${sel}가 머리글과 겹친다`).toBe(false);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (SHOTS) {
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-map-menu.png` });
  }

  for (const [name, path, heading] of [
    ["청약", "/subscribe", /스크러버 리스/],
    ["배당 내역", "/dividends", "배당 내역"],
    ["Reserve", "/reserve", "Reserve"],
  ] as const) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    // 투자자 화면 머리글의 「항해 지도」로 돌아온다
    await page.getByRole("banner").getByRole("link", { name: "항해 지도" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(nav).toBeVisible();
  }
  expect(errors).toEqual([]);
});
