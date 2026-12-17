// @vitest-environment happy-dom
// ECharts loader (page global, echarts_url, conflicts, missing) and the editor's config-changed events.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { localize } from "../src/localize";
import { GestureGuard } from "../src/actions";
import { applyDataValues, dataValues, gaugeScale, hexToRgb, keyOf, seriesKind, spanValue, toTimeSeries, toValueChart, withKind, withoutAxes } from "../src/editor";
import { validateConfig } from "../src/config";
import { checkShapes, findRefs } from "../src/refs";

/** Scripts the loader adds; not inserted, so happy-dom does not fetch them. Tests fire load/error themselves. */
let scripts: HTMLScriptElement[] = [];

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  delete (window as any).echarts;
  scripts = [];
  vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
    scripts.push(node as HTMLScriptElement);
    return node;
  });
});

describe("loadECharts", () => {
  it("uses an ECharts already on the page", async () => {
    const lib = { init() {} };
    (window as any).echarts = lib;
    const { loadECharts } = await import("../src/echarts-loader");
    expect((await loadECharts()).echarts).toBe(lib);
    expect((await loadECharts("/local/x.js")).ignored).toBeUndefined();
  });

  it("echarts_url wins over an ECharts another card put on the page, which stays in place", async () => {
    const old = { name: "old" };
    const ours = { name: "ours" };
    (window as any).echarts = old;
    const { loadECharts } = await import("../src/echarts-loader");
    const p = loadECharts("/local/a.js");
    await Promise.resolve();
    // Other cards still find their ECharts while ours loads.
    expect((window as any).echarts).toBe(old);
    (window as any).echarts = ours;
    scripts[0].dispatchEvent(new Event("load"));
    expect((await p).echarts).toBe(ours);
    expect((window as any).echarts).toBe(old);
  });

  it("explains how to install ECharts when nothing provides it", async () => {
    const { loadECharts } = await import("../src/echarts-loader");
    await expect(loadECharts()).rejects.toThrow(/integration.*echarts_url/);
  });

  it("loads echarts_url once and warns about a different one", async () => {
    const { loadECharts } = await import("../src/echarts-loader");
    const first = loadECharts("/local/a.js");
    const script = scripts[0];
    expect(script.getAttribute("src")).toBe("/local/a.js");
    (window as any).echarts = {};
    script.dispatchEvent(new Event("load"));
    await first;
    const second = await loadECharts("/local/b.js");
    expect(second.ignored).toEqual({ url: "/local/b.js", loaded: "/local/a.js" });
    expect(scripts).toHaveLength(1);
  });

  it("reports a script that fails or defines nothing, and retries later", async () => {
    const { loadECharts } = await import("../src/echarts-loader");
    const p = loadECharts("/local/missing.js");
    scripts[0].dispatchEvent(new Event("error"));
    await expect(p).rejects.toMatchObject({ code: "load_failed", url: "/local/missing.js" });
    expect(localize({ locale: { language: "de" } } as any, "warn.echarts_load_failed", { url: "/local/missing.js" })).toBe(
      "ECharts konnte nicht von /local/missing.js geladen werden",
    );
    const q = loadECharts("/local/empty.js");
    scripts[1].dispatchEvent(new Event("load"));
    await expect(q).rejects.toThrow("did not define window.echarts");
  });

  it("a script that leaves another card's ECharts as it is defined nothing", async () => {
    const old = { name: "old" };
    (window as any).echarts = old;
    const { loadECharts } = await import("../src/echarts-loader");
    const p = loadECharts("/local/empty.js");
    await Promise.resolve();
    scripts[0].dispatchEvent(new Event("load"));
    await expect(p).rejects.toMatchObject({ code: "not_defined" });
    expect((window as any).echarts).toBe(old);
  });

  it("finds the integration's ECharts version on the module URL", async () => {
    const { defaultEChartsUrl, echartsVersionOf, integrationEChartsUrl, setIntegrationEChartsVersion } = await import("../src/echarts-loader");
    // Without ?echarts= on the module URL (a card loaded without the integration) there is no default.
    expect(defaultEChartsUrl()).toBeUndefined();
    expect(echartsVersionOf("https://ha.local/hass_echarts_native_card/card/hass-echarts-native-card.js?v=1.6.0-abc&echarts=6.1.0")).toBe("6.1.0");
    expect(echartsVersionOf("https://ha.local/card.js?v=1")).toBeUndefined();
    expect(echartsVersionOf("not a url")).toBeUndefined();
    setIntegrationEChartsVersion("6.1.0");
    expect(defaultEChartsUrl()).toBe("/hass_echarts_native_card/echarts/echarts-6.1.0.js");
    setIntegrationEChartsVersion(undefined);
    expect(integrationEChartsUrl("6.1.0")).toBe("/hass_echarts_native_card/echarts/echarts-6.1.0.js");
  });
});

describe("GestureGuard", () => {
  const press = (el: HTMLElement, init: PointerEventInit) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, ...init }));

  it("holds with the main button and a finger, not with the right button", () => {
    vi.useFakeTimers();
    try {
      const el = document.createElement("div");
      const holds: number[] = [];
      new GestureGuard(el, () => holds.push(1));
      press(el, { button: 2, pointerType: "mouse" });
      vi.advanceTimersByTime(700);
      expect(holds).toHaveLength(0);
      press(el, { button: 0, pointerType: "mouse" });
      vi.advanceTimersByTime(700);
      press(el, { button: 0, pointerType: "touch" });
      vi.advanceTimersByTime(700);
      expect(holds).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a long press on a touch screen opens no browser menu; a right click still does", () => {
    const el = document.createElement("div");
    new GestureGuard(el, () => undefined);
    const menu = () => {
      const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    press(el, { button: 0, pointerType: "touch" });
    expect(menu()).toBe(true);
    press(el, { button: 2, pointerType: "mouse" });
    expect(menu()).toBe(false);
    press(el, { button: 0, pointerType: "mouse" });
    expect(menu()).toBe(false);
  });
});

describe("editor", () => {
  beforeEach(() => vi.restoreAllMocks());

  async function editor(config: Record<string, unknown>) {
    await import("../src/editor");
    const el = document.createElement("hass-echarts-native-card-editor") as any;
    el.hass = { states: {} };
    el.setConfig(config);
    document.body.appendChild(el);
    await el.updateComplete;
    const events: any[] = [];
    el.addEventListener("config-changed", (e: CustomEvent) => events.push(e.detail.config));
    return { el, events };
  }

  it("writes form values and drops defaults", async () => {
    const { el, events } = await editor({ type: "custom:hass-echarts-native-card", echarts: { series: [] } });
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { span: "7d", refresh: "live", time_zone: "auto" } } }));
    expect(events.at(-1)).toEqual({ type: "custom:hass-echarts-native-card", span: "7d", echarts: { series: [] } });
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { span: "", refresh: "5m", time_zone: "server" } } }));
    expect(events.at(-1)).toEqual({ type: "custom:hass-echarts-native-card", refresh: "5m", time_zone: "server", echarts: { series: [] } });
  });

  it("has the options every chart has: height and tap/hold actions, refresh as choices or a typed duration", async () => {
    const { el, events } = await editor({ type: "x", refresh: "30m", echarts: {} });
    const form = el.shadowRoot.querySelector("ha-form.options");
    // The span in view, the rarely changed options under "More card options".
    expect(form.schema.map((f: any) => f.name)).toEqual(["span", "more"]);
    const more = form.schema[1];
    expect(more).toMatchObject({ type: "expandable", flatten: true });
    expect(more.schema.map((f: any) => f.name)).toEqual(["refresh", "time_zone", "height", "tap_action", "hold_action"]);
    expect(more.schema.slice(3).map((f: any) => f.selector)).toEqual([{ ui_action: { default_action: "more-info" } }, { ui_action: { default_action: "more-info" } }]);
    const refresh = more.schema[0].selector.select;
    expect(refresh.custom_value).toBe(true);
    // The field shows its value as text: the value is the label. The duration set in YAML is one of the choices.
    expect(refresh.options.map((o: any) => o.value)).toEqual(["Live", "When the dashboard opens", "Every 1m", "Every 5m", "Every 15m", "Every 1h", "Every 30m"]);
    expect(refresh.options.every((o: any) => o.value === o.label)).toBe(true);
    expect(el.formData.refresh).toBe("Every 30m");
    expect(form.computeLabel({ name: "more" })).toBe("More card options");
    expect(form.computeHelper({ name: "height" })).toContain("sections view");
    expect(form.computeHelper({ name: "refresh" })).toContain("from 1m to 24d");

    const action = { action: "navigate", navigation_path: "/energy" };
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...el.formData, height: 320, tap_action: action } } }));
    expect(events.at(-1)).toEqual({ type: "x", refresh: "30m", height: 320, tap_action: action, echarts: {} });
    el.setConfig(events.at(-1));
    expect(el.formData).toMatchObject({ height: 320, tap_action: action, hold_action: undefined });
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...el.formData, height: undefined, tap_action: undefined } } }));
    expect(events.at(-1)).toEqual({ type: "x", refresh: "30m", echarts: {} });
    // A plain number in YAML is milliseconds: the field shows it as a duration and writes back a valid value.
    const ms = await editor({ type: "x", refresh: 300000, echarts: {} });
    expect(ms.el.formData.refresh).toBe("Every 5m");
    ms.el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...ms.el.formData, height: 300 } } }));
    expect(ms.events.at(-1).refresh).toBe("5m");
    expect(ms.el._error).toBeUndefined();
    const odd = await editor({ type: "x", refresh: 90500, echarts: {} });
    expect(odd.el.shadowRoot.querySelector("ha-form.options").schema[1].schema[0].selector.select.options.at(-1)).toEqual({ value: "Every 90500ms", label: "Every 90500ms" });
    // A number typed without a unit says what is missing.
    ms.el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...ms.el.formData, refresh: "5" } } }));
    expect(ms.el._error).toContain('add a unit, e.g. 5m or 5s');
    // A picked label and a typed key both become the key.
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...el.formData, refresh: "When the dashboard opens" } } }));
    expect(events.at(-1).refresh).toBe("manual");
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...el.formData, refresh: "manual" } } }));
    expect(events.at(-1).refresh).toBe("manual");
    // A refresh below 1m is shown as an error, like the card would.
    el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...el.formData, refresh: "10s" } } }));
    expect(el._error).toContain("at least 1m");
  });

  it("offers spans to pick (last 24h, today, …) or a typed duration; keeps an aligned span it cannot show", async () => {
    const { el, events } = await editor({ type: "x", echarts: {} });
    const field = () => el.shadowRoot.querySelector("ha-form.options").schema[0].selector.select;
    expect(field().custom_value).toBe(true);
    expect(field().options.map((o: any) => o.value)).toEqual(["Last 1h", "Last 6h", "Last 24h", "Last 7d", "Last 30d", "Today", "This week", "This month"]);
    expect(el.formData.span).toBe("Last 24h");
    const pick = (span: string) => el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...el.formData, span } } }));
    pick("This week");
    expect(events.at(-1).span).toEqual({ start: "week" });
    el.setConfig(events.at(-1));
    expect(el.formData.span).toBe("This week");
    pick("start:day");
    expect(events.at(-1).span).toEqual({ start: "day" });
    // A typed duration is kept and listed; the default (24h) is left out of the YAML.
    pick("3mo");
    expect(events.at(-1).span).toBe("3mo");
    el.setConfig(events.at(-1));
    await el.updateComplete;
    expect(field().options.at(-1)).toEqual({ value: "Last 3mo", label: "Last 3mo" });
    expect(el.formData.span).toBe("Last 3mo");
    pick("Last 24h");
    expect(events.at(-1).span).toBeUndefined();

    // Yesterday and today (offset, duration) is YAML: the field says so and other changes keep it.
    const aligned = { start: "day", offset: "-1d", duration: "2d" };
    const yaml = await editor({ type: "x", span: aligned, echarts: {} });
    expect(yaml.el.formData.span).toBe("Set in YAML");
    expect(yaml.el.shadowRoot.querySelector("ha-form.options").schema[0].selector.select.options.at(-1)).toEqual({ value: "Set in YAML", label: "Set in YAML" });
    yaml.el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...yaml.el.formData, refresh: "manual" } } }));
    expect(yaml.events.at(-1).span).toEqual(aligned);
    expect(spanValue({ start: "year" })).toBe("start:year");
    // A plain number in YAML (milliseconds) shows as a duration and is written back valid.
    const ms = await editor({ type: "x", span: 86_400_000, echarts: {} });
    expect(ms.el.formData.span).toBe("Last 1d");
    ms.el.formChanged(new CustomEvent("value-changed", { detail: { value: { ...ms.el.formData, refresh: "manual" } } }));
    expect(ms.events.at(-1).span).toBe("1d");
    expect(ms.el._error).toBeUndefined();
    expect(spanValue(undefined)).toBe("24h");
  });

  it("takes valid ECharts YAML, ignores invalid, shows config errors", async () => {
    const { el, events } = await editor({ type: "x", echarts: {} });
    el.optionsChanged(new CustomEvent("value-changed", { detail: { value: { xAxis: { type: "time" } }, isValid: true } }));
    expect(events.at(-1).echarts).toEqual({ xAxis: { type: "time" } });
    el.optionsChanged(new CustomEvent("value-changed", { detail: { value: undefined, isValid: false } }));
    expect(events).toHaveLength(1);
    el.emit({ type: "x", foo: 1, echarts: {} });
    expect(el._error).toContain("foo");
  });

  it("lists the series with an entity picker and writes name, type and entity into echarts.series", async () => {
    const { el, events } = await editor({
      type: "x",
      echarts: { series: [{ name: "Old", data: { ha_entity: "sensor.a", group: { every: "1h", func: "avg" } } }, { type: "bar", data: [1, 2] }] },
    });
    const rows = el.shadowRoot.querySelectorAll(".row");
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector("ha-form").data).toMatchObject({ entity: ["sensor.a"], name: "Old", type: "line", stack: false, group_every: "Every 1h", group_func: "avg" });
    const typeField = rows[0].querySelector("ha-form").schema[1].schema[1];
    expect(typeField.selector.select.options.map((o: any) => o.value)).toEqual(["line", "area", "step", "smooth", "bar", "scatter", "custom", "boxplot", "candlestick", "heatmap", "pie", "donut", "gauge", "funnel"]);
    // Values written in YAML: a row like the others, without an entity.
    expect([rows[1].header, rows[1].secondary]).toEqual(["Custom values", "Bars"]);
    expect(rows[1].querySelector(".custom-note").textContent).toBe("Its values are written in the YAML below (data).");
    const yaml = el.shadowRoot.querySelector("ha-yaml-editor");
    yaml.setValue = vi.fn();
    const shown = rows[0].querySelector("ha-form").data;
    rows[0].querySelector("ha-form").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...shown, entity: "sensor.b", name: "", type: "area" } } }));
    expect(events.at(-1).echarts.series[0]).toEqual({ type: "line", areaStyle: {}, data: { ha_entity: "sensor.b", group: { every: "1h", func: "avg" } } });
    expect(yaml.setValue).toHaveBeenCalledWith(events.at(-1).echarts);
  });

  it("draws a series as line, area, bar or points, keeping a type from YAML in the list", () => {
    expect(seriesKind({})).toBe("line");
    expect(seriesKind({ type: "line", areaStyle: { opacity: 0.3 } })).toBe("area");
    expect(seriesKind({ type: "candlestick" })).toBe("candlestick");
    expect(withKind({ type: "line", areaStyle: { opacity: 0.3 }, name: "a" }, "area")).toEqual({ type: "line", areaStyle: { opacity: 0.3 }, name: "a" });
    expect(withKind({ type: "line", areaStyle: {} }, "bar")).toEqual({ type: "bar" });
  });

  it("draws steps and smooth lines, and gives box plots and candlesticks their grouping", () => {
    const data = { ha_entity: "sensor.t" };
    expect(withKind({ data }, "step")).toEqual({ type: "line", step: "end", data });
    expect(seriesKind(withKind({ data }, "step"))).toBe("step");
    // A filled step or smooth line is named by its line.
    expect(seriesKind({ type: "line", step: "end", areaStyle: {} })).toBe("step");
    expect(seriesKind({ type: "line", smooth: true, areaStyle: {} })).toBe("smooth");
    expect(withKind({ type: "line", step: "end", data }, "smooth")).toEqual({ type: "line", smooth: true, data });
    // A stack stays from line to bar (stacked areas, stacked bars), not on points.
    expect(withKind({ type: "line", areaStyle: {}, stack: "total", data }, "bar")).toEqual({ type: "bar", stack: "total", data });
    expect(withKind({ type: "bar", stack: "total", data }, "scatter")).toEqual({ type: "scatter", data });
    expect(seriesKind({ type: "bar", stack: "x" })).toBe("bar");
    const box = withKind({ data }, "boxplot");
    expect(box).toEqual({ type: "boxplot", data: { ...data, group: { every: "1d", func: "box" } } });
    expect(withKind({ data: { ...data, group: { every: "1h", func: "max" } } }, "candlestick").data.group).toEqual({ every: "1h", func: "ohlc" });
    // Back to one value per point: the interval stays, as an average.
    expect(withKind(box, "line")).toEqual({ type: "line", data: { ...data, group: { every: "1d", func: "avg" } } });
    // A min-max band of hours; a heatmap of days and hours, keeping a value function of one number.
    expect(withKind({ data }, "custom")).toEqual({ type: "custom", data: { ...data, group: { every: "1h", func: "range" } } });
    expect(withKind({ data: { ...data, group: { every: "1h", func: "max" } } }, "heatmap")).toEqual({ type: "heatmap", data: { ...data, pivot: "day", group: { every: "1h", func: "max" } } });
    expect(withKind(box, "heatmap").data).toEqual({ ...data, pivot: "day", group: { every: "1h", func: "avg" } });
    for (const kind of ["step", "smooth", "custom", "boxplot", "candlestick", "heatmap"]) {
      const config = validateConfig({ type: "x", echarts: { series: [withKind({ data }, kind)] } });
      expect(() => checkShapes(config.echarts, findRefs(config.echarts, {})), kind).not.toThrow();
    }
  });

  it("moves rows up and down; an open row stays open", async () => {
    const a = { data: { ha_entity: "sensor.a" } };
    const b = { data: { ha_entity: "sensor.b" } };
    const c = { data: { ha_entity: "sensor.c" } };
    const { el, events } = await editor({ type: "x", echarts: { series: [a, b, c] } });
    const ups = el.shadowRoot.querySelectorAll("ha-icon-button.up");
    const downs = el.shadowRoot.querySelectorAll("ha-icon-button.down");
    expect(ups[0].disabled).toBe(true);
    expect(downs[2].disabled).toBe(true);
    el.open = new Set([0]);
    downs[0].click();
    expect(events.at(-1).echarts.series).toEqual([b, a, c]);
    expect([...el.open]).toEqual([1]);
    el.setConfig(events.at(-1));
    await el.updateComplete;
    el.shadowRoot.querySelectorAll("ha-icon-button.up")[2].click();
    expect(events.at(-1).echarts.series).toEqual([b, c, a]);
    // Pie slices move inside the pie; a single row has nothing to move.
    const pie = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [{ ha_entity: "sensor.a" }, { ha_entity: "sensor.b" }] }] } });
    pie.el.shadowRoot.querySelector("ha-icon-button.down").click();
    expect(pie.events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.b" }, { ha_entity: "sensor.a" }]);
    const one = await editor({ type: "x", echarts: { series: [a] } });
    expect(one.el.shadowRoot.querySelector("ha-icon-button.up")).toBeNull();
  });

  it("moves a row dragged with HA's ha-sortable to where it was dropped", async () => {
    const [a, b, c] = ["sensor.a", "sensor.b", "sensor.c"].map((ha_entity) => ({ data: { ha_entity } }));
    const { el, events } = await editor({ type: "x", echarts: { series: [a, b, c] } });
    el.open = new Set([0, 1]);
    el.rowMoved(new CustomEvent("item-moved", { detail: { oldIndex: 0, newIndex: 2 } }));
    expect(events.at(-1).echarts.series).toEqual([b, c, a]);
    expect([...el.open].sort()).toEqual([0, 2]);
    // By keyboard: the arrow keys on the handle move the row.
    el.handleKey(0, new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(events.at(-1).echarts.series).toEqual([c, b, a]);
    el.handleKey(0, new KeyboardEvent("keydown", { key: "ArrowUp" }));
    expect(events).toHaveLength(2);
  });

  it("adds into a shared stack, keeps stack names, notes series a chart of values does not list", async () => {
    const stacked = { type: "bar", stack: "power", data: { ha_entity: "sensor.a" } };
    const { el, events } = await editor({ type: "x", echarts: { series: [stacked] } });
    el.shadowRoot.querySelector("ha-form.add").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.b" } } }));
    expect(events.at(-1).echarts.series[1]).toEqual({ type: "bar", stack: "power", data: { ha_entity: "sensor.b" } });
    expect(el.shadowRoot.querySelector(".row").secondary).toContain("(power)");
    // Only some series stacked: a new one is not.
    const some = await editor({ type: "x", echarts: { series: [stacked, { type: "bar", data: { ha_entity: "sensor.c" } }] } });
    some.el.shadowRoot.querySelector("ha-form.add").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.b" } } }));
    expect(some.events.at(-1).echarts.series[2].stack).toBeUndefined();
    // name: (empty in YAML) can be typed over.
    const unnamed = await editor({ type: "x", echarts: { series: [{ name: null, data: { ha_entity: "sensor.a" } }] } });
    const form = unnamed.el.shadowRoot.querySelector(".row ha-form");
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, name: "Foo" } } }));
    expect(unnamed.events.at(-1).echarts.series[0].name).toBe("Foo");
    // A chart of values without items can still be drawn as another one.
    const empty = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [] }] } });
    empty.el.shadowRoot.querySelector("ha-form.kind").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "gauge" } } }));
    expect(empty.events.at(-1).echarts.series[0].type).toBe("gauge");
    const gauge = await editor({ type: "x", echarts: { series: [{ type: "gauge", data: [{ ha_entity: "sensor.a" }] }, { type: "line", data: [1, 2] }] } });
    expect(gauge.el.shadowRoot.querySelector(".hidden-series").textContent).toContain("Series 2 (Line)");
    // A sankey has its entities deeper in its data: not "no ha_entity".
    const sankey = await editor({ type: "x", echarts: { series: [{ type: "sankey", links: [{ source: "a", target: "b", value: { ha_entity: "sensor.a" } }] }] } });
    const deep = sankey.el.shadowRoot.querySelector(".row");
    expect([deep.header, deep.secondary]).toEqual(["Sankey", "Entities in YAML · Sankey"]);
    expect(deep.querySelector(".custom-note").textContent).toBe("Its entities are set deeper in its data: edit them in the YAML below.");
    // No "Draw as": a sankey drawn as a line would lose its shape.
    expect(JSON.stringify(deep.querySelector("ha-form").schema)).not.toContain('"name":"type"');
  });

  it("warns that form changes replace YAML with an error; titles in a list stay YAML", async () => {
    const { el } = await editor({ type: "x", echarts: { title: [{ text: "A" }, { text: "B" }], series: [] } });
    const warning = el.shadowRoot.querySelector(".yaml-invalid");
    expect(warning.hidden).toBe(true);
    el.optionsChanged(new CustomEvent("value-changed", { detail: { value: undefined, isValid: false } }));
    await el.updateComplete;
    expect(warning.hidden).toBe(false);
    expect(el.shadowRoot.querySelector("ha-form.chart").hidden).toBe(true);
    // Options written into the field from elsewhere are valid again.
    el.setConfig({ type: "x", echarts: { series: [] } });
    await el.updateComplete;
    expect(warning.hidden).toBe(true);
  });

  it("stacks series with a switch, combines several entities, reduces slices from the span", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.a" } }, { type: "scatter", data: { ha_entity: "sensor.b" } }] } });
    const forms = el.shadowRoot.querySelectorAll(".row ha-form");
    // Points cannot be stacked: no switch.
    expect(forms[1].schema.some((f: any) => f.name === "stack")).toBe(false);
    forms[0].dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...forms[0].data, stack: true } } }));
    expect(events.at(-1).echarts.series[0]).toEqual({ type: "bar", stack: "total", data: { ha_entity: "sensor.a" } });
    el.setConfig(events.at(-1));
    await el.updateComplete;
    const stacked = el.shadowRoot.querySelector(".row ha-form");
    expect(el.shadowRoot.querySelector("ha-expansion-panel.row").secondary).toBe("Bars, stacked");
    // A second entity makes a list (combined); back to one, a plain entity again.
    stacked.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stacked.data, entity: ["sensor.a", "sensor.c"] } } }));
    expect(events.at(-1).echarts.series[0].data).toEqual({ ha_entity: ["sensor.a", "sensor.c"] });
    stacked.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stacked.data, entity: ["sensor.c"], stack: false } } }));
    expect(events.at(-1).echarts.series[0]).toEqual({ type: "bar", data: { ha_entity: "sensor.c" } });
    // A slice: the current value, or reduced from the span; the chart's kind is one field above the slices.
    const pie = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [{ ha_entity: "sensor.a" }] }] } });
    const slice = pie.el.shadowRoot.querySelector(".row ha-form");
    const reduce = slice.schema.slice(2).find((f: any) => f.name === "reduce");
    expect(reduce.selector.select.options.map((o: any) => o.value)).toEqual(["last", "avg", "min", "max", "sum"]);
    slice.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...slice.data, reduce: "avg" } } }));
    expect(pie.events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.a", reduce: "avg" }]);
    pie.el.shadowRoot.querySelector("ha-form.kind").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "funnel" } } }));
    expect(pie.events.at(-1).echarts.series[0].type).toBe("funnel");
    pie.el.shadowRoot.querySelector("ha-form.kind").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "bar" } } }));
    expect(pie.events.at(-1).echarts.series).toEqual([{ type: "bar", data: { ha_entity: "sensor.a" } }]);
  });

  it("keeps the entity when its field is cleared; box plots only pick the interval", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "boxplot", data: { ha_entity: "sensor.a", group: { every: "1d", func: "box" } } }] } });
    const form = el.shadowRoot.querySelector(".row ha-form");
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, entity: undefined, name: "Out" } } }));
    expect(events.at(-1).echarts.series[0]).toMatchObject({ name: "Out", data: { ha_entity: "sensor.a" } });
    const names = JSON.stringify(form.schema);
    expect(names).not.toContain('"group_func"');
    const every = form.schema.flatMap((f: any) => f.schema ?? [f]).find((f: any) => f.name === "group_every");
    expect(every.selector.select.options.map((o: any) => o.value)).toEqual(["Every 5m", "Every 15m", "Every 1h", "Every 1d", "Every 1w", "Every 1mo"]);
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, group_every: "1w" } } }));
    expect(events.at(-1).echarts.series[0].data.group).toEqual({ every: "1w", func: "box" });
  });

  it("turns the series into a chart of values (one item each) and back", () => {
    const series = [
      { type: "line", name: "Living", itemStyle: { color: "#ff0000" }, data: { ha_entity: "sensor.a", attribute: "power", group: { every: "1h", func: "avg" }, offset: "-1d" } },
      { type: "bar", data: { ha_entity: "sensor.b" } },
    ];
    const donut = toValueChart(series, "donut");
    // A slice is one value: grouping and time shift (which its row does not show) go, the rest of the reference stays.
    expect(donut).toEqual([
      {
        type: "pie",
        radius: ["40%", "70%"],
        data: [{ value: { ha_entity: "sensor.a", attribute: "power" }, name: "Living", itemStyle: { color: "#ff0000" } }, { ha_entity: "sensor.b" }],
      },
    ]);
    expect(seriesKind(donut[0])).toBe("donut");
    expect(() => validateConfig({ type: "x", echarts: { series: donut } })).not.toThrow();
    for (const kind of ["pie", "gauge", "funnel"]) expect(() => validateConfig({ type: "x", echarts: { series: toValueChart(series, kind) } }), kind).not.toThrow();
    expect(toTimeSeries(donut, "bar")).toEqual([
      { type: "bar", name: "Living", itemStyle: { color: "#ff0000" }, data: { ha_entity: "sensor.a", attribute: "power" } },
      { type: "bar", data: { ha_entity: "sensor.b" } },
    ]);
  });

  it("conversions leave configs the card accepts: bands, heatmaps, pairs, fixed slices, color scales", () => {
    // A range band drawn as a line or area: one value per interval again.
    const band = { type: "custom", data: { ha_entity: "sensor.a", group: { every: "1d", func: "range" } } };
    for (const kind of ["line", "area"]) {
      const s = withKind(band, kind);
      expect(s.data.group).toEqual({ every: "1d", func: "avg" });
      expect(() => validateConfig({ type: "x", echarts: { series: [s] } }), kind).not.toThrow();
    }
    // A heatmap row and a scatter of pairs as a pie: days as rows and the x entity go.
    const heat = [{ type: "heatmap", data: { ha_entity: "sensor.a", group: { every: "1h" }, pivot: "day" } }];
    const pair = [{ type: "scatter", data: { ha_entity: "sensor.a", x: { ha_entity: "sensor.b" } } }];
    expect(toValueChart(heat, "pie")[0].data).toEqual([{ ha_entity: "sensor.a" }]);
    expect(toValueChart(pair, "pie")[0].data).toEqual([{ ha_entity: "sensor.a" }]);
    // A slice with a fixed value has no history: it does not become a series of nothing.
    const fixed = [{ type: "pie", data: [{ value: 5, name: "static" }, { ha_entity: "sensor.a" }] }];
    expect(toTimeSeries(fixed, "line")).toEqual([{ type: "line", data: { ha_entity: "sensor.a" } }]);
    // A single item (data: {ha_entity}) is a list of one: its entity stays.
    expect(toTimeSeries([{ type: "gauge", data: { ha_entity: "sensor.a" } }], "line")).toEqual([{ type: "line", data: { ha_entity: "sensor.a" } }]);
    // A heatmap's color scale would recolor the slices.
    const echarts = { visualMap: { min: 0, max: 10 }, series: [] };
    withoutAxes(echarts);
    expect(echarts).toEqual({ series: [] });
  });

  it("drops axes, zoom and the axis tooltip when the chart becomes a chart of values; a gauge gets a scale that fits", async () => {
    const { el, events } = await editor({
      type: "x",
      echarts: { xAxis: { type: "time" }, yAxis: [{}, {}], dataZoom: [{ type: "slider" }], tooltip: { trigger: "axis" }, series: [{ data: { ha_entity: "sensor.a" } }, { data: { ha_entity: "sensor.b" } }] },
    });
    el.hass = { states: { "sensor.a": { state: "110", attributes: { unit_of_measurement: "W" } }, "sensor.b": { state: "40", attributes: { unit_of_measurement: "W" } } } };
    el.shadowRoot.querySelector(".row ha-form").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.a", type: "gauge" } } }));
    expect(events.at(-1).echarts).toEqual({ series: [{ type: "gauge", max: 200, data: [{ ha_entity: "sensor.a" }, { ha_entity: "sensor.b" }] }] });
    expect(gaugeScale([{ state: "55", attributes: { unit_of_measurement: "%" } }])).toEqual({});
    expect(gaugeScale([{ state: "50" }])).toEqual({});
    expect(gaugeScale([{ state: "2300" }, undefined])).toEqual({ max: 5000 });
    // Below zero: a start below the value, the end stays at 100 unless a value needs more.
    expect(gaugeScale([{ state: "-15" }, { state: "20" }])).toEqual({ min: -25 });
    expect(gaugeScale([{ state: "-300" }, { state: "900" }])).toEqual({ min: -500, max: 2000 });
    // A needle that sums over the span is not scaled from the current state.
    const reduced = await editor({ type: "x", echarts: { series: [{ data: { ha_entity: "sensor.a" } }] } });
    reduced.el.hass = { states: { "sensor.a": { state: "3000", attributes: {} } } };
    reduced.el.setConfig({ type: "x", echarts: { series: [{ type: "pie", data: [{ ha_entity: "sensor.a", reduce: "sum" }] }] } });
    await reduced.el.updateComplete;
    reduced.el.shadowRoot.querySelector("ha-form.kind").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "gauge" } } }));
    expect(reduced.events.at(-1).echarts.series[0]).toEqual({ type: "gauge", data: [{ ha_entity: "sensor.a", reduce: "sum" }] });
    // Summed entities: the scale fits the sum.
    const summed = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [{ ha_entity: ["sensor.a", "sensor.b", "sensor.c"] }] }] } });
    summed.el.hass = { states: { "sensor.a": { state: "80" }, "sensor.b": { state: "80" }, "sensor.c": { state: "80" } } };
    summed.el.shadowRoot.querySelector("ha-form.kind").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "gauge" } } }));
    expect(summed.events.at(-1).echarts.series[0].max).toBe(500);
    const tooltip = { tooltip: { trigger: "axis", confine: true } };
    withoutAxes(tooltip);
    expect(tooltip).toEqual({ tooltip: { confine: true } });
  });

  it("adds a series for the entity picked below the list, drawn like the others, and removes series", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.a" } }] } });
    const picker = el.shadowRoot.querySelector("ha-form.add");
    expect(picker.schema).toEqual([{ name: "entity", selector: { entity: {} } }]);
    picker.dispatchEvent(new CustomEvent("value-changed", { detail: { value: {} } }));
    picker.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "" } } }));
    expect(events).toHaveLength(0);
    picker.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.b" } } }));
    expect(events.at(-1).echarts.series).toEqual([{ type: "bar", data: { ha_entity: "sensor.a" } }, { type: "bar", data: { ha_entity: "sensor.b" } }]);
    await el.updateComplete;
    // Empty again for the next one.
    expect(picker.data).toEqual({});
    el.shadowRoot.querySelectorAll("ha-icon-button.remove")[0].click();
    expect(events.at(-1).echarts.series).toEqual([{ type: "bar", data: { ha_entity: "sensor.b" } }]);
    // A single series object (ECharts allows it) is a list of one.
    const single = await editor({ type: "x", echarts: { series: { data: { ha_entity: "sensor.a" } } } });
    expect(single.el.shadowRoot.querySelectorAll(".row")).toHaveLength(1);
  });

  it("edits pie slices as references in the pie's data, entity lists with a multi-picker", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "pie", radius: ["40%", "65%"], data: [{ ha_entity: ["sensor.a", "sensor.b"], combine: "sum" }] }] } });
    const form = el.shadowRoot.querySelector(".row ha-form");
    expect(form.schema.slice(0, 2)).toEqual([
      { name: "entity", selector: { entity: { multiple: true } } },
      {
        type: "grid",
        name: "",
        column_min_width: "120px",
        // The kind of the whole chart is one field above the rows, not one per slice.
        schema: [
          { name: "name", selector: { text: {} } },
          { name: "color", selector: { color_rgb: {} } },
        ],
      },
    ]);
    expect(el.shadowRoot.querySelector(".series .label").textContent).toBe("Values");
    const kindForm = el.shadowRoot.querySelector("ha-form.kind");
    expect(kindForm.data).toEqual({ type: "donut" });
    expect(form.data.reduce).toBe("last");
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: ["sensor.a", "sensor.c"] } } }));
    expect(events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: ["sensor.a", "sensor.c"], combine: "sum" }]);
    el.setConfig(events.at(-1));
    el.addRow("sensor.d");
    expect(events.at(-1).echarts.series[0]).toMatchObject({ radius: ["40%", "65%"], data: [{ ha_entity: ["sensor.a", "sensor.c"], combine: "sum" }, { ha_entity: "sensor.d" }] });
    el.setConfig(events.at(-1));
    el.removeRow(0);
    expect(events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.d" }]);
    el.setConfig({ type: "x", echarts: {} });
    el.addRow("sensor.c");
    expect(events.at(-1).echarts.series).toEqual([{ type: "line", data: { ha_entity: "sensor.c" } }]);
  });

  it("shows each series as a collapsed panel that says what it shows; a new one opens", async () => {
    const { el, events } = await editor({
      type: "x",
      echarts: { series: [{ type: "bar", name: "Mine", itemStyle: { color: "#ff0000" }, data: { ha_entity: "sensor.a" } }, { data: { ha_entity: "sensor.b" } }] },
    });
    el.hass = { states: { "sensor.b": { attributes: { friendly_name: "Power B" } } } };
    await el.updateComplete;
    const panels = () => [...el.shadowRoot.querySelectorAll("ha-expansion-panel.row")] as any[];
    expect(panels().map((p) => [p.header, p.secondary, p.expanded])).toEqual([
      ["Mine", "sensor.a · Bars", false],
      ["Power B", "sensor.b · Line", false],
    ]);
    expect(panels()[0].querySelector(".dot").getAttribute("style")).toContain("#ff0000");
    // Without a color of its own: the palette color ECharts gives the second series.
    expect(panels()[1].querySelector(".dot").getAttribute("style")).toContain("#b6d634");
    // A new series opens; removing one above moves the open state with its row.
    el.addRow("sensor.c");
    el.setConfig(events.at(-1));
    await el.updateComplete;
    expect(panels().map((p) => p.expanded)).toEqual([false, false, true]);
    panels()[0].querySelector("ha-icon-button.remove").click();
    el.setConfig(events.at(-1));
    await el.updateComplete;
    expect(panels().map((p) => [p.header, p.expanded])).toEqual([
      ["Power B", false],
      ["sensor.c", true],
    ]);
    // Closing is remembered.
    panels()[1].dispatchEvent(new CustomEvent("expanded-changed", { detail: { expanded: false } }));
    el.requestUpdate();
    await el.updateComplete;
    expect(panels()[1].expanded).toBe(false);
  });

  it("speaks the HA language: German texts, English for other languages", async () => {
    const { el } = await editor({ type: "x", echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.a" } }, { data: [1] }] } });
    el.hass = { states: {}, locale: { language: "de" }, language: "de" };
    await el.updateComplete;
    const root = el.shadowRoot;
    expect(root.querySelector(".series .label").textContent).toBe("Datenreihen");
    expect(root.querySelector("ha-form.add").computeLabel()).toBe("Datenreihe hinzufügen");
    expect(root.querySelector("ha-icon-button.remove").label).toBe("Datenreihe entfernen");
    expect(root.querySelectorAll(".row")[1].header).toBe("Eigene Werte");
    const form = root.querySelector(".row ha-form");
    expect(form.computeLabel({ name: "type" })).toBe("Darstellen als");
    expect(form.schema[1].schema[1].selector.select.options.map((o: any) => o.label)).toEqual([
      "Linie",
      "Fläche",
      "Stufen",
      "Glatte Linie",
      "Balken",
      "Punkte",
      "Min-Max-Band",
      "Boxplot",
      "Kerzen",
      "Heatmap",
      "Kreis (ganzes Diagramm)",
      "Ring (ganzes Diagramm)",
      "Tacho (ganzes Diagramm)",
      "Trichter (ganzes Diagramm)",
    ]);
    const options = root.querySelector("ha-form.options");
    expect(options.computeLabel({ name: "span" })).toBe("Zeitraum");
    expect(options.schema[1].schema[1].selector.select.options[0].label).toBe("Wie in meinem Profil");
    expect(options.computeLabel({ name: "more" })).toBe("Weitere Kartenoptionen");
    expect(el.formData).toMatchObject({ span: "Letzte 24h", refresh: "Live" });
    el.setConfig({ ...el._config, time_zone: "Europe/Berlin" });
    await el.updateComplete;
    expect(root.querySelector("ha-form.options").schema[1].schema[1].selector.select.options.at(-1)).toEqual({ value: "Europe/Berlin", label: "Europe/Berlin" });
    expect(localize({ locale: { language: "de-CH" } } as any, "series.type")).toBe("Darstellen als");
    expect(localize({ locale: { language: "fr" } } as any, "series.type")).toBe("Draw as");
    expect(localize(undefined, "series.custom")).toBe("Custom values");
  });

  it("has no chart type of its own: each series has its type, nothing only some charts have", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ smooth: true, data: { ha_entity: "sensor.a" } }, { type: "bar", data: { ha_entity: "sensor.b" } }] } });
    const form = el.shadowRoot.querySelector("ha-form.chart");
    expect(form.schema.map((f: any) => f.name)).toEqual(["title"]);
    expect(form.data).toEqual({ title: "" });
    // Mixed series: a new one is a line; all drawn alike: a new one is drawn like them.
    el.addRow("sensor.c");
    expect(events.at(-1).echarts.series[2]).toEqual({ type: "line", data: { ha_entity: "sensor.c" } });
    const areas = await editor({ type: "x", echarts: { series: [{ type: "line", areaStyle: {}, data: { ha_entity: "sensor.a" } }] } });
    areas.el.addRow("sensor.b");
    expect(areas.events.at(-1).echarts.series[1]).toEqual({ type: "line", areaStyle: {}, data: { ha_entity: "sensor.b" } });
    const odd = await editor({ type: "x", echarts: { series: [{ type: "heatmap", data: { ha_entity: "sensor.a", group: { every: "1h", func: "avg" }, pivot: "day" } }] } });
    odd.el.addRow("sensor.b");
    expect(odd.events.at(-1).echarts.series[1]).toEqual({ type: "line", data: { ha_entity: "sensor.b" } });
    // A pie has the same fields as any chart: no donut switch (radius is YAML), and its radius stays as written.
    const round = await editor({ type: "x", echarts: { series: [{ type: "pie", radius: ["40%", "65%"], data: [{ ha_entity: "sensor.a" }] }] } });
    expect(round.el.shadowRoot.querySelector("ha-form.chart").schema.map((f: any) => f.name)).toEqual(["title"]);
    round.el.addRow("sensor.b");
    expect(round.events.at(-1).echarts.series[0].radius).toEqual(["40%", "65%"]);
  });

  it("edits the items of gauges and funnels like pie slices, with a name of their own", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "gauge", min: 0, max: 100, data: [{ ha_entity: "sensor.a" }] }] } });
    const rows = el.shadowRoot.querySelectorAll(".row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).not.toContain("edit it in YAML");
    const form = rows[0].querySelector("ha-form");
    expect(form.data).toEqual({ entity: ["sensor.a"], name: "", attribute: "", fill: "last", reduce: "last" });
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.a", name: "Humidity" } } }));
    expect(events.at(-1).echarts.series).toEqual([{ type: "gauge", min: 0, max: 100, data: [{ value: { ha_entity: "sensor.a" }, name: "Humidity" }] }]);
    el.setConfig(events.at(-1));
    await el.updateComplete;
    expect(el.shadowRoot.querySelector(".row ha-form").data.name).toBe("Humidity");
    // Without a name (and color) the item is the reference again.
    el.shadowRoot.querySelector(".row ha-form").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.a", name: "" } } }));
    expect(events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.a" }]);
    // Adding an entity adds an item, not a line series next to the gauge.
    el.setConfig(events.at(-1));
    el.addRow("sensor.b");
    expect(events.at(-1).echarts.series).toHaveLength(1);
    expect(events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.a" }, { ha_entity: "sensor.b" }]);
    const funnel = await editor({ type: "x", echarts: { series: [{ type: "funnel", data: [{ name: "Grid", value: { ha_entity: "sensor.a" } }] }] } });
    expect(funnel.el.shadowRoot.querySelector(".row ha-form").data).toMatchObject({ entity: ["sensor.a"], name: "Grid" });
  });

  it("shows source and grouping per series, the rarely needed data fields under More", async () => {
    const { el, events } = await editor({
      type: "x",
      echarts: {
        series: [
          { type: "bar", data: { ha_entity: ["sensor.a", "sensor.b"], combine: "diff" } },
          { data: { ha_entity: "sensor.c", source: "statistics", period: "day", stat: "max", fill: "last", offset: "-1d" } },
        ],
      },
    });
    const forms = el.shadowRoot.querySelectorAll(".row ha-form");
    // The data fields follow entity and the name/type/color line.
    // The data fields: after entity, the name/type/color line and the stacking switch.
    const fields = (form: any) => form.schema.slice(2).filter((f: any) => f.name !== "stack");
    const flat = (list: any[]): any[] => list.flatMap((f: any) => (f.type === "grid" ? flat(f.schema) : [f]));
    const names = (form: any) => flat(fields(form)).map((f: any) => f.name);
    const more = (form: any) => fields(form).find((f: any) => f.name === "more");
    expect(more(forms[0])).toMatchObject({ type: "expandable", flatten: true });
    // Combine only for a list of entities; period and statistic for statistics (for automatic under More); the function once grouped.
    expect(names(forms[0])).toEqual(["combine", "source", "group_every", "more"]);
    expect(flat(more(forms[0]).schema).map((f: any) => f.name)).toEqual(["attribute", "period", "stat", "offset", "fill"]);
    expect(names(forms[1])).toEqual(["source", "period", "stat", "group_every", "more"]);
    expect(more(forms[1]).schema.map((f: any) => f.name)).toEqual(["attribute", "offset", "fill"]);
    expect(forms[1].data).toMatchObject({ source: "statistics", period: "day", stat: "max", fill: "last", offset: "1 day earlier", group_every: "Automatic (chart width)" });
    expect(more(forms[0]).schema[0].selector).toEqual({ attribute: { entity_id: "sensor.a" } });
    // Shapes (range, box …) and state/service sources stay YAML: no list entry for them, but shown when set there.
    const sourceField = fields(forms[0]).find((f: any) => f.name === "source");
    expect(sourceField.selector.select.options.map((o: any) => o.value)).toEqual(["auto", "history", "statistics"]);
    // Grouping: an interval, then a value per interval.
    const data = forms[0].data;
    forms[0].dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...data, group_every: "1d" } } }));
    expect(events.at(-1).echarts.series[0].data).toEqual({ ha_entity: ["sensor.a", "sensor.b"], combine: "diff", group: { every: "1d", func: "avg" } });
    el.setConfig(events.at(-1));
    await el.updateComplete;
    const grouped = el.shadowRoot.querySelectorAll(".row ha-form")[0];
    expect(names(grouped)).toContain("group_func");
    expect(flat(fields(grouped)).find((f: any) => f.name === "group_func").selector.select.options.map((o: any) => o.value)).toEqual([
      "avg", "min", "max", "sum", "first", "last", "median", "delta", "increase", "diff",
    ]);
    // Back to one entity: nothing to combine.
    grouped.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...grouped.data, entity: "sensor.a", group_func: "max" } } }));
    expect(events.at(-1).echarts.series[0].data).toEqual({ ha_entity: "sensor.a", group: { every: "1d", func: "max" } });
    // Automatic keeps period and statistic (its older part comes from statistics); defaults are not written.
    const stats = el.shadowRoot.querySelectorAll(".row ha-form")[1];
    stats.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stats.data, source: "auto", offset: "" } } }));
    expect(events.at(-1).echarts.series[1].data).toEqual({ ha_entity: "sensor.c", period: "day", stat: "max", fill: "last" });
    // Gaps for automatic (whose default is last) are written; null is the default only for statistics.
    stats.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stats.data, source: "auto", fill: "null", offset: "" } } }));
    expect(events.at(-1).echarts.series[1].data).toEqual({ ha_entity: "sensor.c", period: "day", stat: "max", fill: "null" });
    stats.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stats.data, fill: "null" } } }));
    expect(events.at(-1).echarts.series[1].data).toEqual({ ha_entity: "sensor.c", source: "statistics", period: "day", stat: "max", offset: "-1d" });
    // History has no statistics: they go.
    stats.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stats.data, source: "history" } } }));
    expect(events.at(-1).echarts.series[1].data).toEqual({ ha_entity: "sensor.c", source: "history", fill: "last", offset: "-1d" });
  });

  it("shows and writes data values over the card's defaults, durations as they are typed", async () => {
    const { el, events } = await editor({
      type: "x",
      defaults: { source: "statistics", group: { every: "1h", func: "avg" } },
      echarts: { series: [{ name: { ha_entity: "sensor.n" }, data: { ha_entity: "sensor.a", offset: -86400000 } }, { data: { ha_entity: "sensor.b", attribute: "power" } }] },
    });
    const [form, attr] = el.shadowRoot.querySelectorAll(".row ha-form");
    // The defaults are what the card uses; numbers in YAML are milliseconds, shown as durations.
    expect(form.data).toMatchObject({ source: "statistics", group_every: "Every 1h", offset: "1 day earlier" });
    // Picking automatic over a default of statistics is written, else the default would still apply.
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, source: "auto" } } }));
    const series = events.at(-1).echarts.series;
    expect(series[0].data).toEqual({ ha_entity: "sensor.a", offset: -86400000, source: "auto" });
    // A name the field cannot show stays, and the field is not editable.
    expect(series[0].name).toEqual({ ha_entity: "sensor.n" });
    expect(form.schema[1].schema[0]).toMatchObject({ name: "name", disabled: true });
    // An attribute is read from the history: the source says so.
    expect(attr.data.source).toBe("history");
    expect(attr.schema.find((f: any) => f.name === "source").selector.select.options.map((o: any) => o.value)).toEqual(["history"]);
    // A shift from the defaults is turned off with 0 (shown as no shift); grouping and statistic from the defaults
    // have no "none" to pick, it would not count.
    const withDefaults = { offset: "-1d", stat: "mean", group: { every: "1h", func: "max" } };
    const own = { ha_entity: "sensor.a" };
    const shownDefaults = dataValues(own, true, withDefaults);
    expect(applyDataValues(own, shownDefaults, { ...shownDefaults, offset: "" }, withDefaults)).toEqual({ ha_entity: "sensor.a", offset: "0s" });
    expect(dataValues({ ha_entity: "sensor.a", offset: "0s" }, true, withDefaults).offset).toBe("");
    const defaulted = await editor({ type: "x", defaults: withDefaults, echarts: { series: [{ data: { ha_entity: "sensor.a", source: "statistics" } }] } });
    const fields = JSON.stringify(defaulted.el.shadowRoot.querySelector(".row ha-form").schema);
    expect(fields).not.toContain('"value":"","label":"Auto');
    expect(fields).not.toContain("Automatic (chart width)");
  });

  it("writes only the data keys the user changed, keeping YAML as written", () => {
    const ref = { ha_entity: ["sensor.a", "sensor.b"], combine: "sum", period: "hour", source: "auto", group: { func: "raw" }, pivot: "day", transform: "EVAL:(x) => x" };
    const shown = dataValues(ref, true);
    // Every value (group: {func: raw}) is a choice of its own, not "thinned out".
    expect(shown).toMatchObject({ combine: "sum", source: "auto", group_every: "raw", group_func: "raw" });
    // Nothing changed (e.g. only the name): every key stays, defaults included.
    expect(applyDataValues(ref, shown, { ...shown })).toEqual(ref);
    expect(applyDataValues(ref, shown, { ...shown, attribute: "power" })).toEqual({ ...ref, attribute: "power" });
    // From every value to an interval: averaged; back to every value; to thinned out.
    expect(applyDataValues(ref, shown, { ...shown, group_every: "30m" }).group).toEqual({ every: "30m", func: "avg" });
    const hourly = { ha_entity: "sensor.a", group: { every: "1h", func: "max" } };
    expect(applyDataValues(hourly, dataValues(hourly, true), { ...dataValues(hourly, true), group_every: "raw" }).group).toEqual({ func: "raw" });
    expect(applyDataValues(ref, shown, { ...shown, group_every: "" }).group).toBeUndefined();
    // Statistics of changes to automatic: the change goes (automatic shows the reading), the period stays.
    const daily = { ha_entity: "sensor.meter", source: "statistics", period: "day", stat: "change" };
    expect(applyDataValues(daily, dataValues(daily, true), { ...dataValues(daily, true), source: "auto" })).toEqual({ ha_entity: "sensor.meter", period: "day" });
    const means = { ha_entity: "sensor.t", source: "statistics", period: "day", stat: "max" };
    expect(applyDataValues(means, dataValues(means, true), { ...dataValues(means, true), source: "auto" })).toEqual({ ha_entity: "sensor.t", period: "day", stat: "max" });
    // A box plot keeps an interval: clearing the field or "every value" leaves the one it has.
    const box = { ha_entity: "sensor.a", group: { every: "1d", func: "box" } };
    expect(applyDataValues(box, dataValues(box, true), { ...dataValues(box, true), group_every: "" })).toEqual(box);
    expect(applyDataValues(box, dataValues(box, true), { ...dataValues(box, true), group_every: "raw" })).toEqual(box);
    expect(applyDataValues({ ha_entity: "sensor.a", group: { every: "1h", func: "max" } }, dataValues({ ha_entity: "sensor.a", group: { every: "1h", func: "max" } }, true), { group_every: "", group_func: "max" })).toEqual({
      ha_entity: "sensor.a",
    });
    // Pie slices and gauges: no time-series keys.
    expect(Object.keys(dataValues({ ha_entity: "sensor.a" }, false))).toEqual(["attribute", "fill", "reduce"]);
  });

  it("keeps configs valid: heatmaps keep an interval, x pairs stay pairs, diff needs two, labels edited in place", async () => {
    // A heatmap needs its interval: no "automatic" or "every value", a cleared field keeps it.
    const heat = { ha_entity: "sensor.a", pivot: "day", group: { every: "1h", func: "avg" } };
    const heatValues = dataValues(heat, true);
    expect(applyDataValues(heat, heatValues, { ...heatValues, group_every: "" })).toEqual(heat);
    expect(applyDataValues(heat, heatValues, { ...heatValues, group_every: "raw" })).toEqual(heat);
    // Drawn as another kind: days as rows only for heatmaps, x values only for scatter points and lines.
    expect(withKind({ type: "heatmap", data: heat }, "line").data.pivot).toBeUndefined();
    expect(withKind({ type: "scatter", data: { ha_entity: "sensor.a", x: { ha_entity: "sensor.b" } } }, "bar").data.x).toBeUndefined();
    expect(withKind({ type: "scatter", data: { ha_entity: "sensor.a", x: { ha_entity: "sensor.b" } } }, "line").data.x).toEqual({ ha_entity: "sensor.b" });
    // A new series of an x/y chart pairs with the same x values; the list offers no bars or charts of values.
    const pairs = await editor({ type: "x", echarts: { series: [{ type: "scatter", data: { ha_entity: "sensor.a", x: { ha_entity: "sensor.b" } } }] } });
    pairs.el.shadowRoot.querySelector("ha-form.add").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.c" } } }));
    expect(pairs.events.at(-1).echarts.series[1]).toEqual({ type: "scatter", data: { ha_entity: "sensor.c", x: { ha_entity: "sensor.b" } } });
    const kinds = JSON.stringify(pairs.el.shadowRoot.querySelector(".row ha-form").schema);
    expect(kinds).not.toContain('"value":"bar"');
    expect(kinds).not.toContain('"value":"pie"');
    // A difference of two entities: a third one makes it a sum.
    const diff = await editor({ type: "x", echarts: { series: [{ data: { ha_entity: ["sensor.a", "sensor.b"], combine: "diff" } }] } });
    const form = diff.el.shadowRoot.querySelector(".row ha-form");
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, entity: ["sensor.a", "sensor.b", "sensor.c"] } } }));
    expect(diff.events.at(-1).echarts.series[0].data).toEqual({ ha_entity: ["sensor.a", "sensor.b", "sensor.c"] });
    // A label edited in place: the duration in it.
    expect(keyOf([{ key: "24h", label: "Last 24h" }], "Last 12h")).toBe("12h");
    expect(keyOf([{ key: "1h", label: "Alle 1h" }], "Alle 2h")).toBe("2h");
    expect(keyOf([{ key: "24h", label: "Last 24h" }], "3d")).toBe("3d");
    // What the card rejects in the references is said in the editor too.
    const { el } = await editor({ type: "x", echarts: { series: [] } });
    el.optionsChanged(new CustomEvent("value-changed", { detail: { value: { series: [{ type: "line", data: { ha_entity: "sensor.a", pivot: "day" } }] }, isValid: true } }));
    expect(el._error).toMatch(/pivot/);
  });

  it("closing More inside a row leaves the row open", async () => {
    const { el } = await editor({ type: "x", echarts: { series: [{ data: { ha_entity: "sensor.a" } }] } });
    el.open.add(0);
    el.requestUpdate();
    await el.updateComplete;
    el.shadowRoot.querySelector(".row ha-form").dispatchEvent(new CustomEvent("expanded-changed", { detail: { expanded: false }, bubbles: true, composed: true }));
    expect(el.open.has(0)).toBe(true);
  });

  it("switches pies and donuts with their own radius, reduces meters, takes statistics for reduced values", async () => {
    const pie = async (radius: unknown, type: string) => {
      const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "pie", radius, data: [{ ha_entity: "sensor.a" }] }] } });
      el.shadowRoot.querySelector("ha-form.kind").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type } } }));
      return events.at(-1)?.echarts.series[0].radius;
    };
    expect(await pie(["30%", "60%"], "pie")).toBe("60%");
    expect(await pie("60%", "donut")).toEqual(["40%", "60%"]);
    expect(seriesKind({ type: "pie", radius: [0, "70%"] })).toBe("pie");
    // Meter changes become a sum over the span.
    expect(toValueChart([{ data: { ha_entity: "sensor.e", source: "statistics", stat: "change" } }], "pie")[0].data).toEqual([{ ha_entity: "sensor.e", source: "statistics", stat: "change", reduce: "sum" }]);
    // A value reduced from the span: where it comes from can be picked; back to the current state, that goes.
    const summed = { ha_entity: "sensor.e", reduce: "sum", source: "statistics", stat: "change" };
    expect(dataValues(summed, false)).toMatchObject({ source: "statistics", stat: "change" });
    expect(Object.keys(dataValues({ ha_entity: "sensor.e" }, false))).not.toContain("source");
    expect(applyDataValues(summed, dataValues(summed, false), { ...dataValues(summed, false), reduce: "last" })).toEqual({ ha_entity: "sensor.e" });
    // A single item (data: {ha_entity}) is a list of one: adding keeps it.
    const single = await editor({ type: "x", echarts: { series: [{ type: "pie", data: { ha_entity: "sensor.a" } }] } });
    single.el.shadowRoot.querySelector("ha-form.add").dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.b" } } }));
    expect(single.events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.a" }, { ha_entity: "sensor.b" }]);
    // Small values get a scale they move on.
    expect(gaugeScale([{ state: "0.4" }])).toEqual({ max: 1 });
  });

  it("links the ECharts guide and options; pastes JSON in a dialog as the options", async () => {
    const { el, events } = await editor({ type: "x", span: "24h", echarts: { series: [{ data: { ha_entity: "sensor.a" } }] } });
    const links = [...el.shadowRoot.querySelectorAll("p.label a")].map((a: any) => a.href);
    expect(links).toEqual(["https://echarts.apache.org/handbook/en/get-started/", "https://echarts.apache.org/en/option.html"]);
    const dialog = el.shadowRoot.querySelector("dialog.paste-dialog");
    expect(dialog.open).toBe(false);
    expect(el.shadowRoot.querySelector(".paste-json").textContent.trim()).toBe("Paste from JSON…");
    el.shadowRoot.querySelector(".paste-json").click();
    await new Promise((r) => setTimeout(r));
    await el.updateComplete;
    expect(dialog.open).toBe(true);
    const field = dialog.querySelector("textarea");
    const paste = dialog.querySelector(".paste-merge");
    const replace = dialog.querySelector(".paste-replace");
    // Nothing to paste yet.
    expect(paste.disabled).toBe(true);
    expect(replace.disabled).toBe(true);
    // What cannot be read stays in the field, with the reason; the dialog stays open.
    field.value = "{ formatter: function () {} }";
    field.dispatchEvent(new Event("input"));
    await el.updateComplete;
    paste.click();
    await el.updateComplete;
    expect(dialog.querySelector(".paste-error").textContent).toContain("functions are not taken over");
    expect(dialog.open).toBe(true);
    expect(field.value).toBe("{ formatter: function () {} }");
    expect(events).toHaveLength(0);
    // Merged (also with Ctrl+Enter): the series with its entity stays, the pasted keys come in, objects key by key.
    field.value = "option = { legend: { top: 0 }, tooltip: { trigger: 'axis' } };";
    field.dispatchEvent(new Event("input"));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }));
    await el.updateComplete;
    expect(events.at(-1)).toEqual({
      type: "x",
      span: "24h",
      echarts: { series: [{ data: { ha_entity: "sensor.a" } }], legend: { top: 0 }, tooltip: { trigger: "axis" } },
    });
    expect(dialog.open).toBe(false);
    expect(dialog.querySelector(".paste-error").hidden).toBe(true);
    const open = async (text: string) => {
      el.setConfig(events.at(-1));
      el.shadowRoot.querySelector(".paste-json").click();
      await new Promise((r) => setTimeout(r));
      await el.updateComplete;
      // Opened again, the field is empty.
      expect(field.value).toBe("");
      field.value = text;
      field.dispatchEvent(new Event("input"));
      await el.updateComplete;
    };
    await open("{ legend: { left: 'center' }, series: [{ type: 'bar', data: [3] }] }");
    paste.click();
    // Lists such as series are replaced whole.
    expect(events.at(-1).echarts).toEqual({ series: [{ type: "bar", data: [3] }], legend: { top: 0, left: "center" }, tooltip: { trigger: "axis" } });
    // Replaced: only what was pasted.
    await open("option = { xAxis: { type: 'category', data: ['Mon'] }, yAxis: {}, series: [{ type: 'bar', data: [3] }] };");
    replace.click();
    expect(events.at(-1)).toEqual({ type: "x", span: "24h", echarts: { xAxis: { type: "category", data: ["Mon"] }, yAxis: {}, series: [{ type: "bar", data: [3] }] } });
    // A whole card config: its other keys come along, the card type stays.
    await open('{"type": "other", "span": "7d", "echarts": {"series": []}}');
    replace.click();
    expect(events.at(-1)).toEqual({ type: "x", span: "7d", echarts: { series: [] } });
    await open('{"span": "1d", "echarts": {"title": {"text": "T"}}}');
    paste.click();
    expect(events.at(-1)).toEqual({ type: "x", span: "1d", echarts: { series: [], title: { text: "T" } } });
    // The reason in the HA language.
    el.hass = { states: {}, locale: { language: "de" }, language: "de" };
    el.shadowRoot.querySelector(".paste-json").click();
    await new Promise((r) => setTimeout(r));
    field.value = "{ a: 1\n b: 2 }";
    field.dispatchEvent(new Event("input"));
    await el.updateComplete;
    paste.click();
    await el.updateComplete;
    expect(dialog.querySelector(".paste-error").textContent).toBe('Konnte nicht gelesen werden: "," oder "}" erwartet (Zeile 2)');
    dialog.querySelector(".paste-cancel").click();
    // Cancel closes without a change.
    el.shadowRoot.querySelector(".paste-json").click();
    await new Promise((r) => setTimeout(r));
    const count = events.length;
    dialog.querySelector(".paste-cancel").click();
    expect(dialog.open).toBe(false);
    expect(events).toHaveLength(count);
  });

  it("edits series and items without an entity: name, kind, color, stacking, a fixed number", async () => {
    const sales = { name: "sales", type: "bar", data: [5, 20, 36] };
    const { el, events } = await editor({ type: "x", echarts: { xAxis: { data: ["A", "B", "C"] }, series: [sales, { type: "bar", stack: "total", data: { ha_entity: "sensor.a" } }] } });
    const row = el.shadowRoot.querySelector(".row.custom");
    expect([row.header, row.secondary]).toEqual(["sales", "Custom values · Bars"]);
    const form = row.querySelector("ha-form");
    expect(form.data).toEqual({ name: "sales", type: "bar", stack: false });
    // Kinds that work with values written in YAML; no charts of values (they take entities).
    expect(form.schema[0].schema[1].selector.select.options.map((o: any) => o.value)).toEqual(["line", "area", "step", "smooth", "bar", "scatter"]);
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, name: "Sales", color: [255, 0, 0] } } }));
    expect(events.at(-1).echarts.series[0]).toEqual({ name: "Sales", type: "bar", data: [5, 20, 36], itemStyle: { color: "#ff0000" } });
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, stack: true } } }));
    expect(events.at(-1).echarts.series[0]).toEqual({ ...sales, stack: "total" });
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...form.data, type: "area" } } }));
    expect(events.at(-1).echarts.series[0]).toEqual({ ...sales, type: "line", areaStyle: {} });
    // A fixed slice of a pie: its number, name and color; a plain number until it has more.
    const pie = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [{ ha_entity: "sensor.a" }, 5] }] } });
    const slice = pie.el.shadowRoot.querySelectorAll(".row")[1];
    const sliceForm = slice.querySelector("ha-form");
    expect(sliceForm.data).toEqual({ name: "", value: 5 });
    expect(slice.querySelector(".custom-note").hidden).toBe(true);
    sliceForm.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { name: "", value: 7 } } }));
    expect(pie.events.at(-1).echarts.series[0].data[1]).toBe(7);
    sliceForm.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { name: "Rest", value: 5 } } }));
    expect(pie.events.at(-1).echarts.series[0].data[1]).toEqual({ value: 5, name: "Rest" });
  });

  it("names the Data fields in the HA language", async () => {
    const { el } = await editor({ type: "x", echarts: { series: [{ data: { ha_entity: "sensor.a", source: "statistics" } }] } });
    el.hass = { states: {}, locale: { language: "de" }, language: "de" };
    await el.updateComplete;
    const form = el.shadowRoot.querySelector(".row ha-form");
    expect(form.computeLabel({ name: "more" })).toBe("Mehr");
    expect(form.computeLabel({ name: "group_every" })).toBe("Gruppieren");
    expect(form.computeHelper({ name: "offset" })).toContain("gestern");
    const stat = form.schema.slice(2).find((f: any) => f.type === "grid").schema[1];
    expect(stat.selector.select.options.map((o: any) => o.label)).toEqual(["Automatisch", "Mittelwert", "Minimum", "Maximum", "Summe", "Zustand (Zählerstand)", "Änderung"]);
  });

  it("edits the title as plain text, leaves live titles to YAML", async () => {
    const { el, events } = await editor({ type: "x", echarts: { title: { text: "Alt", left: "center" } } });
    const form = el.shadowRoot.querySelector("ha-form.chart");
    expect(form.data.title).toBe("Alt");
    expect(form.computeLabel({ name: "title" })).toBe("Title");
    form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { title: "Neu" } } }));
    expect(events.at(-1).echarts.title).toEqual({ text: "Neu", left: "center" });
    el.setConfig({ type: "x", echarts: { title: { text: "Alt" } } });
    el.chartChanged(new CustomEvent("value-changed", { detail: { value: { title: "" } } }));
    expect(events.at(-1).echarts.title).toBeUndefined();
    const n = events.length;
    el.chartChanged(new CustomEvent("value-changed", { detail: { value: { title: "" } } }));
    expect(events).toHaveLength(n);
    // A live title stays YAML; with nothing else to show there, the form is left out.
    const live = await editor({ type: "x", echarts: { title: { text: { ha_entity: "sensor.a" } } } });
    await live.el.updateComplete;
    expect(live.el.shadowRoot.querySelector("ha-form.chart").hidden).toBe(true);
    expect(live.el.shadowRoot.querySelector("ha-form.chart").schema).toEqual([]);
    const livePie = await editor({ type: "x", echarts: { title: { text: { ha_entity: "sensor.a" } }, series: [{ type: "pie", data: [] }] } });
    expect(livePie.el.shadowRoot.querySelector("ha-form.chart").schema).toEqual([]);
  });

  it("picks colors per series and per pie slice (itemStyle.color)", async () => {
    const { el, events } = await editor({
      type: "x",
      echarts: { series: [{ itemStyle: { color: "#29b6f6" }, data: { ha_entity: "sensor.a" } }, { itemStyle: { color: "var(--primary-color)" }, data: { ha_entity: "sensor.b" } }] },
    });
    const forms = el.shadowRoot.querySelectorAll(".row ha-form");
    expect(forms[0].data.color).toEqual([41, 182, 246]);
    expect(forms[1].data.color).toBeUndefined();
    expect(forms[0].computeHelper({ name: "color" })).toBeUndefined();
    expect(forms[1].computeHelper({ name: "color" })).toBe("Other: var(--primary-color)");
    expect(forms[1].computeHelper({ name: "name" })).toBeUndefined();
    const long = await editor({ type: "x", echarts: { series: [{ itemStyle: { color: "EVAL:({ value }) => value > 3 ? '#43a047' : '#ef6c00'" }, data: { ha_entity: "sensor.a" } }] } });
    expect(long.el.shadowRoot.querySelector(".row ha-form").computeHelper({ name: "color" })).toBe("Other: EVAL:({ value }) => value > 3 ? '#43a04…");
    forms[1].dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.b", name: "", type: "line" } } }));
    expect(events.at(-1).echarts.series[1].itemStyle.color).toBe("var(--primary-color)");
    forms[0].dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.a", name: "", type: "line", color: [255, 0, 16] } } }));
    expect(events.at(-1).echarts.series[0].itemStyle.color).toBe("#ff0010");
    const pie = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [{ ha_entity: "sensor.a" }, { ha_entity: "sensor.b" }] }] } });
    pie.el.shadowRoot.querySelectorAll(".row ha-form")[1].dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.b", color: [0, 0, 0] } } }));
    expect(pie.events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.a" }, { value: { ha_entity: "sensor.b" }, itemStyle: { color: "#000000" } }]);
    // The slice with its own color stays editable, and keeps its other keys.
    pie.el.setConfig(pie.events.at(-1));
    await pie.el.updateComplete;
    const second = pie.el.shadowRoot.querySelectorAll(".row ha-form")[1];
    expect(second.data).toMatchObject({ entity: ["sensor.b"], color: [0, 0, 0] });
    second.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.c", color: [0, 0, 0] } } }));
    expect(pie.events.at(-1).echarts.series[0].data[1]).toEqual({ value: { ha_entity: "sensor.c" }, itemStyle: { color: "#000000" } });
    expect(hexToRgb("#abc")).toEqual([170, 187, 204]);
    expect(hexToRgb(5)).toBeUndefined();
  });

  it("resets a color the picker shows; colors set in YAML (var(), EVAL) stay as written", async () => {
    const own = { color: "#29b6f6", borderRadius: 4 };
    const { el, events } = await editor({
      type: "x",
      echarts: {
        series: [
          { itemStyle: own, data: { ha_entity: "sensor.a" } },
          { itemStyle: { color: "#ef6c00" }, data: { ha_entity: "sensor.b" } },
          { itemStyle: { color: "var(--primary-color)" }, data: { ha_entity: "sensor.c" } },
          { itemStyle: { color: "EVAL:({ value }) => value > 3 ? '#43a047' : '#ef6c00'" }, data: { ha_entity: "sensor.d" } },
        ],
      },
    });
    const rows = el.shadowRoot.querySelectorAll(".row");
    // Only rows whose color the picker shows can be reset.
    expect([...rows].map((r: Element) => !!r.querySelector("button.reset-color"))).toEqual([true, true, false, false]);
    expect(rows[0].querySelector("button.reset-color").textContent).toBe("Reset color");
    rows[0].querySelector("button.reset-color").click();
    // Other itemStyle keys stay; an itemStyle left empty goes.
    expect(events.at(-1).echarts.series[0]).toEqual({ itemStyle: { borderRadius: 4 }, data: { ha_entity: "sensor.a" } });
    el.setConfig(events.at(-1));
    await el.updateComplete;
    el.shadowRoot.querySelectorAll(".row")[1].querySelector("button.reset-color").click();
    const series = events.at(-1).echarts.series;
    expect(series[1]).toEqual({ data: { ha_entity: "sensor.b" } });
    expect(series[2].itemStyle.color).toBe("var(--primary-color)");
    expect(series[3].itemStyle.color).toMatch(/^EVAL:/);
    // Editing a row whose color the picker cannot show (it sends none) keeps that color.
    el.setConfig(events.at(-1));
    await el.updateComplete;
    el.shadowRoot.querySelectorAll(".row ha-form")[3].dispatchEvent(new CustomEvent("value-changed", { detail: { value: { entity: "sensor.e", name: "x", type: "line" } } }));
    expect(events.at(-1).echarts.series[3]).toMatchObject({ name: "x", itemStyle: { color: series[3].itemStyle.color }, data: { ha_entity: "sensor.e" } });

    // A pie slice with nothing left but its reference is the reference again.
    const pie = await editor({ type: "x", echarts: { series: [{ type: "pie", data: [{ value: { ha_entity: "sensor.a" }, itemStyle: { color: "#000000" } }] }] } });
    pie.el.shadowRoot.querySelector("button.reset-color").click();
    expect(pie.events.at(-1).echarts.series[0].data).toEqual([{ ha_entity: "sensor.a" }]);
  });

  it("feeds the YAML editor its own changes only once (no cursor reset while typing), changes from elsewhere again", async () => {
    const { el, events } = await editor({ type: "x", echarts: { a: 1 } });
    const yaml = el.shadowRoot.querySelector("ha-yaml-editor");
    yaml.setValue = vi.fn();
    // Typed in the field: HA hands the config back, the field keeps its text and cursor.
    el.optionsChanged(new CustomEvent("value-changed", { detail: { value: { a: 2 }, isValid: true } }));
    el.setConfig(events.at(-1));
    await el.updateComplete;
    expect(yaml.setValue).not.toHaveBeenCalled();
    expect(yaml.defaultValue).toEqual({ a: 1 });
    // Changed in HA's code editor (or undone): the field shows the new block, typing there must not bring back the old one.
    el.setConfig({ type: "x", echarts: { b: 3 } });
    expect(yaml.setValue).toHaveBeenCalledWith({ b: 3 });
    el.setConfig({ type: "x", span: "7d", echarts: { b: 3 } });
    expect(yaml.setValue).toHaveBeenCalledTimes(1);
  });
});
