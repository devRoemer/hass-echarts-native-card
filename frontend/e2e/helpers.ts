import { expect, type Page } from "@playwright/test";
import { FIXED_NOW } from "../dev/fixtures";
import type { MountOptions } from "../dev/ha-env";

export { FIXED_NOW };

/** Opens the harness with a frozen clock. `bundle` loads the production build like HA does. */
export async function openHarness(page: Page, query = "", { bundle = true, now = FIXED_NOW, initScript }: { bundle?: boolean; now?: number; initScript?: () => void } = {}): Promise<string[]> {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  await page.clock.install({ time: now });
  if (initScript) await page.addInitScript(initScript);
  await page.goto(`/?empty=1${bundle ? "&bundle=1" : ""}${query}`);
  await page.waitForFunction(() => (window as any).__ready === true);
  return errors;
}

/** Mounts a card; returns its index for `inspect`, or the config error. */
export async function mount(page: Page, config: Record<string, unknown>, options: MountOptions = {}): Promise<{ index: number; error?: string }> {
  return page.evaluate(
    ({ config, options }) => {
      const w = window as any;
      w.__mounted ??= [];
      const m = w.__env.mount(config, options);
      w.__mounted.push(m);
      return { index: w.__mounted.length - 1, error: m.error };
    },
    { config, options },
  );
}

/** Advances the fake clock in steps until the card has rendered with all sources loaded. */
export async function settle(page: Page, index: number, maxMs = 10_000): Promise<void> {
  for (let waited = 0; waited <= maxMs; waited += 500) {
    const done = await page.evaluate((i) => {
      const el = (window as any).__mounted[i].el;
      if (!el?.chart) return false;
      const sources = [...el.sources.values()];
      // Live data waits for the next pixel of the chart (up to a minute on long spans); that counts as settled.
      const dataPaced = el.renderTimer !== undefined && !el.dirtyOptions && !el.urgentData && el.renderAt - Date.now() > 1500;
      // A zoom or pan that has not settled yet (ZOOM_SETTLE), or data before the span on its way, still redraws.
      if (el.zoomTimer !== undefined) return false;
      if ([...el.past.values()].some((loaders: any[]) => loaders.some((l) => l.loading))) return false;
      return sources.every((s: any) => s.loaded) && !el.rendering && !el.dirtyOptions && (dataPaced || (el.renderTimer === undefined && !el.dirtyData));
    }, index);
    if (done) return;
    await page.clock.runFor(500);
  }
  throw new Error(`card ${index} did not settle`);
}

export interface Inspection {
  /** The data of each series as the card handed it to ECharts. */
  series: unknown[];
  /** Series types after the card filled them in. */
  types: string[];
  legend: string[];
  /** All text the SVG shows (axis labels, titles, legend, labels). */
  text: string;
  warnings: string[];
  fatal?: string;
  height: number;
  svgHeight: number;
  /** Data items ECharts holds per series (after dataZoom filtering). */
  drawn: number[];
  axes: { x: number; y: number };
}

export async function inspect(page: Page, index: number): Promise<Inspection> {
  return page.evaluate((index) => {
    const el = (window as any).__mounted[index].el;
    const root: ShadowRoot = el.shadowRoot;
    const chart = el.chart;
    const option = chart?.getOption() ?? {};
    const model = chart?.getModel();
    const svg = root.querySelector("#chart svg") as SVGSVGElement | null;
    const legendModel = model?.getComponent("legend");
    const series: any[] = option.series ?? [];
    return {
      series: series.map((s) => s.data),
      types: series.map((s) => s.type),
      legend: legendModel && legendModel.get("show") !== false ? legendModel.getData().map((d: any) => d.get("name")) : [],
      text: [...(svg?.querySelectorAll("text") ?? [])].map((t) => t.textContent ?? "").join("\n"),
      warnings: el._warnings,
      fatal: el._fatal,
      height: Math.round((root.querySelector("#chart") as HTMLElement).getBoundingClientRect().height),
      svgHeight: svg ? Math.round(svg.getBoundingClientRect().height) : 0,
      drawn: series.map((_, i) => model?.getSeriesByIndex(i)?.getData().count() ?? 0),
      axes: { x: (option.xAxis ?? []).length, y: (option.yAxis ?? []).length },
    };
  }, index);
}

export function expectNoErrors(errors: string[]): void {
  expect(errors.filter((e) => !e.includes("favicon"))).toEqual([]);
}
