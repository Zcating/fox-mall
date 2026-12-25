import { defineConfig, devices } from "@playwright/test"

const chromiumExecutable = process.env["E2E_CHROMIUM_EXECUTABLE"]
const evidenceRoot = process.env["E2E_EVIDENCE_ROOT"] ?? "docs/adr/evidence/closed-loop"

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  timeout: 900_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: `${evidenceRoot}/playwright-report.json`
      }
    ],
    [
      "html",
      {
        outputFolder: `${evidenceRoot}/html-report`,
        open: "never"
      }
    ]
  ],
  outputDir: `${evidenceRoot}/test-results`,
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 20_000,
    navigationTimeout: 45_000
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
