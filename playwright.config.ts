import { defineConfig, devices } from "@playwright/test";

const PORT = 3210;
const isCI = !!process.env.CI;
const GLOBAL_STATE = /\.global\.spec\.ts$/;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", testIgnore: GLOBAL_STATE, use: { ...devices["Desktop Chrome"] } },
    {
      name: "phone",
      testIgnore: GLOBAL_STATE,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 360, height: 740 },
        isMobile: true,
        hasTouch: true,
      },
    },
    // Tests that change shared data (e.g. close every term) run alone, last.
    {
      name: "global-state",
      workers: 1, // one at a time: they change the same rows (support contacts, banks, terms)
      testMatch: GLOBAL_STATE,
      dependencies: ["desktop", "phone"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: isCI ? `npm run build && npx next start -p ${PORT}` : `npx next dev -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/register/new`,
    reuseExistingServer: !isCI,
    timeout: 180_000,
  },
});
