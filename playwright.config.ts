import { defineConfig, devices } from "@playwright/test"

const chromiumExecutable = process.env["E2E_CHROMIUM_EXECUTABLE"]

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: "docs/adr/evidence/blackbox/playwright-report.json"
      }
    ],
    [
      "html",
      {
        outputFolder: "docs/adr/evidence/blackbox/html-report",
        open: "never"
      }
    ]
  ],
  outputDir: "docs/adr/evidence/blackbox/test-results",
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        ...(chromiumExecutable === undefined
          ? {}
          : { launchOptions: { executablePath: chromiumExecutable } })
      }
    }
  ]
})
