// Writes docs/images/showcase-dark.png and showcase-light.png from dev/showcase.ts.

import { test } from "@playwright/test";
import { FIXED_NOW } from "../dev/fixtures";

for (const theme of ["dark", "light"] as const) {
  test(`showcase ${theme}`, async ({ page }) => {
    await page.clock.install({ time: FIXED_NOW });
    await page.goto(`/?bundle=1&showcase=1${theme === "dark" ? "&dark=1" : ""}`);
    await page.waitForFunction(() => (window as any).__ready === true);
    // Data, ECharts and every chart: run the frozen clock until all cards have drawn.
    for (let i = 0; i < 40; i++) {
      const done = await page.evaluate(() =>
        [...document.querySelectorAll("hass-echarts-native-card")].every((el: any) => el.chart && !el.rendering && !el.dirtyData && !el.dirtyOptions),
      );
      if (done) break;
      await page.clock.runFor(500);
    }
    await page.addStyleTag({ content: "body > p { display: none !important; } body { margin: 24px !important; }" });
    await page.clock.runFor(1500);
    await page.locator("#cards").screenshot({ path: `../docs/images/showcase-${theme}.png` });
  });
}
