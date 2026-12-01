// Renders one card the way the README and gallery pictures show it: mock hass, fixed clock, 480 px.

import type { Page } from "@playwright/test";
import { FIXED_NOW } from "../dev/fixtures";

/** Waits until every card has drawn and nothing but paced live data is pending. */
export async function waitForCharts(page: Page): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const done = await page.evaluate(() =>
      [...document.querySelectorAll("hass-echarts-native-card")].every(
        (el: any) => el.chart && !el.rendering && !el.dirtyOptions && !el.urgentData && (!el.dirtyData || el.renderAt - Date.now() > 1500),
      ),
    );
    if (done) break;
    await page.clock.runFor(500);
  }
  await page.clock.runFor(1500);
}

/** Renders one card config at 480 px in both themes. */
export async function shoot(page: Page, config: unknown, theme: "dark" | "light", path: string): Promise<void> {
  await page.clock.install({ time: FIXED_NOW });
  await page.goto(`/?bundle=1&empty=1${theme === "dark" ? "&dark=1" : ""}`);
  await page.waitForFunction(() => (window as any).__ready === true);
  await page.addStyleTag({ content: "body > p { display: none !important; } body { margin: 16px !important; }" });
  await page.evaluate((c) => (window as any).__env.mount(c, { width: 480 }), config);
  await waitForCharts(page);
  await page.locator("#cards [data-layout]").screenshot({ path });
}
