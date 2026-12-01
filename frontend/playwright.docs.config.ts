import { defineConfig } from "@playwright/test";

// Renders the README screenshots (npm run docs:screenshot). Not part of the test run.
export default defineConfig({
  testDir: "docs-shots",
  testMatch: "*.shot.ts",
  reporter: "list",
  use: {
    baseURL: "http://localhost:5179",
    timezoneId: "Europe/Berlin",
    locale: "en-US",
    deviceScaleFactor: 2,
    viewport: { width: 1240, height: 1200 },
  },
  webServer: {
    command: "npm run build && npx vite --config vite.dev.config.ts --port 5179",
    url: "http://localhost:5179/?empty=1",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
