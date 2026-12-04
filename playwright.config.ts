import { chromium, defineConfig } from "@playwright/test";

// The full Chromium build renders WebGL at a usable frame rate on macOS.
// The headless shell's software rendering makes held-key walks unreliable.
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? chromium.executablePath();

export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.e2e.ts",
  // The WebGL office is CPU-heavy. Running several browsers at once makes
  // keyboard-held walks lose frames and turn into flaky coordinate checks.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://localhost:5173",
    headless: true,
    viewport: { width: 1600, height: 900 },
    launchOptions: executablePath ? { executablePath } : undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
