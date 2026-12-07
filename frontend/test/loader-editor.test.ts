// @vitest-environment happy-dom
// ECharts loader (page global, echarts_url, conflicts, missing) and the editor's config-changed events.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { localize } from "../src/localize";
import { GestureGuard } from "../src/actions";
import { applyDataValues, dataValues, hexToRgb, seriesKind, spanValue, withKind } from "../src/editor";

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
    const { defaultEChartsUrl, integrationEChartsUrl } = await import("../src/echarts-loader");
    // In tests the module URL has no ?echarts=, like a card loaded without the integration.
    expect(defaultEChartsUrl()).toBeUndefined();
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
    expect(rows[0].querySelector("ha-form").data).toMatchObject({ entity: "sensor.a", name: "Old", type: "line", group_every: "1h", group_func: "avg" });
    const typeField = rows[0].querySelector("ha-form").schema[1].schema[1];
    expect(typeField.selector.select.options.map((o: any) => o.value)).toEqual(["line", "area", "bar", "scatter"]);
    expect(rows[1].textContent).toContain("edit it in YAML");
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

  it("adds a series for the entity picked below the list, drawn like the others, and removes series", async () => {
    const { el, events } = await editor({ type: "x", echarts: { series: [{ type: "bar", data: { ha_entity: "sensor.a" } }] } });
    const picker = el.shadowRoot.querySelector("ha-entity-picker.add");
    picker.dispatchEvent(new CustomEvent("value-changed", { detail: { value: "" } }));
    expect(events).toHaveLength(0);
    picker.dispatchEvent(new CustomEvent("value-changed", { detail: { value: "sensor.b" } }));
    expect(events.at(-1).echarts.series).toEqual([{ type: "bar", data: { ha_entity: "sensor.a" } }, { type: "bar", data: { ha_entity: "sensor.b" } }]);
    expect(picker.value).toBe("");
    await el.updateComplete;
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
      { name: "entity", required: true, selector: { entity: { multiple: true } } },
      {
        type: "grid",
        name: "",
        column_min_width: "120px",
        schema: [
          { name: "name", selector: { text: {} } },
          { name: "color", selector: { color_rgb: {} } },
        ],
      },
    ]);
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
    expect(panels()[1].querySelector(".dot")).toBeNull();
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
    expect(root.querySelector("ha-entity-picker.add").label).toBe("Datenreihe hinzufügen");
    expect(root.querySelector("ha-icon-button.remove").label).toBe("Datenreihe entfernen");
    expect(root.querySelectorAll(".row")[1].textContent).toContain("Datenreihe 2: kein ha_entity");
    const form = root.querySelector(".row ha-form");
    expect(form.computeLabel({ name: "type" })).toBe("Darstellen als");
    expect(form.schema[1].schema[1].selector.select.options.map((o: any) => o.label)).toEqual(["Linie", "Fläche", "Balken", "Punkte"]);
    const options = root.querySelector("ha-form.options");
    expect(options.computeLabel({ name: "span" })).toBe("Zeitraum (z. B. 24h, 7d)");
    expect(options.schema[1].schema[1].selector.select.options[0].label).toBe("Wie in meinem Profil");
    expect(options.computeLabel({ name: "more" })).toBe("Weitere Kartenoptionen");
    expect(el.formData).toMatchObject({ span: "Letzte 24h", refresh: "Live" });
    el.setConfig({ ...el._config, time_zone: "Europe/Berlin" });
    await el.updateComplete;
    expect(root.querySelector("ha-form.options").schema[1].schema[1].selector.select.options.at(-1)).toEqual({ value: "Europe/Berlin", label: "Europe/Berlin" });
    expect(localize({ locale: { language: "de-CH" } } as any, "series.type")).toBe("Darstellen als");
    expect(localize({ locale: { language: "fr" } } as any, "series.type")).toBe("Draw as");
    expect(localize(undefined, "series.no_ref", { n: 3 })).toBe("Series 3: no ha_entity – edit it in YAML below.");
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
    expect(form.data).toEqual({ entity: "sensor.a", name: "", attribute: "", fill: "null" });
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
    expect(funnel.el.shadowRoot.querySelector(".row ha-form").data).toMatchObject({ entity: "sensor.a", name: "Grid" });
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
    const fields = (form: any) => form.schema.slice(2);
    const flat = (list: any[]): any[] => list.flatMap((f: any) => (f.type === "grid" ? flat(f.schema) : [f]));
    const names = (form: any) => flat(fields(form)).map((f: any) => f.name);
    const more = (form: any) => fields(form).find((f: any) => f.name === "more");
    expect(more(forms[0])).toMatchObject({ type: "expandable", flatten: true });
    // Combine only for a list of entities; period and statistic only for statistics; the function once grouped.
    expect(names(forms[0])).toEqual(["combine", "source", "group_every", "more"]);
    expect(names(forms[1])).toEqual(["source", "period", "stat", "group_every", "more"]);
    expect(more(forms[1]).schema.map((f: any) => f.name)).toEqual(["attribute", "offset", "fill"]);
    expect(forms[1].data).toMatchObject({ source: "statistics", period: "day", stat: "max", fill: "last", offset: "-1d", group_every: "" });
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
    // Leaving statistics drops its period and statistic; defaults are not written.
    const stats = el.shadowRoot.querySelectorAll(".row ha-form")[1];
    stats.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...stats.data, source: "auto", fill: "null", offset: "" } } }));
    expect(events.at(-1).echarts.series[1].data).toEqual({ ha_entity: "sensor.c" });
  });

  it("writes only the data keys the user changed, keeping YAML as written", () => {
    const ref = { ha_entity: ["sensor.a", "sensor.b"], combine: "sum", period: "hour", source: "auto", group: { func: "raw" }, pivot: "day", transform: "EVAL:(x) => x" };
    const shown = dataValues(ref, true);
    expect(shown).toMatchObject({ combine: "sum", source: "auto", group_every: "", group_func: "raw" });
    // Nothing changed (e.g. only the name): every key stays, defaults included.
    expect(applyDataValues(ref, shown, { ...shown })).toEqual(ref);
    expect(applyDataValues(ref, shown, { ...shown, attribute: "power" })).toEqual({ ...ref, attribute: "power" });
    // A typed interval, a group without one stays "raw".
    expect(applyDataValues(ref, shown, { ...shown, group_every: "30m" }).group).toEqual({ every: "30m", func: "raw" });
    expect(applyDataValues({ ha_entity: "sensor.a", group: { every: "1h", func: "max" } }, dataValues({ ha_entity: "sensor.a", group: { every: "1h", func: "max" } }, true), { group_every: "", group_func: "max" })).toEqual({
      ha_entity: "sensor.a",
    });
    // Pie slices and gauges: no time-series keys.
    expect(Object.keys(dataValues({ ha_entity: "sensor.a" }, false))).toEqual(["attribute", "fill"]);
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
    expect(second.data).toMatchObject({ entity: "sensor.b", color: [0, 0, 0] });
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
    expect([...rows].map((r: Element) => !!r.querySelector("ha-icon-button.reset-color"))).toEqual([true, true, false, false]);
    expect(rows[0].querySelector("ha-icon-button.reset-color").label).toBe("Default color");
    rows[0].querySelector("ha-icon-button.reset-color").click();
    // Other itemStyle keys stay; an itemStyle left empty goes.
    expect(events.at(-1).echarts.series[0]).toEqual({ itemStyle: { borderRadius: 4 }, data: { ha_entity: "sensor.a" } });
    el.setConfig(events.at(-1));
    await el.updateComplete;
    el.shadowRoot.querySelectorAll(".row")[1].querySelector("ha-icon-button.reset-color").click();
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
    pie.el.shadowRoot.querySelector("ha-icon-button.reset-color").click();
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
