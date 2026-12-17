// Lifecycle and interaction in a dashboard-like page: live data, throttling, theme, actions, cleanup, errors.

import { expect, test, type Page } from "@playwright/test";
import { expectNoErrors, FIXED_NOW, inspect, mount, openHarness, settle } from "./helpers";

const line = (entity: string, extra: Record<string, unknown> = {}) => ({ echarts: { series: [{ data: { ha_entity: entity } }] }, ...extra });

/**
 * Counts setOption calls on a card's chart: `data` counts data updates (merged: series data, x range, zoom window),
 * `options` full option updates (notMerge).
 */
async function countUpdates(page: Page, index: number): Promise<void> {
  await page.evaluate((i) => {
    const chart = (window as any).__mounted[i].el.chart;
    chart.__calls = { options: 0, data: 0 };
    const orig = chart.setOption.bind(chart);
    chart.setOption = (option: Record<string, unknown>, opts?: { notMerge?: boolean }) => {
      chart.__calls[opts?.notMerge ? "options" : "data"]++;
      return orig(option, opts);
    };
  }, index);
}
const calls = (page: Page, index: number) => page.evaluate((i) => (window as any).__mounted[i].el.chart.__calls, index);
const stats = (page: Page) => page.evaluate(() => ({ ...(window as any).__env.mock.stats }));
const lastPoint = async (page: Page, index: number) => {
  const info = await inspect(page, index);
  const points = info.series[0] as [number, number][];
  return points[points.length - 1];
};

/** The visible x window (after dataZoom) and the x-axis extent the card set. */
const xWindow = (page: Page, index: number) =>
  page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const [min, max] = el.chart.getModel().getComponent("xAxis", 0).axis.scale.getExtent();
    const x = el.chart.getOption().xAxis[0];
    const data = el.chart.getOption().series[0].data as [number, number][];
    return { min, max, extentMin: x.min, extentMax: x.max, points: data.length, first: data[0][0], last: data[data.length - 1][0], spanStart: el.range.start, zoomed: !!el.zoom.view };
  }, index);

/** The plot area in page coordinates. */
const plotBox = (page: Page, index: number) =>
  page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const rect = el.chart.getModel().getComponent("grid", 0).coordinateSystem.getRect();
    const box = el.shadowRoot.querySelector("#chart").getBoundingClientRect();
    return { x: box.x + rect.x, y: box.y + rect.y, width: rect.width, height: rect.height };
  }, index);

test("live updates arrive and only update the data", async ({ page }) => {
  const errors = await openHarness(page);
  const { index } = await mount(page, { span: "1h", echarts: { series: [{ data: { ha_entity: "sensor.power" } }] } });
  await settle(page, index);
  await countUpdates(page, index);
  const before = await lastPoint(page, index);
  await page.clock.runFor(30_000);
  await settle(page, index);
  const after = await lastPoint(page, index);
  expect(after[0]).toBeGreaterThanOrEqual(before[0] + 25_000);
  // The rolling x range moves along, so the new points are not cut off at the old end.
  expect((await xWindow(page, index)).max).toBeGreaterThanOrEqual(after[0]);
  const c = await calls(page, index);
  expect(c.data).toBeGreaterThan(0);
  expect(c.options).toBe(0);
  expectNoErrors(errors);
});

test("renders are throttled to one per second", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { span: "1h", echarts: { series: [1, 2, 3, 4, 5].map((n) => ({ data: { ha_entity: `sensor.cpu_${n}` } })) } });
  await settle(page, index);
  await countUpdates(page, index);
  await page.clock.runFor(60_000);
  const c = await calls(page, index);
  expect(c.data + c.options).toBeLessThanOrEqual(61);
});

test("hass updates for unrelated entities do not re-render options", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  await countUpdates(page, index);
  const s0 = await stats(page);
  await page.clock.runFor(60_000);
  const s1 = await stats(page);
  expect(s1.hassUpdates - s0.hassUpdates).toBeGreaterThan(3);
  expect((await calls(page, index)).options).toBe(0);
});

test("hass updates that change nothing the card shows skip its live values and names", async ({ page }) => {
  await openHarness(page);
  // sensor.power changes every 10 s, sensor.temp_living every 2 minutes.
  const { index } = await mount(page, { echarts: { title: { text: { ha_entity: "sensor.temp_living" } }, series: [{ data: { ha_entity: "sensor.temp_living" } }] } });
  await settle(page, index);
  await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const orig = el.computeLiveSignature.bind(el);
    el.__signatures = 0;
    el.computeLiveSignature = () => (el.__signatures++, orig());
  }, index);
  const s0 = await stats(page);
  await page.clock.runFor(60_000);
  const s1 = await stats(page);
  const signatures = await page.evaluate((i) => (window as any).__mounted[i].el.__signatures, index);
  expect(s1.hassUpdates - s0.hassUpdates).toBeGreaterThan(3);
  expect(signatures).toBeLessThanOrEqual(1);
});

test("a changed live value updates the options", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { echarts: { title: { text: { ha_entity: "sensor.power" } }, series: [{ data: { ha_entity: "sensor.temp_living" } }] } });
  await settle(page, index);
  const t0 = (await inspect(page, index)).text;
  await countUpdates(page, index);
  await page.clock.runFor(60_000);
  await settle(page, index);
  expect((await calls(page, index)).options).toBeGreaterThan(0);
  expect((await inspect(page, index)).text).not.toBe(t0);
});

test("a changed live value in a series but outside its data (a markLine) updates the options", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, {
    echarts: { series: [{ data: { ha_entity: "sensor.temp_living" }, markLine: { data: [{ yAxis: { ha_entity: "sensor.power" } }] } }] },
  });
  await settle(page, index);
  const line = () => page.evaluate((i) => (window as any).__mounted[i].el.chart.getOption().series[0].markLine.data[0].yAxis, index);
  const y0 = await line();
  await countUpdates(page, index);
  await page.clock.runFor(60_000);
  await settle(page, index);
  expect((await calls(page, index)).options).toBeGreaterThan(0);
  expect(await line()).not.toBe(y0);
});

test("a markLine at the average of the window follows zoom", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, {
    span: "24h",
    echarts: { dataZoom: [{ type: "inside" }], series: [{ data: { ha_entity: "sensor.power" }, markLine: { data: [{ yAxis: { ha_entity: "sensor.power", reduce: "avg" } }] } }] },
  });
  await settle(page, index);
  const line = () => page.evaluate((i) => (window as any).__mounted[i].el.chart.getOption().series[0].markLine.data[0].yAxis, index);
  const before = await line();
  const { max } = await xWindow(page, index);
  await page.evaluate(([i, s, e]) => (window as any).__mounted[i].el.chart.dispatchAction({ type: "dataZoom", startValue: s, endValue: e }), [index, max - 3_600_000, max] as const);
  await page.clock.runFor(300);
  await settle(page, index);
  expect(await line()).not.toBe(before);
});

test("a card that gets hass and is attached before its config still starts", async ({ page }) => {
  await openHarness(page);
  const started = await page.evaluate(() => {
    const w = window as any;
    const el = document.createElement("hass-echarts-native-card") as any;
    el.hass = w.__env.mock.hass;
    document.body.appendChild(el);
    el.setConfig({ type: "custom:hass-echarts-native-card", echarts: { series: [{ data: { ha_entity: "sensor.power" } }] } });
    const result = { running: el.running, sources: el.sources.size };
    el.remove();
    return result;
  });
  expect(started).toEqual({ running: true, sources: 1 });
});

test("legend selection survives a full options update", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, {
    echarts: { title: { text: { ha_entity: "sensor.power" } }, series: [{ data: { ha_entity: "sensor.temp_living" } }, { data: { ha_entity: "sensor.temp_outdoor" } }] },
  });
  await settle(page, index);
  const name = (await inspect(page, index)).legend[0];
  const selected = () => page.evaluate(({ i, name }) => (window as any).__mounted[i].el.chart.getModel().getComponent("legend").isSelected(name), { i: index, name });
  await page.evaluate(({ i, name }) => (window as any).__mounted[i].el.chart.dispatchAction({ type: "legendUnSelect", name }), { i: index, name });
  await countUpdates(page, index);
  // The title shows a live value: its changes rebuild the options.
  await page.clock.runFor(60_000);
  await settle(page, index);
  expect((await calls(page, index)).options).toBeGreaterThan(0);
  expect(await selected()).toBe(false);
});

test("a refresh without live updates keeps the old data until the new data is drawn", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { span: "1h", refresh: "1m", echarts: { series: [{ data: { ha_entity: "sensor.power" } }] } });
  await settle(page, index);
  const before = await lastPoint(page, index);
  // Just past the refresh: the new subscription has not answered yet.
  const untilRefresh = await page.evaluate((i) => (window as any).__mounted[i].el.startedAt + 60_000 + 10 - Date.now(), index);
  await page.clock.runFor(untilRefresh);
  expect(((await inspect(page, index)).series[0] as unknown[]).length).toBeGreaterThan(0);
  await page.clock.runFor(2000);
  await settle(page, index);
  const after = await lastPoint(page, index);
  expect(after[0]).toBeGreaterThan(before[0] + 50_000);
});

test("a changed live pie value only updates the data", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { echarts: { series: [{ type: "pie", radius: ["40%", "65%"], data: [{ ha_entity: "sensor.power" }, { ha_entity: "sensor.temp_living" }] }] } });
  await settle(page, index);
  const v0 = ((await inspect(page, index)).series[0] as any[])[0].value;
  await countUpdates(page, index);
  await page.clock.runFor(60_000);
  await settle(page, index);
  const c = await calls(page, index);
  expect(c.data).toBeGreaterThan(0);
  expect(c.options).toBe(0);
  expect(((await inspect(page, index)).series[0] as any[])[0].value).not.toBe(v0);
});

test("a pie slice reduced from the span does not depend on the card width", async ({ page }) => {
  await openHarness(page);
  const config = { span: "24h", echarts: { series: [{ type: "pie", data: [{ ha_entity: "sensor.power", reduce: "sum" }] }] } };
  const narrow = await mount(page, config, { width: 300 });
  const wide = await mount(page, config, { width: 1000 });
  await settle(page, narrow.index);
  await settle(page, wide.index);
  const a = ((await inspect(page, narrow.index)).series[0] as any[])[0].value;
  const b = ((await inspect(page, wide.index)).series[0] as any[])[0].value;
  expect(typeof a).toBe("number");
  expect(a).toBe(b);
});

test("dark mode changes theme colors but keeps series colors", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { echarts: { series: [{ data: { ha_entity: "sensor.temp_living" } }, { data: { ha_entity: "sensor.humidity" } }] } });
  await settle(page, index);
  const colors = () =>
    page.evaluate((i) => {
      const chart = (window as any).__mounted[i].el.chart;
      return {
        label: chart.getModel().getComponent("xAxis", 0).get(["axisLabel", "color"]),
        legend: chart.getModel().getComponent("legend").get(["textStyle", "color"]),
        series: [0, 1].map((s) => chart.getVisual({ seriesIndex: s }, "color")),
      };
    }, index);
  const light = await colors();
  await page.evaluate(() => (window as any).__env.setDark(true));
  await settle(page, index);
  const dark = await colors();
  expect(light.label).toBe("#5e5e5e");
  expect(dark.label).toBe("#9b9b9b");
  expect(dark.legend).not.toBe(light.legend);
  expect(dark.series).toEqual(light.series);
});

test("tap opens more-info of the clicked series; legend clicks do not", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, {
    echarts: {
      series: [
        { type: "bar", name: "A", data: { ha_entity: "sensor.temp_living", group: { every: "1h", func: "avg" } } },
        { type: "bar", name: "B", data: { ha_entity: "sensor.humidity", group: { every: "1h", func: "avg" } } },
      ],
    },
  });
  await settle(page, index);
  const at = await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const box = el.shadowRoot.querySelector("#chart").getBoundingClientRect();
    const legend = [...el.shadowRoot.querySelectorAll("#chart svg text")].find((t: Element) => t.textContent === "A")!.getBoundingClientRect();
    const bar = el.chart.getModel().getSeriesByIndex(1).getData().getItemLayout(10);
    return { legend: { x: legend.x + legend.width / 2, y: legend.y + legend.height / 2 }, bar: { x: box.x + bar.x + bar.width / 2, y: box.y + bar.y + bar.height / 2 } };
  }, index);
  await page.mouse.click(at.legend.x, at.legend.y);
  await page.clock.runFor(100);
  expect(await page.evaluate(() => (window as any).__env.actions)).toEqual([]);
  await page.mouse.click(at.bar.x, at.bar.y);
  await page.clock.runFor(100);
  const actions = await page.evaluate(() => (window as any).__env.actions);
  expect(actions).toEqual([{ config: { entity: "sensor.humidity", tap_action: { action: "more-info" } }, action: "tap" }]);
});

test("a tap on an empty part of the chart opens the first series", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { echarts: { series: [{ type: "scatter", data: { ha_entity: "sensor.temp_living" } }, { type: "scatter", data: { ha_entity: "sensor.humidity" } }] } });
  await settle(page, index);
  const box = await plotBox(page, index);
  await page.mouse.click(box.x + 3, box.y + 3);
  await page.clock.runFor(100);
  expect(await page.evaluate(() => (window as any).__env.actions.map((a: any) => a.config.entity))).toEqual(["sensor.temp_living"]);
});

test("hold fires hold_action and swallows the click", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { hold_action: { action: "navigate", navigation_path: "/energy" }, ...line("sensor.temp_living") });
  await settle(page, index);
  const box = (await page.locator("hass-echarts-native-card").nth(index).locator("#chart").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.clock.runFor(700);
  await page.mouse.up();
  await page.clock.runFor(100);
  const actions = await page.evaluate(() => (window as any).__env.actions);
  expect(actions).toEqual([{ config: { entity: "sensor.temp_living", hold_action: { action: "navigate", navigation_path: "/energy" } }, action: "hold" }]);
});

test("a hold acts on the series it started on, like a tap", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, {
    echarts: {
      series: [
        { type: "bar", name: "A", data: { ha_entity: "sensor.temp_living", group: { every: "1h", func: "avg" } } },
        { type: "bar", name: "B", data: { ha_entity: "sensor.humidity", group: { every: "1h", func: "avg" } } },
      ],
    },
  });
  await settle(page, index);
  const bar = await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const box = el.shadowRoot.querySelector("#chart").getBoundingClientRect();
    const l = el.chart.getModel().getSeriesByIndex(1).getData().getItemLayout(10);
    return { x: box.x + l.x + l.width / 2, y: box.y + l.y + l.height / 2 };
  }, index);
  await page.mouse.move(bar.x, bar.y);
  await page.mouse.down();
  await page.clock.runFor(700);
  await page.mouse.up();
  await page.clock.runFor(100);
  expect(await page.evaluate(() => (window as any).__env.actions)).toEqual([{ config: { entity: "sensor.humidity", hold_action: { action: "more-info" } }, action: "hold" }]);
  // A later hold on an empty part of the chart is the first series again.
  const box = await plotBox(page, index);
  await page.mouse.move(box.x + 3, box.y + 3);
  await page.mouse.down();
  await page.clock.runFor(700);
  await page.mouse.up();
  await page.clock.runFor(100);
  expect(await page.evaluate(() => (window as any).__env.actions.at(-1).config.entity)).toBe("sensor.temp_living");
});

test("holding the right mouse button is no hold", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  const box = await plotBox(page, index);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ button: "right" });
  await page.clock.runFor(700);
  await page.mouse.up({ button: "right" });
  await page.clock.runFor(100);
  expect(await page.evaluate(() => (window as any).__env.actions)).toEqual([]);
});

test("another time zone (server or profile) moves aligned spans to its midnight", async ({ page }) => {
  await openHarness(page, "&tz=server");
  const { index } = await mount(page, { span: { start: "day" }, echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.temp_outdoor", group: { every: "1h", func: "avg" } } }] } });
  await settle(page, index);
  // 12:00 UTC on 28 Nov: today began at midnight Berlin (23:00 UTC the day before).
  expect((await xWindow(page, index)).min).toBe(Date.parse("2026-11-27T23:00:00Z"));
  const subscribed = await page.evaluate(() => (window as any).__env.mock.stats.statisticsCalls + (window as any).__env.mock.stats.subscribeCalls);
  await page.evaluate(() => (window as any).__env.mock.set({ serverTimeZone: "America/New_York" }));
  await page.clock.runFor(1500);
  await settle(page, index);
  expect((await xWindow(page, index)).min).toBe(Date.parse("2026-11-28T05:00:00Z"));
  // The data was fetched again for the new day.
  expect(await page.evaluate(() => (window as any).__env.mock.stats.statisticsCalls + (window as any).__env.mock.stats.subscribeCalls)).toBeGreaterThan(subscribed);
  // Back to the browser's zone in the profile.
  await page.evaluate(() => (window as any).__env.mock.set({ timeZoneMode: "local" }));
  await page.clock.runFor(1500);
  await settle(page, index);
  const local = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (local !== "America/New_York") expect((await xWindow(page, index)).min).not.toBe(Date.parse("2026-11-28T05:00:00Z"));
});

test("EVAL code sees the entities of a new config at once", async ({ page }) => {
  await openHarness(page);
  const config = (entity: string) => ({
    type: "custom:hass-echarts-native-card",
    echarts: { yAxis: { axisLabel: { formatter: "EVAL:() => Object.keys(entities).join(',')" } }, series: [{ data: { ha_entity: entity } }] },
  });
  const { index } = await mount(page, config("sensor.temp_living"));
  await settle(page, index);
  // The new config arrives without a state change (the mock sends no hass meanwhile).
  const label = await page.evaluate(
    ([i, c]) => {
      const el = (window as any).__mounted[i].el;
      el.setConfig(c);
      return el.scope && Object.keys(el.scope.entities).join(",");
    },
    [index, config("sensor.humidity")] as const,
  );
  expect(label).toBe("sensor.humidity");
});

test("a new height (typed in the editor) applies at once; the masonry size follows it", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  const measure = () =>
    page.evaluate((i) => {
      const el = (window as any).__mounted[i].el;
      return { height: el.shadowRoot.querySelector("#chart").clientHeight, size: el.getCardSize() };
    }, index);
  expect(await measure()).toEqual({ height: 280, size: 5 });
  await page.evaluate((i) => (window as any).__mounted[i].el.setConfig({ type: "custom:hass-echarts-native-card", height: 420, echarts: { series: [{ data: { ha_entity: "sensor.temp_living" } }] } }), index);
  await settle(page, index);
  expect(await measure()).toEqual({ height: 420, size: 9 });
  await page.evaluate((i) => (window as any).__mounted[i].el.setConfig({ type: "custom:hass-echarts-native-card", echarts: { series: [{ data: { ha_entity: "sensor.temp_living" } }] } }), index);
  await settle(page, index);
  expect(await measure()).toEqual({ height: 280, size: 5 });
});

test("tap_action none does nothing", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { tap_action: { action: "none" }, ...line("sensor.temp_living") });
  await settle(page, index);
  await page.locator("hass-echarts-native-card").nth(index).locator("#chart").click();
  await page.clock.runFor(100);
  expect(await page.evaluate(() => (window as any).__env.actions)).toEqual([]);
});

test("cards with the same entity and span share one subscription", async ({ page }) => {
  await openHarness(page);
  const a = await mount(page, line("sensor.temp_living"));
  const b = await mount(page, line("sensor.temp_living"));
  await settle(page, a.index);
  await settle(page, b.index);
  expect((await stats(page)).subscriptions).toBe(1);
});

test("removing cards closes subscriptions and disposes charts", async ({ page }) => {
  await openHarness(page);
  const a = await mount(page, { echarts: { series: [{ data: { ha_entity: "sensor.temp_living" } }, { data: { ha_entity: "sensor.power" } }] } });
  await settle(page, a.index);
  expect((await stats(page)).subscriptions).toBe(2);
  const chart = await page.evaluateHandle((i) => (window as any).__mounted[i].el.chart, a.index);
  await page.evaluate((i) => (window as any).__env.unmount((window as any).__mounted[i]), a.index);
  await page.clock.runFor(100);
  expect((await stats(page)).subscriptions).toBe(0);
  expect(await page.evaluate((i) => (window as any).__mounted[i].el.chart, a.index)).toBeUndefined();
  expect(await chart.evaluate((c: any) => c.isDisposed())).toBe(true);
});

test("re-attaching a card (edit mode) renders it again", async ({ page }) => {
  const errors = await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const parent = el.parentElement;
    el.remove();
    parent.appendChild(el);
  }, index);
  await settle(page, index);
  const info = await inspect(page, index);
  expect((info.series[0] as unknown[]).length).toBeGreaterThan(300);
  expect((await stats(page)).subscriptions).toBe(1);
  expectNoErrors(errors);
});

test("a hidden browser tab skips drawing, keeps the data and draws on return", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { span: "1h", echarts: { series: [{ data: { ha_entity: "sensor.power" } }] } });
  await settle(page, index);
  await countUpdates(page, index);
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await setHidden(true);
  await page.clock.runFor(30_000);
  expect((await calls(page, index)).data).toBe(0);
  expect((await stats(page)).subscriptions).toBe(1);
  const before = await lastPoint(page, index);
  await setHidden(false);
  await settle(page, index);
  expect((await lastPoint(page, index))[0]).toBeGreaterThan(before[0]);
});

test("off-screen cards load their data right away and draw when scrolled into view", async ({ page }) => {
  await openHarness(page);
  // Push the card below the fold.
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.height = "3000px";
    spacer.style.flexBasis = "100%";
    document.getElementById("cards")!.appendChild(spacer);
  });
  const { index } = await mount(page, line("sensor.temp_living"));
  for (let i = 0; i < 6; i++) await page.clock.runFor(500);
  const offscreen = await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    return { visible: el.visible, loaded: [...el.sources.values()].every((s: any) => s.loaded && s.samples.length > 100), chart: !!el.chart };
  }, index);
  expect(offscreen).toEqual({ visible: false, loaded: true, chart: false });
  expect((await stats(page)).subscriptions).toBe(1);
  await page.locator("hass-echarts-native-card").nth(index).scrollIntoViewIfNeeded();
  await settle(page, index);
  expect(((await inspect(page, index)).series[0] as unknown[]).length).toBeGreaterThan(300);
});

test("the first chart is drawn with its data, right after the data arrives", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  let atCreation = -1;
  let loadedAt = -1;
  let elapsed = 0;
  for (; elapsed < 3000 && atCreation < 0; elapsed += 25) {
    const s = await page.evaluate((i) => {
      const el = (window as any).__mounted[i].el;
      return { chart: el.chart ? el.chart.getOption().series[0].data.length : -1, loaded: [...el.sources.values()].every((x: any) => x.loaded) };
    }, index);
    if (s.loaded && loadedAt < 0) loadedAt = elapsed;
    atCreation = s.chart;
    if (atCreation < 0) await page.clock.runFor(25);
  }
  expect(atCreation).toBeGreaterThan(300);
  // Regression: a skipped render (still waiting for data) used to start the 1 s throttle.
  expect(elapsed - loadedAt).toBeLessThan(200);
});

test("a source that never answers does not block the chart forever", async ({ page }) => {
  await openHarness(page);
  await page.evaluate(() => {
    const conn = (window as any).__env.mock.hass.connection;
    const orig = conn.subscribeMessage;
    (window as any).__env.mock.hass.connection.subscribeMessage = (cb: unknown, msg: any) =>
      msg.entity_ids?.includes("sensor.humidity") ? new Promise(() => undefined) : orig(cb, msg);
  });
  const { index } = await mount(page, { echarts: { series: [{ data: { ha_entity: "sensor.temp_living" } }, { data: { ha_entity: "sensor.humidity" } }] } });
  for (let i = 0; i < 14; i++) await page.clock.runFor(500);
  const lengths = await page.evaluate((i) => (window as any).__mounted[i].el.chart?.getOption().series.map((s: any) => s.data.length), index);
  expect(lengths?.[0]).toBeGreaterThan(300);
  expect(lengths?.[1]).toBe(0);
});

test("with the integration, ECharts starts loading before the first card", async ({ page }) => {
  await openHarness(page);
  const requested = await page.evaluate(() => !!document.querySelector('script[src*="/hass_echarts_native_card/echarts/echarts-dev.js"]'));
  expect(requested).toBe(true);
  expect(await page.evaluate(() => (window as any).__mounted)).toBeUndefined();
});

test("history replayed after a reconnect does not duplicate points", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { span: "1h", echarts: { series: [{ data: { ha_entity: "sensor.temp_living", group: { func: "raw" } } }] } });
  await settle(page, index);
  const before = (await inspect(page, index)).series[0] as [number, number][];
  await page.evaluate(() => (window as any).__env.mock.replayHistory());
  await page.clock.runFor(1500);
  await settle(page, index);
  const after = (await inspect(page, index)).series[0] as [number, number][];
  const times = after.map((p) => p[0]);
  expect(new Set(times).size).toBe(times.length);
  expect(after.length).toBeLessThanOrEqual(before.length + 2);
});

test("an entity that appears later is picked up", async ({ page }) => {
  await openHarness(page);
  await page.evaluate(() => (window as any).__env.mock.set({ hidden: ["sensor.humidity"] }));
  const { index } = await mount(page, line("sensor.humidity"));
  await settle(page, index);
  expect((await inspect(page, index)).warnings.join()).toContain("sensor.humidity not found");
  await page.evaluate(() => (window as any).__env.mock.set({ hidden: [] }));
  await settle(page, index);
  const info = await inspect(page, index);
  expect(info.warnings).toEqual([]);
  expect((info.series[0] as unknown[]).length).toBeGreaterThan(50);
});

test("setConfig again (editor typing) replaces chart and subscriptions", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  await page.evaluate((i) => (window as any).__mounted[i].el.setConfig({ type: "custom:hass-echarts-native-card", echarts: { series: [{ data: { ha_entity: "sensor.humidity" } }] } }), index);
  await settle(page, index);
  const info = await inspect(page, index);
  expect(info.text).toContain("%");
  expect((await stats(page)).subscriptions).toBe(1);
});

test("rapid setConfig calls leave exactly one chart", async ({ page }) => {
  const errors = await openHarness(page);
  const { index } = await mount(page, line("sensor.temp_living"));
  await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    for (const e of ["sensor.humidity", "sensor.power", "sensor.temp_outdoor"]) el.setConfig({ type: "x", echarts: { series: [{ data: { ha_entity: e } }] } });
  }, index);
  await settle(page, index);
  const svgs = await page.locator("hass-echarts-native-card").nth(index).locator("#chart svg").count();
  expect(svgs).toBe(1);
  expect((await inspect(page, index)).text).toContain("°C");
  expectNoErrors(errors);
});

test("aligned span moves on at midnight", async ({ page }) => {
  await openHarness(page, "", { now: Date.parse("2026-11-28T22:58:00Z") }); // 23:58 in Berlin
  const { index } = await mount(page, { span: { start: "day" }, echarts: { series: [{ data: { ha_entity: "sensor.temp_living" } }] } });
  await settle(page, index);
  await page.clock.runFor(4 * 60_000);
  await settle(page, index);
  const points = (await inspect(page, index)).series[0] as [number, number][];
  expect(points[0][0]).toBeGreaterThanOrEqual(Date.parse("2026-11-28T23:00:00Z"));
});

test("server time zone labels differ from browser time zone", async ({ page }) => {
  await openHarness(page, "&tz=server&server_tz=America/New_York");
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  const label = await page.evaluate(
    ({ i, now }) => {
      const x = (window as any).__mounted[i].el.chart.getOption().xAxis[0];
      // The span ends now; a tick right at the end has no label (no room beyond the edge), so 3 hours earlier.
      return { axis: x.axisLabel.formatter(now - 3 * 3_600_000), tooltip: x.axisPointer.label.formatter({ value: now }) };
    },
    { i: index, now: FIXED_NOW },
  );
  // 09:00 UTC = 04:00 in New York (browser runs in Berlin, 10:00); the tooltip at 12:00 UTC = 07:00 in New York.
  expect(label.axis).toBe("04:00 AM");
  expect(label.tooltip).toContain("7:00");
});

test("width changes adapt the downsampling", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, line("sensor.power"), { width: 300 });
  await settle(page, index);
  const narrow = ((await inspect(page, index)).series[0] as unknown[]).length;
  await page.evaluate((i) => ((window as any).__mounted[i].wrapper.style.width = "1200px"), index);
  await page.clock.runFor(1500);
  await settle(page, index);
  const wide = ((await inspect(page, index)).series[0] as unknown[]).length;
  expect(wide).toBeGreaterThan(narrow * 2);
  // The chart follows the new width.
  expect((await plotBox(page, index)).width).toBeGreaterThan(1000);
});

test("production bundle has no Lit dev-mode warning and registers in the card picker", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => m.type() === "warning" && warnings.push(m.text()));
  await openHarness(page);
  expect(warnings.filter((w) => w.includes("dev mode"))).toEqual([]);
  const cards = await page.evaluate(() => (window as any).customCards.map((c: any) => c.type));
  expect(cards).toContain("hass-echarts-native-card");
});

test("without the integration and echarts_url, the card explains how to install ECharts", async ({ page }) => {
  await openHarness(page, "&noecharts=1");
  const { index } = await mount(page, line("sensor.temp_living"));
  for (let i = 0; i < 10; i++) await page.clock.runFor(500);
  const fatal = await page.evaluate((i) => (window as any).__mounted[i].el._fatal, index);
  expect(fatal).toContain("hass-echarts-native-card integration");
  expect(fatal).toContain("echarts_url");
});

test("echarts_url loads ECharts without the integration", async ({ page }) => {
  await openHarness(page, "&noecharts=1");
  const { index } = await mount(page, { echarts_url: "/hass_echarts_native_card/echarts/echarts-dev.js", ...line("sensor.temp_living") });
  await settle(page, index);
  expect(((await inspect(page, index)).series[0] as unknown[]).length).toBeGreaterThan(300);
});

test("a second echarts_url is ignored with a warning", async ({ page }) => {
  await openHarness(page);
  const a = await mount(page, line("sensor.temp_living"));
  await settle(page, a.index);
  const b = await mount(page, { echarts_url: "/local/other-echarts.js", ...line("sensor.humidity") });
  await settle(page, b.index);
  expect((await inspect(page, b.index)).warnings.join()).toContain("echarts_url /local/other-echarts.js ignored");
});

test("a broken echarts_url shows an error", async ({ page }) => {
  await openHarness(page, "&noecharts=1");
  const { index } = await mount(page, { echarts_url: "/local/missing.js", ...line("sensor.temp_living") });
  for (let i = 0; i < 10; i++) await page.clock.runFor(500);
  expect(await page.evaluate((i) => (window as any).__mounted[i].el._fatal, index)).toBe("Could not load ECharts from /local/missing.js");
});

test("a failed ECharts download is tried again, waiting longer each time", async ({ page }) => {
  await openHarness(page, "&noecharts=1");
  // Only runFor moves the clock: the waits for the (real-time) requests below must not let the retry fire early.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  let requests = 0;
  let online = false;
  await page.route("**/local/flaky-echarts.js", (route) => {
    requests++;
    return online ? route.continue({ url: route.request().url().replace("/local/flaky-echarts.js", "/hass_echarts_native_card/echarts/echarts-dev.js") }) : route.abort();
  });
  const { index } = await mount(page, { echarts_url: "/local/flaky-echarts.js", ...line("sensor.temp_living") });
  // The clock is fake, but the script request is intercepted in real time: wait for each attempt and its failure
  // (the card's next retry timer) before moving the clock on.
  const failed = () =>
    expect
      .poll(() => page.evaluate((i) => { const el = (window as any).__mounted[i].el; return el.loadRetryTimer !== undefined && !el.rendering; }, index))
      .toBe(true);
  for (let i = 0; i < 10; i++) await page.clock.runFor(500);
  await failed();
  expect(await page.evaluate((i) => (window as any).__mounted[i].el._fatal, index)).toContain("/local/flaky-echarts.js");
  expect(requests).toBe(1);
  // Live data does not trigger more attempts; the retry does, after 5 s, then after 10 s.
  await page.clock.runFor(5_500);
  await expect.poll(() => requests).toBe(2);
  await failed();
  await page.clock.runFor(5_500);
  await page.waitForTimeout(300);
  expect(requests).toBe(2);
  online = true;
  await page.clock.runFor(5_000);
  await expect.poll(() => requests).toBe(3);
  await settle(page, index);
  const info = await inspect(page, index);
  expect(info.fatal).toBeUndefined();
  expect((info.series[0] as unknown[]).length).toBeGreaterThan(300);
});

test("x labels like HA: times only for a day, dates for a week", async ({ page }) => {
  await openHarness(page, "&lang=de");
  const day = await mount(page, line("sensor.temp_living"));
  const week = await mount(page, { span: "7d", ...line("sensor.temp_outdoor") });
  await settle(page, day.index);
  await settle(page, week.index);
  const texts = async (i: number) => (await inspect(page, i)).text.split("\n");
  const times = (await texts(day.index)).filter((t) => /^\d\d:\d\d$/.test(t));
  expect(times.length).toBeGreaterThan(3);
  for (const t of times) expect(t).toMatch(/^\d\d:00$/);
  // Midnight shows the date, in German.
  expect((await texts(day.index)).some((t) => /^\d+\. Nov\.$/.test(t))).toBe(true);
  expect((await texts(week.index)).filter((t) => /Nov/.test(t)).length).toBeGreaterThan(2);
});

test("grouped bars sit in their bucket and the axis starts at the span", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.power", group: { every: "2h", func: "avg" } } }] } });
  await settle(page, index);
  const r = await page.evaluate((i) => {
    const option = (window as any).__mounted[i].el.chart.getOption();
    const d = option.series[0].data;
    return { min: option.xAxis[0].min, max: option.xAxis[0].max, first: d[0][0], second: d[1][0], last: d[d.length - 1][0] };
  }, index);
  expect(r.max - r.min).toBe(24 * 3600_000);
  // Buckets start at local (Berlin) even hours = odd UTC hours, so their middle is an even UTC hour.
  // Evenly spaced, edge to edge: the first (partial) bucket starts before the span, the running one ends after now.
  expect(r.first - r.min).toBeLessThanOrEqual(3600_000);
  expect(r.first).toBeGreaterThan(r.min - 3600_000);
  expect(r.max - r.last).toBeLessThanOrEqual(3600_000);
  expect((r.last - r.first) % (2 * 3600_000)).toBe(0);
  expect(new Date(r.second).getUTCHours() % 2).toBe(0);
  expect(new Date(r.second).getUTCMinutes()).toBe(0);
});

test("another card's ECharts on the page does not replace the integration's version", async ({ page }) => {
  const errors = await openHarness(page, "", {
    initScript: () => {
      (window as any).echarts = {
        name: "OtherCardsECharts",
        init() {
          throw new Error("the other card's ECharts was used");
        },
      };
    },
  });
  const { index } = await mount(page, line("sensor.temp_living"));
  await settle(page, index);
  expect(((await inspect(page, index)).series[0] as unknown[]).length).toBeGreaterThan(300);
  expect(await page.evaluate(() => (window as any).echarts.name)).toBe("OtherCardsECharts");
  expectNoErrors(errors);
});

test("heater stages stack when both are on and stand on the zero line when alone", async ({ page }) => {
  const errors = await openHarness(page);
  const fixture = await page.evaluate(() => (window as any).__fixtures.find((f: any) => f.name.startsWith("power with defrost and two heater stages")).config);
  const { index } = await mount(page, fixture, { width: 900 });
  await settle(page, index);
  const geo = await page.evaluate((i) => {
    const chart = (window as any).__mounted[i].el.chart;
    const option = chart.getOption();
    const xs: number[] = option.series[2].data.map((p: [number, number]) => p[0]);
    const at = (iso: string) => xs.findIndex((x) => Math.abs(x - Date.parse(iso)) < 150_000);
    const bar = (series: number, j: number) => {
      const l = chart.getModel().getSeriesByIndex(series).getData().getItemLayout(j);
      // Bars grow up from y (the base) by a negative height.
      return { top: Math.min(l.y, l.y + l.height), bottom: Math.max(l.y, l.y + l.height), height: Math.abs(l.height), width: l.width };
    };
    // The zero line of the hidden second axis.
    const zeroY = chart.convertToPixel({ yAxisIndex: 1 }, 0);
    const pick = (j: number) => ({ h1: bar(2, j), h2: bar(3, j), v1: option.series[2].data[j][1], v2: option.series[3].data[j][1] });
    return {
      zeroY,
      both: pick(at("2026-11-28T05:02:30Z")),
      only1: pick(at("2026-11-28T05:22:30Z")),
      only2: pick(at("2026-11-27T14:07:30Z")),
      off: pick(at("2026-11-28T09:02:30Z")),
    };
  }, index);

  // Values per case.
  expect([geo.both.v1, geo.both.v2]).toEqual([1, 1]);
  expect([geo.only1.v1, geo.only1.v2]).toEqual([1, 0]);
  expect([geo.only2.v1, geo.only2.v2]).toEqual([0, 1]);
  expect([geo.off.v1, geo.off.v2]).toEqual([0, 0]);

  const unit = geo.both.h1.height;
  expect(unit).toBeGreaterThan(20);
  expect(geo.both.h1.width).toBeCloseTo(7, 0);
  // Both on: stage 1 on the zero line, stage 2 directly on top of it, same height.
  expect(Math.abs(geo.both.h1.bottom - geo.zeroY)).toBeLessThan(1);
  expect(Math.abs(geo.both.h2.bottom - geo.both.h1.top)).toBeLessThan(1);
  expect(Math.abs(geo.both.h2.height - unit)).toBeLessThan(1);
  // One alone: that one stands on the zero line with the same height, the other has no height.
  expect(Math.abs(geo.only1.h1.bottom - geo.zeroY)).toBeLessThan(1);
  expect(Math.abs(geo.only1.h1.height - unit)).toBeLessThan(1);
  expect(geo.only1.h2.height).toBeLessThan(0.5);
  expect(Math.abs(geo.only2.h2.bottom - geo.zeroY)).toBeLessThan(1);
  expect(Math.abs(geo.only2.h2.height - unit)).toBeLessThan(1);
  expect(geo.only2.h1.height).toBeLessThan(0.5);
  expectNoErrors(errors);
});

test("the tooltip may reach beyond the card edge and stays above the next card", async ({ page }) => {
  await openHarness(page);
  // Card B comes later in the DOM (so it would paint over A) but is shown above A, where A's tooltip opens.
  await page.evaluate(() => {
    const cards = document.getElementById("cards")!;
    cards.style.flexDirection = "column-reverse";
    cards.style.gap = "8px";
    cards.style.marginTop = "40px";
  });
  // The tooltip opens above the pointer, without ECharts' move animation (CSS, which the test clock does not drive).
  const small = {
    height: 110,
    echarts: {
      legend: { show: false },
      tooltip: { transitionDuration: 0, position: "EVAL:(point, params, dom, rect, size) => [point[0], point[1] - size.contentSize[1] - 10]" },
      series: [1, 2, 3, 4, 5].map((n) => ({ data: { ha_entity: `sensor.cpu_${n}` } })),
    },
  };
  const a = await mount(page, small, { width: 420 });
  const b = await mount(page, small, { width: 420 });
  await settle(page, a.index);
  await settle(page, b.index);
  const plot = await plotBox(page, a.index);
  await page.mouse.move(plot.x + plot.width * 0.7 - 10, plot.y + 2, { steps: 4 });
  await page.mouse.move(plot.x + plot.width * 0.7, plot.y + 2, { steps: 4 });
  await page.clock.runFor(300);
  const result = await page.evaluate(
    ({ ia, ib }) => {
      const elA = (window as any).__mounted[ia].el;
      const elB = (window as any).__mounted[ib].el;
      const tipEl = [...elA.shadowRoot.querySelectorAll("#chart div")].find(
        (d: HTMLElement) => d.style.zIndex === "9999999" && d.style.display !== "none" && d.style.opacity !== "0",
      ) as HTMLElement | undefined;
      if (!tipEl) return { tip: false };
      const tip = tipEl.getBoundingClientRect();
      const cardA = elA.shadowRoot.querySelector("ha-card").getBoundingClientRect();
      const cardB = elB.shadowRoot.querySelector("ha-card").getBoundingClientRect();
      // Tooltips ignore the pointer; make it hittable to test what is painted on top.
      tipEl.style.pointerEvents = "auto";
      // A point inside both the tooltip and card B.
      const y = (Math.max(tip.top, cardB.top) + Math.min(tip.bottom, cardB.bottom)) / 2;
      const hit = document.elementFromPoint(tip.left + tip.width / 2, y);
      return {
        tip: true,
        outsideCard: tip.top < cardA.top - 4,
        intoNextCard: tip.top < cardB.bottom - 4,
        onTop: hit === elA,
        hit: hit?.tagName,
        boxes: { tip: [Math.round(tip.top), Math.round(tip.bottom)], a: Math.round(cardA.top), bBottom: Math.round(cardB.bottom) },
      };
    },
    { ia: a.index, ib: b.index },
  );
  expect(result.tip).toBe(true);
  expect(result.outsideCard, JSON.stringify(result)).toBe(true);
  expect(result.intoNextCard, JSON.stringify(result)).toBe(true);
  expect(result.onTop, `painted on top: ${result.hit} ${JSON.stringify(result)}`).toBe(true);
});

test("a fixed span shows its whole extent, so today's daily bar is not cut at the current time", async ({ page }) => {
  await openHarness(page);
  const fixture = await page.evaluate(() => (window as any).__fixtures.find((f: any) => f.name.startsWith("daily bars from hourly statistics")).config);
  const { index } = await mount(page, fixture, { width: 600 });
  await settle(page, index);
  const r = await page.evaluate((i) => {
    const chart = (window as any).__mounted[i].el.chart;
    const option = chart.getOption();
    const j = option.series[1].data.findIndex((p: [number, number | null]) => p[1] !== null);
    const bar = chart.getModel().getSeriesByIndex(1).getData().getItemLayout(j);
    const grid = chart.getModel().getComponent("grid", 0).coordinateSystem.getRect();
    return { max: option.xAxis[0].max, todayAt: option.series[1].data[j][0], todayBarRight: bar.x + bar.width, gridRight: grid.x + grid.width };
  }, index);
  // 12:00 UTC on 28 Nov is "now"; the span ends at midnight Berlin (23:00 UTC).
  expect(r.max).toBe(Date.parse("2026-11-28T23:00:00Z"));
  expect(r.todayAt).toBe(Date.parse("2026-11-28T11:00:00Z"));
  expect(r.todayBarRight).toBeLessThan(r.gridRight);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  /**
   * Stops the page clock where it is: ECharts only turns a touch into a click when it ends within 300 ms by
   * Date.now(), and the installed clock runs in real time, which a busy machine stretches. Paused, only runFor moves it.
   */
  const pauseClock = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);

  const touch = async (page: Page, index: number, steps: { dx: number; dy: number; wait?: number }[]) => {
    const plot = await plotBox(page, index);
    await pauseClock(page);
    const x0 = plot.x + plot.width / 2;
    const y0 = plot.y + plot.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
    let last = { x: x0, y: y0 };
    for (const s of steps) {
      if (s.wait) await page.clock.runFor(s.wait);
      last = { x: x0 + s.dx, y: y0 + s.dy };
      if (s.dx || s.dy) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [last] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.clock.runFor(100);
  };
  const actions = (page: Page) => page.evaluate(() => (window as any).__env.actions.map((a: any) => a.action));

  test("scrolling that starts on the chart opens nothing", async ({ page }) => {
    await openHarness(page);
    const { index } = await mount(page, line("sensor.temp_living"), { width: 360 });
    await settle(page, index);
    await touch(page, index, [{ dx: 0, dy: -20 }, { dx: 0, dy: -60 }, { dx: 0, dy: -120, wait: 600 }]);
    expect(await actions(page)).toEqual([]);
  });

  test("a short tap opens more-info", async ({ page }) => {
    await openHarness(page);
    const { index } = await mount(page, line("sensor.temp_living"), { width: 360 });
    await settle(page, index);
    await touch(page, index, [{ dx: 2, dy: 1, wait: 80 }]);
    expect(await actions(page)).toEqual(["tap"]);
  });

  test("the tooltip opened by a touch goes when the finger lifts", async ({ page }) => {
    await openHarness(page);
    const { index } = await mount(page, line("sensor.temp_living"), { width: 360 });
    await settle(page, index);
    const tip = () =>
      page.evaluate((i) => {
        const el = (window as any).__mounted[i].el;
        const div = [...el.shadowRoot.querySelectorAll("#chart div")].find((d: HTMLElement) => d.style.zIndex === "9999999") as HTMLElement | undefined;
        return !!div && div.style.display !== "none" && div.style.visibility !== "hidden" && div.style.opacity !== "0";
      }, index);
    const plot = await plotBox(page, index);
    await pauseClock(page);
    const cdp = await page.context().newCDPSession(page);
    const at = { x: plot.x + plot.width / 2, y: plot.y + plot.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x + 30, y: at.y }] });
    await page.clock.runFor(200);
    expect(await tip()).toBe(true);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.clock.runFor(100);
    // Hidden at once, and still hidden once ECharts' throttled update of the last move has run.
    expect(await tip()).toBe(false);
    await page.clock.runFor(500);
    expect(await tip()).toBe(false);
  });

  test("a long press on a series fires the hold action for that series", async ({ page }) => {
    await openHarness(page);
    const { index } = await mount(
      page,
      {
        echarts: {
          series: [
            { type: "bar", name: "A", data: { ha_entity: "sensor.temp_living", group: { every: "1h", func: "avg" } } },
            { type: "bar", name: "B", data: { ha_entity: "sensor.humidity", group: { every: "1h", func: "avg" } } },
          ],
        },
      },
      { width: 360 },
    );
    await settle(page, index);
    const bar = await page.evaluate((i) => {
      const el = (window as any).__mounted[i].el;
      const box = el.shadowRoot.querySelector("#chart").getBoundingClientRect();
      const l = el.chart.getModel().getSeriesByIndex(1).getData().getItemLayout(12);
      return { x: box.x + l.x + l.width / 2, y: box.y + l.y + l.height / 2 };
    }, index);
    await pauseClock(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [bar] });
    await page.clock.runFor(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.clock.runFor(100);
    const fired = await page.evaluate(() => (window as any).__env.actions.map((a: any) => [a.action, a.config.entity]));
    // Only the hold: the lift after it is no tap.
    expect(fired).toEqual([["hold", "sensor.humidity"]]);
    // No text selection or callout on the labels while holding.
    const style = await page.evaluate((i) => {
      const s = getComputedStyle((window as any).__mounted[i].el.shadowRoot.querySelector("#chart"));
      return s.userSelect || (s as any).webkitUserSelect;
    }, index);
    expect(style).toBe("none");
  });

  test("a long press fires only the hold action", async ({ page }) => {
    await openHarness(page);
    const { index } = await mount(page, { hold_action: { action: "navigate", navigation_path: "/x" }, ...line("sensor.temp_living") }, { width: 360 });
    await settle(page, index);
    await touch(page, index, [{ dx: 0, dy: 0, wait: 700 }]);
    expect(await actions(page)).toEqual(["hold"]);
  });
});

test("zoom loads the window's data, keeps the window on updates and resets to the span", async ({ page }) => {
  const errors = await openHarness(page);
  const { index } = await mount(page, { span: "24h", echarts: { dataZoom: [{ type: "inside" }], series: [{ data: { ha_entity: "sensor.power" } }] } });
  await settle(page, index);
  const zoomTo = async (startValue: number, endValue: number) => {
    await page.evaluate(([i, s, e]) => (window as any).__mounted[i].el.chart.dispatchAction({ type: "dataZoom", startValue: s, endValue: e }), [index, startValue, endValue] as const);
    await page.clock.runFor(300);
    await settle(page, index);
  };
  const restore = async () => {
    await page.evaluate((i) => (window as any).__mounted[i].el.chart.dispatchAction({ type: "restore" }), index);
    await page.clock.runFor(300);
    await settle(page, index);
  };
  const H = 3_600_000;
  const initial = await xWindow(page, index);
  const end = initial.max;
  // The rolling span moves on while the fake clock runs between the steps.
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(20_000);

  // Zoomable charts reach past the span start from the start (ECharts zooms only within the axis), not past its end.
  near(initial.max - initial.min, 24 * H);
  near(initial.extentMin, end - 36 * H);
  near(initial.extentMax, end);
  expect(initial.zoomed).toBe(false);

  // Zooming out keeps the end of the span and loads history before it; each settled step reaches further.
  let s = initial;
  for (let n = 0; n < 12 && s.max - s.min < 8 * 24 * H; n++) {
    await zoomTo(s.extentMin, s.extentMax);
    s = await xWindow(page, index);
  }
  expect(s.zoomed).toBe(true);
  near(s.max, end);
  expect(s.max - s.min).toBeGreaterThanOrEqual(8 * 24 * H);
  // Past 7 days of window, hourly statistics fill the part before the span.
  expect(s.first).toBeLessThan(end - 7 * 24 * H);

  // Live updates keep the window.
  await page.clock.runFor(30_000);
  await settle(page, index);
  const kept = await xWindow(page, index);
  expect(kept.zoomed).toBe(true);
  near(kept.min, s.min);

  // Zooming in resamples for the window: more detail than the downsampled span had.
  await restore();
  const span = await xWindow(page, index);
  expect(span.zoomed).toBe(false);
  near(span.max - span.min, 24 * H);
  await zoomTo(span.max - 6 * H, span.max);
  s = await xWindow(page, index);
  near(s.max - s.min, 6 * H);
  const density = (x: { points: number; extentMin: number; extentMax: number }) => x.points / (x.extentMax - x.extentMin);
  expect(density(s)).toBeGreaterThan(2 * density(span));

  // Reset goes back to the span, which keeps rolling.
  await restore();
  await page.clock.runFor(240_000);
  await settle(page, index);
  s = await xWindow(page, index);
  expect(s.zoomed).toBe(false);
  expect(s.max).toBeGreaterThan(end + 170_000);
  expectNoErrors(errors);
});

test("panning moves the zoomed window, also into the time before the span", async ({ page }) => {
  const errors = await openHarness(page);
  const { index } = await mount(page, { span: "24h", echarts: { dataZoom: [{ type: "inside" }], series: [{ data: { ha_entity: "sensor.power" } }] } });
  await settle(page, index);
  // Zoomable charts carry data before the span from the start, so they pan without zooming first.
  const unzoomed = await xWindow(page, index);
  expect(unzoomed.first).toBeLessThan(unzoomed.spanStart - 6 * 3_600_000);
  const plot = await plotBox(page, index);
  const trail: unknown[] = [];
  for (let n = 0; n < 4; n++) {
    await page.mouse.move(plot.x + plot.width * 0.2, plot.y + plot.height / 2);
    await page.mouse.down();
    await page.mouse.move(plot.x + plot.width * 0.8, plot.y + plot.height / 2, { steps: 20 });
    await page.mouse.up();
    await page.clock.runFor(300);
    await settle(page, index);
    const w = await xWindow(page, index);
    trail.push([w.min - unzoomed.spanStart, w.extentMin - unzoomed.spanStart, w.zoomed]);
  }

  const end = await xWindow(page, index);
  expect(end.zoomed).toBe(true);
  expect(end.max - end.min).toBeCloseTo(unzoomed.max - unzoomed.min, -5);
  expect(end.min, `window start after each drag (relative to the span start): ${JSON.stringify(trail)}`).toBeLessThan(unzoomed.spanStart - 24 * 3_600_000);
  // The data reaches past the window, so the next drag can go on.
  expect(end.first).toBeLessThan(end.min);
  expectNoErrors(errors);
});

test("live data on long spans redraws at the pace of a pixel, not every second", async ({ page }) => {
  await openHarness(page);
  // 7 days on 480 px: a pixel is 21 minutes, so live data redraws once a minute (the cap).
  const { index } = await mount(page, { span: "7d", echarts: { series: [{ data: { ha_entity: "sensor.power" } }] } });
  await settle(page, index);
  await countUpdates(page, index);
  await page.clock.runFor(180_000);
  const c = await calls(page, index);
  expect(c.data + c.options).toBeGreaterThanOrEqual(2);
  expect(c.data + c.options).toBeLessThanOrEqual(4);
  expect(c.options).toBe(0);
});

test("the editor lists the series, adds and removes them (production bundle)", async ({ page }) => {
  const errors = await openHarness(page);
  const result = await page.evaluate(async () => {
    const Card = customElements.get("hass-echarts-native-card") as any;
    const el = (await Card.getConfigElement()) as any;
    el.hass = (window as any).__env.mock.hass;
    el.setConfig({ type: "custom:hass-echarts-native-card", echarts: { series: [{ name: "Power", itemStyle: { color: "Dodgerblue" }, data: { ha_entity: "sensor.power" } }] } });
    document.body.appendChild(el);
    await el.updateComplete;
    const configs: any[] = [];
    el.addEventListener("config-changed", (e: CustomEvent) => configs.push(e.detail.config));
    const rows = () => el.shadowRoot.querySelectorAll(".row").length;
    const before = rows();
    const form = el.shadowRoot.querySelector(".row ha-form");
    const formData = form.data;
    // Renaming keeps the color as written; a named color is shown in the picker.
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...formData, name: "Leistung" } } }));
    const renamed = configs.at(-1).echarts.series[0];
    el.setConfig(configs.at(-1));
    await el.updateComplete;
    el.shadowRoot.querySelector("ha-form.add").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.humidity" } } }));
    el.setConfig(configs.at(-1));
    await el.updateComplete;
    const afterAdd = rows();
    el.shadowRoot.querySelectorAll("ha-icon-button.remove")[0].click();
    return { before, formData, renamed, afterAdd, series: configs.at(-1).echarts.series };
  });
  expect(result.before).toBe(1);
  expect(result.formData).toEqual({
    // A list: more entities can be added (combined).
    entity: ["sensor.power"],
    name: "Power",
    type: "line",
    stack: false,
    color: [30, 144, 255],
    // The collapsed Data section: everything at its default.
    attribute: "",
    fill: "last",
    source: "auto",
    period: "hour",
    stat: "",
    // Fields that take typed durations hold the label of a choice (HA's combobox shows the value).
    group_every: "Automatic (chart width)",
    group_func: "avg",
    offset: "None",
  });
  expect(result.renamed).toMatchObject({ name: "Leistung", itemStyle: { color: "Dodgerblue" } });
  // Renaming writes no data defaults into the reference.
  expect(result.renamed.data).toEqual({ ha_entity: "sensor.power" });
  expect(result.afterAdd).toBe(2);
  expect(result.series).toHaveLength(1);
  expect(result.series[0].data.ha_entity).toBe("sensor.humidity");
  expectNoErrors(errors);
});

test("labels of day buckets stand under their own bar, not between two", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, {
    span: { start: "day", offset: "-6d", duration: "7d" },
    echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.temp_outdoor", group: { every: "1d", func: "max" } } }] },
  });
  await settle(page, index);
  const { labels, bars } = await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const box = el.shadowRoot.querySelector("#chart").getBoundingClientRect();
    const data = el.chart.getModel().getSeriesByIndex(0).getData();
    const bars: number[] = [];
    for (let j = 0; j < data.count(); j++) {
      const l = data.getItemLayout(j);
      bars.push(box.x + l.x + l.width / 2);
    }
    const labels = [...el.shadowRoot.querySelectorAll("#chart svg text")]
      .filter((t: Element) => /^Nov \d+$/.test(t.textContent ?? ""))
      .map((t: Element) => {
        const r = t.getBoundingClientRect();
        return { text: t.textContent, x: r.x + r.width / 2 };
      });
    return { labels, bars };
  }, index);
  expect(labels.length).toBeGreaterThanOrEqual(4);
  expect(labels.at(-1)?.text).toBe("Nov 28");
  for (const l of labels) {
    // Each label is centered on a bar (within a few pixels).
    expect(Math.min(...bars.map((c) => Math.abs(c - l.x)))).toBeLessThan(4);
  }
});

test("warnings of the card and the ECharts toolbox speak the HA language", async ({ page }) => {
  await openHarness(page, "&lang=de");
  const { index } = await mount(page, { echarts: { dataZoom: [{ type: "inside" }], series: [{ data: { ha_entity: "sensor.temp_living" } }, { data: { ha_entity: "sensor.gibt_es_nicht" } }] } });
  await settle(page, index);
  const info = await inspect(page, index);
  expect(info.warnings).toEqual(["echarts.series[1].data.ha_entity: Entität sensor.gibt_es_nicht nicht gefunden"]);
  const toolbox = await page.evaluate((i) => {
    const chart = (window as any).__mounted[i].el.chart;
    const model = chart.getModel().getComponent("toolbox");
    return {
      features: Object.keys(model.get("feature")),
      reset: model.getModel(["feature", "restore"]).get("title"),
      zoom: model.getModel(["feature", "dataZoom"]).get(["title", "zoom"]),
      zoomIn: model.getModel(["feature", "myZoomIn"]).get("title"),
      month: chart.getModel().getLocaleModel().get(["time", "month", 2]),
    };
  }, index);
  expect(toolbox).toEqual({
    features: ["dataZoom", "myZoomIn", "myZoomOut", "restore", "saveAsImage"],
    reset: "Zoom zurücksetzen",
    zoom: "Auswahl vergrößern",
    zoomIn: "Vergrößern",
    month: "März",
  });
});

test("the toolbox is drawn in HA colors", async ({ page }) => {
  await openHarness(page);
  const { index } = await mount(page, { echarts: { dataZoom: [{ type: "inside" }], series: [{ data: { ha_entity: "sensor.temp_living" } }] } });
  await settle(page, index);
  const color = await page.evaluate((i) => (window as any).__mounted[i].el.chart.getModel().getComponent("toolbox").get(["iconStyle", "borderColor"]), index);
  expect(color).toBe("#5e5e5e");
});

test("zoomable lines of sensors that report rarely run to the window edges", async ({ page }) => {
  await openHarness(page);
  // The window sensor changes a few times a day: with ECharts' default dataZoom filter, the line would only start at
  // its first change inside the window.
  const { index } = await mount(page, { echarts: { dataZoom: [{ type: "inside" }], series: [{ data: { ha_entity: "binary_sensor.window" } }] } });
  await settle(page, index);
  const r = await page.evaluate((i) => {
    const el = (window as any).__mounted[i].el;
    const data = el.chart.getOption().series[0].data as [number, number][];
    return { points: data.length, drawn: el.chart.getModel().getSeriesByIndex(0).getData().count(), first: data[0][0], windowStart: el.range.start };
  }, index);
  expect(r.first).toBeLessThan(r.windowStart);
  expect(r.drawn).toBe(r.points);
});

test("every chart kind of the editor's \"Draw as\" draws in real ECharts (production bundle)", async ({ page }) => {
  const errors = await openHarness(page);
  const kinds = ["line", "area", "step", "smooth", "bar", "scatter", "custom", "boxplot", "candlestick", "heatmap", "pie", "donut", "gauge", "funnel"];
  // The editor turns a line of one sensor into each kind; the card then draws the config it wrote.
  const configs: Record<string, any> = await page.evaluate(async (kinds) => {
    const Card = customElements.get("hass-echarts-native-card") as any;
    const out: Record<string, unknown> = {};
    for (const kind of kinds) {
      const el = (await Card.getConfigElement()) as any;
      el.hass = (window as any).__env.mock.hass;
      el.setConfig({ type: "custom:hass-echarts-native-card", span: "7d", echarts: { series: [{ data: { ha_entity: "sensor.power" } }] } });
      document.body.appendChild(el);
      await el.updateComplete;
      let config: unknown;
      el.addEventListener("config-changed", (e: CustomEvent) => (config = e.detail.config));
      // The series' "Draw as" field; pie, donut, gauge and funnel turn the chart into one of values.
      const form = el.shadowRoot.querySelector(".row ha-form");
      form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, type: kind } } }));
      out[kind] = config;
      el.remove();
    }
    return out;
  }, kinds);
  for (const kind of kinds) {
    expect(configs[kind], kind).toBeTruthy();
    const { index, error } = await mount(page, configs[kind]);
    expect(error, kind).toBeUndefined();
    // Cards draw only on screen.
    await page.evaluate((i) => (window as any).__mounted[i].el.scrollIntoView(), index);
    await settle(page, index);
    const info = await inspect(page, index);
    expect(info.fatal, kind).toBeUndefined();
    expect(info.warnings, kind).toEqual([]);
    expect(info.drawn[0], `${kind}: drawn items`).toBeGreaterThan(0);
  }
  expectNoErrors(errors);
});

test("hovering a lower grid of sparse points shows the time under the mouse, like the grid above", async ({ page }) => {
  const errors = await openHarness(page);
  const { index } = await mount(page, {
    echarts: {
      grid: [{ bottom: 70 }, { height: 30, bottom: 8 }],
      xAxis: [{ gridIndex: 0 }, { gridIndex: 1 }],
      yAxis: [{ gridIndex: 0 }, { gridIndex: 1 }],
      // The window changes every 3 hours: a pointer snapping to its points would land up to 1.5 hours away.
      series: [{ data: { ha_entity: "sensor.temp_living" } }, { type: "line", step: "end", xAxisIndex: 1, yAxisIndex: 1, data: { ha_entity: "binary_sensor.window" } }],
    },
  });
  await settle(page, index);
  const grid = (g: number) =>
    page.evaluate(
      ([i, g]) => {
        const el = (window as any).__mounted[i].el;
        const r = el.chart.getModel().getComponent("grid", g).coordinateSystem.getRect();
        const b = el.shadowRoot.querySelector("#chart").getBoundingClientRect();
        return { x: b.x + r.x, y: b.y + r.y, width: r.width, height: r.height };
      },
      [index, g],
    );
  const tooltip = () =>
    page.evaluate((i) => {
      const el = (window as any).__mounted[i].el;
      const head = [...el.shadowRoot.querySelectorAll("div")].find((d: any) => (d.getAttribute("style") || "").includes("border-bottom:1px solid"));
      return head?.parentElement?.textContent ?? "";
    }, index);
  const [upper, lower] = [await grid(0), await grid(1)];
  for (const f of [0.3, 0.45]) {
    await page.mouse.move(upper.x + upper.width * f, upper.y + upper.height / 2);
    await page.waitForTimeout(300);
    const above = await tooltip();
    await page.mouse.move(lower.x + lower.width * f, lower.y + lower.height / 2);
    await page.waitForTimeout(300);
    expect(above).toContain("Window");
    expect(await tooltip()).toBe(above);
  }
  expectNoErrors(errors);
});
