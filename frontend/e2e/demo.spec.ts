// The live demo (demo/), built like the GitHub Pages deployment: every card draws, the editor and the card picker work.
// A push to main publishes the demo, so a broken demo would go live without these tests.

import { expect, test, type Page } from "@playwright/test";

const DEMO = "http://localhost:5181/";

/** Console errors and uncaught exceptions of the page. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

/**
 * The state of every card below `root` (a selector in the demo app's shadow root): drawn (an ECharts instance with
 * series), its warnings, and the config errors of the demo's error card.
 */
const cardStates = (page: Page, root: string) =>
  page.evaluate((root) => {
    // ECharts and the card load first; the app comes after them.
    const app = document.querySelector("demo-app")?.shadowRoot;
    if (!app) return [];
    const deep = (node: ParentNode, sel: string): Element[] => {
      const found = [...node.querySelectorAll(sel)];
      for (const el of node.querySelectorAll("*")) if (el.shadowRoot) found.push(...deep(el.shadowRoot, sel));
      return found;
    };
    const scope: ParentNode[] = root ? deep(app, root).map((el) => el.shadowRoot ?? el) : [app];
    const hosts = scope.flatMap((s) => deep(s, "demo-card"));
    return hosts.map((host) => {
      const card = host.querySelector("hass-echarts-native-card") as any;
      if (!card) return { drawn: false, error: host.textContent?.trim().slice(0, 200) ?? "no card" };
      const series = card.chart?.getOption?.()?.series ?? [];
      const warnings = [...(card.shadowRoot?.querySelectorAll(".warning") ?? [])].map((w: Element) => w.textContent);
      return { drawn: series.length > 0, warnings };
    });
  }, root);

async function allDrawn(page: Page, root = ""): Promise<number> {
  await expect
    .poll(async () => {
      const states = await cardStates(page, root);
      return states.length > 0 && states.every((s) => s.drawn) ? "drawn" : JSON.stringify(states.filter((s) => !s.drawn));
    }, { timeout: 30_000 })
    .toBe("drawn");
  const states = await cardStates(page, root);
  expect(states.flatMap((s) => s.warnings ?? [])).toEqual([]);
  return states.length;
}

const app = (page: Page) => page.locator("demo-app");

// Tall enough for every card to be on screen: the card draws only what is visible.
test.use({ viewport: { width: 1400, height: 6000 } });

for (const { lang, dark } of [
  { lang: "en", dark: false },
  { lang: "de", dark: true },
]) {
  test(`every card of the demo dashboard draws (${lang}, ${dark ? "dark" : "light"})`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(`${DEMO}?lang=${lang}&dark=${dark ? 1 : 0}`);
    expect(await allDrawn(page)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });
}

test("a demo card opens in the editor, switches to YAML and back, and saves", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`${DEMO}?lang=en`);
  const count = await allDrawn(page);
  await app(page).locator("ha-icon-button.pencil").click();
  await app(page).locator(".overlay").first().click();
  const dialog = app(page).locator("demo-edit-dialog");
  await expect(dialog.locator("hass-echarts-native-card-editor")).toBeAttached();
  await allDrawn(page, "demo-edit-dialog");
  await dialog.locator("button.wide").click();
  await expect(dialog.locator("ha-yaml-editor")).toBeAttached();
  await dialog.locator("button.wide").click();
  await expect(dialog.locator("hass-echarts-native-card-editor")).toBeAttached();
  await dialog.locator("button.filled").click();
  await expect(dialog).toHaveCount(0);
  expect(await allDrawn(page)).toBe(count);
  expect(errors).toEqual([]);
});

test("every example of the card picker has its picture and draws in the editor; a picked one is added", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto(`${DEMO}?lang=en`);
  const count = await allDrawn(page);
  await app(page).locator("ha-icon-button.pencil").click();
  const picker = app(page).locator("demo-card-picker");
  const dialog = app(page).locator("demo-edit-dialog");
  const openPicker = async () => {
    await app(page).locator("button.add").first().click();
    await expect(picker.locator("button.tile").nth(1)).toBeAttached();
  };
  await openPicker();
  // The first tile is the empty card (drawn live), the others are the examples (examples/*.yaml) with their pictures.
  await allDrawn(page, "demo-card-picker");
  const tiles = await picker.locator("button.tile").count();
  expect(tiles).toBeGreaterThan(10);
  const images = picker.locator("button.tile img");
  for (let i = 0; i < (await images.count()); i++) {
    await images.nth(i).scrollIntoViewIfNeeded();
    await expect.poll(() => images.nth(i).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  for (let i = 1; i < tiles; i++) {
    if (i > 1) await openPicker();
    const title = await picker.locator("button.tile .name").nth(i).textContent();
    await picker.locator("button.tile").nth(i).click();
    await test.step(`example "${title}"`, () => allDrawn(page, "demo-edit-dialog"));
    if (i < tiles - 1) {
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  }
  // The last one is saved.
  await dialog.locator("button.filled").click();
  await expect(dialog).toHaveCount(0);
  expect(await allDrawn(page)).toBe(count + 1);
  expect(errors).toEqual([]);
});
