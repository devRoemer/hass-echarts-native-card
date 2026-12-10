import { defineConfig, devices } from "@playwright/test";

// Render tests: the production bundle in Chromium with real ECharts, embedded like in an HA dashboard (dev/ha-env.ts).
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5179",
    timezoneId: "Europe/Berlin",
    locale: "en-US",
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } }],
  webServer: [
    {
      // Tests always run against a fresh build of the card.
      command: "npm run build && npx vite --config vite.dev.config.ts --port 5179",
      url: "http://localhost:5179/?empty=1",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // The live demo as GitHub Pages serves it (e2e/demo.spec.ts).
      command: "npm run demo:build && npx vite preview --config vite.demo.config.ts --port 5181 --strictPort",
      url: "http://localhost:5181/",
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
