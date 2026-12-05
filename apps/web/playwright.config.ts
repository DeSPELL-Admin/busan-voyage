import { defineConfig, devices } from "@playwright/test";

// 투자자 화면 기능 테스트. 웹은 3101에서 돈다(이미 떠 있으면 그대로 쓴다).
// 체인 시나리오(e2e/chain)는 로컬 validator와 lease_monitor가 필요하다: e2e/README.md
const PORT = Number(process.env.WEB_PORT ?? 3101);
const CHAIN = process.env.E2E_MODE === "chain";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: process.env.E2E_OUT ?? "test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  // E2E_MODE로 묶음을 고른다(시험 파일 안에서 건너뛰지 않는다).
  //   없음: 데모 모드 화면 시험을 1280·390으로 / chain: 로컬 validator 시나리오 한 번(장면마다 1280·390을 함께 찍는다)
  projects: CHAIN
    ? [{ name: "chain", testMatch: "chain/**/*.spec.ts", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } } }]
    : [
        { name: "desktop", testIgnore: "chain/**", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } } },
        { name: "phone", testIgnore: "chain/**", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: false } },
      ],
  // 체인 시험은 리스를 만든 뒤 그 주소로 웹을 직접 띄운다(e2e/chain/investor-flow.spec.ts)
  webServer:
    CHAIN
      ? undefined
      : {
          command: `pnpm exec next dev -p ${PORT}`,
          url: `http://localhost:${PORT}/subscribe`,
          reuseExistingServer: true,
          timeout: 120_000,
        },
});
