import { defineConfig, devices } from "@playwright/test";

// 투자자 화면 기능 테스트. 웹은 3101에서 돈다(이미 떠 있으면 그대로 쓴다).
// 체인 시나리오(e2e/chain)는 로컬 validator와 lease_monitor가 필요하다: e2e/README.md
const PORT = Number(process.env.WEB_PORT ?? 3101);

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
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: false } },
  ],
  // 체인 시험은 리스를 만든 뒤 그 주소로 웹을 직접 띄운다(e2e/chain/investor-flow.spec.ts)
  webServer:
    process.env.E2E_MODE === "chain"
      ? undefined
      : {
          command: `pnpm exec next dev -p ${PORT}`,
          url: `http://localhost:${PORT}/subscribe`,
          reuseExistingServer: true,
          timeout: 120_000,
        },
});
