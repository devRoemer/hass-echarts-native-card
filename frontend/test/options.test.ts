// @vitest-environment happy-dom
// buildOptions: references resolved, "we only fill what is empty", user always wins.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { axisTooltip, bandRenderItem, liveText, bucketLabels, buildOptions, dataUpdate, dayBucket, escapeHtml, nearestValue, refAt, resolveSeries, zoneTicks, type BuildContext } from "../src/options";
import { findRefs, type FoundRef } from "../src/refs";
import { echartsLocale, formatNumber } from "../src/format";
import { toolboxTexts } from "../src/localize";
import { echartsTheme } from "../src/theme";
import type { HassEntity, HomeAssistant, SeriesPoint } from "../src/types";

const H = 3_600_000;
const D = 86_400_000;

const state = (entity_id: string, s: string, attributes: Record<string, unknown> = {}): HassEntity => ({
  entity_id,
  state: s,
  attributes,
  last_changed: "",
  last_updated: "",
});

const hass: HomeAssistant = {
  states: {
    "sensor.t": state("sensor.t", "21.46", { friendly_name: "Temp", unit_of_measurement: "°C" }),
    "sensor.h": state("sensor.h", "55", { friendly_name: "Hum", unit_of_measurement: "%" }),
    "sensor.off": state("sensor.off", "unavailable", { friendly_name: "Off" }),
  },
  entities: { "sensor.t": { entity_id: "sensor.t", display_precision: 1 } },
  config: { time_zone: "Europe/Berlin" },
  locale: { language: "de", number_format: "language" },
  language: "de",
  themes: { darkMode: false },
  connection: { subscribeMessage: async () => async () => undefined },
  callWS: async () => ({}) as any,
  formatEntityState: (s) => `${s.state} ${s.attributes.unit_of_measurement ?? ""}`.trim(),
};

beforeAll(() => {
  document.documentElement.style.setProperty("--primary-text-color", "#111111");
  document.documentElement.style.setProperty("--secondary-text-color", "#666666");
  document.documentElement.style.setProperty("--divider-color", "#dddddd");
  document.documentElement.style.setProperty("--card-background-color", "#fafafa");
  document.documentElement.style.setProperty("--primary-color", "#03a9f4");
  document.documentElement.style.setProperty("--my-red", "#ff0000");
});

/** Builds the options; time series get two points, `data` overrides them per series index. */
function build(echarts: Record<string, any>, extra: Partial<BuildContext> = {}, data: Record<number, SeriesPoint[]> = {}) {
  const refs = findRefs(echarts, {});
  const seriesData = new Map<FoundRef, SeriesPoint[]>();
  refs.forEach((r) => r.kind === "series" && seriesData.set(r, data[r.seriesIndex!] ?? [[0, 1], [1, 2]]));
  const ctx: BuildContext = { echarts, refs, hass, el: document.documentElement, timeZone: "Europe/Berlin", seriesData, transforms: new Map(), ...extra };
  return { options: buildOptions(ctx), ctx };
}

const ts = { series: [{ data: { ha_entity: "sensor.t" } }] };
const pie = (...entities: string[]) => ({ series: [{ type: "pie", data: entities.map((ha_entity) => ({ ha_entity })) }] });

describe("fills only what is empty", () => {
  it("defaults for time series", () => {
    const { options } = build(ts, { range: { start: 1000, end: 2000 } });
    expect(options.animation).toBe(false);
    expect(options.tooltip).toMatchObject({ trigger: "axis", padding: 0 });
    expect(options.series[0]).toMatchObject({ type: "line", showSymbol: false, name: "Temp" });
    expect(options.xAxis).toMatchObject({ type: "time", min: 1000, max: 2000, containShape: false, axisLabel: { showMinLabel: false, showMaxLabel: false } });
    expect(options.yAxis).toMatchObject({ scale: true });
    expect(options.legend).toBeUndefined();
    expect(options.grid).toMatchObject({ left: 10, right: 15, top: 16, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" });
  });
  it("keeps room right of the plot for the labels of horizontal markLines", () => {
    const right = (markLine: Record<string, any>) => build({ series: [{ data: { ha_entity: "sensor.t" }, markLine }] }).options.grid.right;
    expect(right({ label: { formatter: "Setpoint" }, data: [{ yAxis: 21 }] })).toBe(66);
    expect(right({ data: [{ type: "average" }] })).toBe(52);
    expect(right({ label: { show: false }, data: [{ yAxis: 21 }] })).toBe(15);
    expect(right({ data: [{ xAxis: 5 }] })).toBe(15);
  });
  it("user values win", () => {
    const { options } = build(
      { animation: true, tooltip: { trigger: "item" }, xAxis: { type: "value", min: 5 }, yAxis: { scale: false }, grid: { top: 0 }, series: [{ type: "scatter", data: { ha_entity: "sensor.t" } }] },
      { range: { start: 1000, end: 2000 } },
    );
    expect(options.animation).toBe(true);
    expect(options.tooltip.trigger).toBe("item");
    expect(options.series[0].type).toBe("scatter");
    expect(options.series[0].showSymbol).toBeUndefined();
    expect(options.xAxis).toEqual({ type: "value", min: 5 });
    expect(options.yAxis.scale).toBe(false);
    expect(options.grid).toEqual({ top: 0 });
  });
  it("a user's min or max leaves the span alone", () => {
    expect(build({ ...ts, xAxis: { max: 9 } }, { range: { start: 1000, end: 2000 } }).options.xAxis).toMatchObject({ type: "time", max: 9 });
    expect(build({ ...ts, xAxis: { max: 9 } }, { range: { start: 1000, end: 2000 } }).options.xAxis.min).toBeUndefined();
  });
  it("a user's edge labels stay", () => {
    const x = build({ ...ts, xAxis: { axisLabel: { showMaxLabel: true } } }, { range: { start: 1000, end: 2000 } }).options.xAxis;
    expect(x.axisLabel).toMatchObject({ showMinLabel: false, showMaxLabel: true });
  });
  it("a user's containShape stays", () => {
    expect(build({ ...ts, xAxis: { containShape: true } }, { range: { start: 1000, end: 2000 } }).options.xAxis.containShape).toBe(true);
  });
  it("a user's min or max keeps ECharts' containShape", () => {
    expect(build({ ...ts, xAxis: { max: 9 } }, { range: { start: 1000, end: 2000 } }).options.xAxis.containShape).toBeUndefined();
  });
  it("bars start at zero, other series fit the axis to the data", () => {
    const { options } = build({ series: [{ type: "bar", data: { ha_entity: "sensor.t" } }, { type: "line", yAxisIndex: 1, data: { ha_entity: "sensor.h" } }], yAxis: [{}, {}] });
    expect(options.yAxis[0].scale).toBeUndefined();
    expect(options.yAxis[1].scale).toBe(true);
  });
  it("titles sit at the top left of the card unless placed by the user", () => {
    expect(build({ ...ts, title: { text: "T" } }).options.title).toMatchObject({ top: 0, left: 10 });
    const titles = build({ ...ts, title: [{ text: "A" }, { text: "B", top: 20, left: "center" }, { text: "C", bottom: 0, right: 0 }] }).options.title;
    expect(titles.map((t: any) => [t.top, t.left])).toEqual([[0, 10], [20, "center"], [undefined, undefined]]);
  });
  it("charts without axes get none", () => {
    const { options } = build(pie("sensor.t", "sensor.h"));
    expect(options.xAxis).toBeUndefined();
    expect(options.yAxis).toBeUndefined();
    expect(options.grid).toBeUndefined();
    expect(options.tooltip.trigger).toBe("item");
  });
  it("only the first x-axis of several is the time axis", () => {
    const { options } = build({ ...ts, xAxis: [{}, { type: "category" }] }, { range: { start: 1, end: 2 } });
    expect(options.xAxis[0]).toMatchObject({ type: "time", min: 1, max: 2 });
    expect(options.xAxis[1]).toEqual({ type: "category" });
  });
});

describe("names and legend", () => {
  it("names series after the entity", () => {
    const { options } = build({ series: [{ data: { ha_entity: "sensor.t" } }, { name: "Mine", data: { ha_entity: "sensor.h" } }] });
    expect(options.series.map((s: any) => s.name)).toEqual(["Temp", "Mine"]);
  });
  it("names attribute series with the attribute", () => {
    expect(build({ series: [{ data: { ha_entity: "sensor.t", attribute: "x" } }] }).options.series[0].name).toBe("Temp x");
  });
  it("turns item references into named values (pie slices)", () => {
    const { options } = build({ series: [{ type: "pie", data: [{ ha_entity: "sensor.t" }, { name: "Own", value: { ha_entity: "sensor.h" } }, 7] }] });
    expect(options.series[0].data).toEqual([{ name: "Temp", value: 21.46 }, { name: "Own", value: 55 }, 7]);
  });
  it("shows a legend for more than one series or slice, below the chart", () => {
    expect(build({ series: [{ data: { ha_entity: "sensor.t" } }, { data: { ha_entity: "sensor.h" } }] }).options.legend).toEqual({ type: "scroll", bottom: 0 });
    const round = build(pie("sensor.t", "sensor.h")).options;
    expect(round.legend).toEqual({ type: "scroll", bottom: 0 });
    // Room for the legend below the pie.
    expect(round.series[0]).toMatchObject({ center: ["50%", "45%"], radius: "65%" });
    expect(build({ ...pie("sensor.t"), legend: { right: 0 } }).options.legend).toEqual({ right: 0 });
  });
  it("leaves room for the legend, a title and the toolbox", () => {
    expect(build({ series: [{ data: { ha_entity: "sensor.t" } }, { data: { ha_entity: "sensor.h" } }] }).options.grid).toMatchObject({ top: 16, bottom: 36 });
    expect(build({ ...ts, title: { text: "T" } }).options.grid.top).toBe(40);
    expect(build({ ...ts, dataZoom: { type: "inside" } }, { zoom: true, range: { start: 1, end: 2 } }).options.grid.top).toBe(36);
    expect(build({ ...ts, legend: { show: false } }).options.grid.bottom).toBe(8);
  });
});

describe("names from HA", () => {
  const rooms: HomeAssistant = {
    ...hass,
    states: {
      ...hass.states,
      "sensor.k": state("sensor.k", "18", { friendly_name: "Thermometer Temperatur", unit_of_measurement: "°C" }),
      "sensor.w": state("sensor.w", "20", { friendly_name: "Thermometer Temperatur", unit_of_measurement: "°C" }),
    },
    // Like HA: device and entity name by default, area in front when asked for.
    formatEntityName: (s, parts) =>
      parts ? (({ "sensor.k": "Küche Thermometer Temperatur", "sensor.w": "Wohnzimmer Thermometer Temperatur" })[s.entity_id] ?? "?") : s.attributes.friendly_name,
  };
  it("come from HA's formatEntityName (device and entity name), as in HA's own cards", () => {
    const heating: HomeAssistant = {
      ...hass,
      states: { ...hass.states, "sensor.m": state("sensor.m", "20", { friendly_name: "Median Temperatur", unit_of_measurement: "°C" }) },
      formatEntityName: (s) => (s.entity_id === "sensor.m" ? "Heizkreis Fußboden Median Temperatur" : s.attributes.friendly_name),
    };
    expect(build({ series: [{ data: { ha_entity: "sensor.m" } }] }, { hass: heating }).options.series[0].name).toBe("Heizkreis Fußboden Median Temperatur");
    expect(build(pie("sensor.m"), { hass: heating }).options.series[0].data[0].name).toBe("Heizkreis Fußboden Median Temperatur");
    // Older HA without the helper, or a helper that fails: the friendly_name attribute.
    expect(build({ series: [{ data: { ha_entity: "sensor.m" } }] }, { hass: { ...heating, formatEntityName: undefined } }).options.series[0].name).toBe("Median Temperatur");
    const failing = { ...heating, formatEntityName: () => { throw new Error("registry not loaded"); } };
    expect(build({ series: [{ data: { ha_entity: "sensor.m" } }] }, { hass: failing }).options.series[0].name).toBe("Median Temperatur");
  });
  it("names that would repeat get area and device from HA, unique ones stay short", () => {
    const { options } = build({ series: [{ data: { ha_entity: "sensor.k" } }, { data: { ha_entity: "sensor.w" } }, { data: { ha_entity: "sensor.h" } }] }, { hass: rooms });
    expect(options.series.map((s: any) => s.name)).toEqual(["Küche Thermometer Temperatur", "Wohnzimmer Thermometer Temperatur", "Hum"]);
    expect(build(pie("sensor.k", "sensor.w"), { hass: rooms }).options.series[0].data.map((d: any) => d.name)).toEqual(["Küche Thermometer Temperatur", "Wohnzimmer Thermometer Temperatur"]);
  });
  it("without formatEntityName (older HA) duplicates fall back to the entity ID", () => {
    const { options } = build({ series: [{ data: { ha_entity: "sensor.k" } }, { data: { ha_entity: "sensor.w" } }] }, { hass: { ...rooms, formatEntityName: undefined } });
    expect(options.series.map((s: any) => s.name)).toEqual(["sensor.k", "sensor.w"]);
  });
});

describe("time formatting", () => {
  const day = { start: Date.parse("2026-11-27T23:00:00Z"), end: Date.parse("2026-11-28T23:00:00Z") };
  const noon = Date.parse("2026-11-28T12:00:00Z");
  it("labels short spans with times in the HA language and zone, midnight with the date", () => {
    const { options } = build(ts, { range: day });
    expect(options.xAxis.axisLabel.formatter(noon)).toBe("13:00");
    expect(build(ts, { range: { start: day.start - 12 * H, end: day.end } }).options.xAxis.axisLabel.formatter(day.start)).toBe("28. Nov.");
    expect(options.xAxis.axisLabel.hideOverlap).toBe(true);
    expect(build(ts, { range: day, timeZone: "America/New_York" }).options.xAxis.axisLabel.formatter(noon)).toBe("07:00");
  });
  it("labels midnight with the date in every language, also where it is written 0:00 or with other digits", () => {
    const span = { start: day.start - 12 * H, end: day.end };
    for (const language of ["es", "cs", "hu", "fi", "ja", "he", "fa"]) {
      const f = build(ts, { range: span, hass: { ...hass, locale: { language } } }).options.xAxis.axisLabel.formatter;
      expect(f(day.start), language).not.toMatch(/:/);
    }
  });
  it("puts the ticks at full hours and midnights of the HA zone when the browser has another one", () => {
    // The tests' browser zone is Berlin: no ticks of the card's own there.
    expect(build(ts, { range: day }).options.xAxis.axisLabel.customValues).toBeUndefined();
    const ny = { start: Date.parse("2026-11-27T05:00:00Z"), end: Date.parse("2026-11-29T05:00:00Z") };
    const x = build(ts, { range: ny, timeZone: "America/New_York" }).options.xAxis;
    const hours = x.axisLabel.customValues.map((t: number) => new Date(t - 5 * H).getUTCHours());
    expect(hours.every((h: number) => h % 6 === 0)).toBe(true);
    expect(x.axisLabel.customValues).toContain(Date.parse("2026-11-28T05:00:00Z")); // midnight in New York
    expect(x.axisTick.customValues).toEqual(x.axisLabel.customValues);
    // The card's ticks are all inside: ECharts must not drop the first and last label.
    expect(x.axisLabel).toMatchObject({ showMinLabel: true, showMaxLabel: true });
    expect(x.axisLabel.formatter(Date.parse("2026-11-28T05:00:00Z"))).toBe("28. Nov.");
    // Over 2 days: one tick per day, at New York's midnight.
    const week = build(ts, { range: { start: ny.start, end: ny.start + 7 * D }, timeZone: "America/New_York" }).options.xAxis.axisLabel.customValues;
    expect(week.every((t: number) => (t - 5 * H) % D === 0)).toBe(true);
    // A wide card has room for more ticks, but over 2 days still one per day at most.
    const wide = zoneTicks({ start: ny.start, end: ny.start + 3 * D }, 3 * D, "America/New_York", 1600);
    expect(wide.every((t: number) => (t - 5 * H) % D === 0)).toBe(true);
    // Half-hour zones get full hours of their own.
    const india = build(ts, { range: day, timeZone: "Asia/Kolkata" }).options.xAxis.axisLabel.customValues;
    expect(india.every((t: number) => (t + 5.5 * H) % H === 0)).toBe(true);
  });
  it("leaves ticks at the ends of the span without text", () => {
    const f = build(ts, { range: day }).options.xAxis.axisLabel.formatter;
    expect(f(day.start + H)).toBe("");
    expect(f(day.end - H)).toBe("");
    expect(f(day.start + 3 * H)).toBe("03:00");
  });
  it("follows the 12/24 h setting of the HA profile", () => {
    const en = { ...hass, locale: { language: "en" } };
    expect(build(ts, { range: day, hass: en }).options.xAxis.axisLabel.formatter(noon)).toBe("01:00 PM");
    expect(build(ts, { range: day, hass: { ...hass, locale: { language: "en", time_format: "24" } } }).options.xAxis.axisLabel.formatter(noon)).toBe("13:00");
  });
  it("labels long spans with dates", () => {
    expect(build(ts, { range: { start: 0, end: 7 * D } }).options.xAxis.axisLabel.formatter(noon)).toBe("28. Nov.");
    expect(build(ts, { range: { start: 0, end: 365 * D } }).options.xAxis.axisLabel.formatter(noon)).toBe("Nov. 2026");
  });
  it("ticks whole days on spans labeled with dates, so no date repeats", () => {
    expect(build(ts, { range: { start: 0, end: 3 * D } }).options.xAxis.minInterval).toBe(D);
    expect(build(ts, { range: { start: 0, end: 2 * D } }).options.xAxis.minInterval).toBeUndefined();
    expect(build({ ...ts, xAxis: { axisLabel: { formatter: "{HH}" } } }, { range: { start: 0, end: 3 * D } }).options.xAxis.minInterval).toBeUndefined();
    expect(dataUpdate(build(ts, { range: { start: 0, end: 3 * D } }).options).xAxis[0].minInterval).toBe(D);
    expect(dataUpdate(build(ts, { range: day }).options).xAxis[0].minInterval).toBe(0);
  });
  it("the tooltip names the time in the HA zone", () => {
    expect(build(ts, { range: day }).options.xAxis.axisPointer.label.formatter({ value: noon })).toContain("13:00");
  });
  it("keeps the user's formatters", () => {
    const own = () => "x";
    const { options } = build({ ...ts, xAxis: { axisLabel: { formatter: own }, axisPointer: { label: { formatter: own } } } }, { range: day });
    expect(options.xAxis.axisLabel.formatter).toBe(own);
    expect(options.xAxis.axisPointer.label.formatter).toBe(own);
  });
  it("builds the ECharts locale from the HA language", () => {
    const locale = echartsLocale("de", toolboxTexts(hass));
    expect(locale.time.month[2]).toBe("März");
    expect(locale.time.dayOfWeek[0]).toBe("Sonntag");
    expect(locale.time.monthAbbr).toHaveLength(12);
    expect(locale.toolbox).toMatchObject({ restore: { title: "Zoom zurücksetzen" }, saveAsImage: { title: "Bild herunterladen" } });
    expect(echartsLocale("en").toolbox).toBeUndefined();
  });
});

describe("value formatting", () => {
  it("formats tooltip values per series with precision and unit in the HA language", () => {
    const { options } = build({ series: [{ data: { ha_entity: "sensor.t" } }, { data: { ha_entity: "sensor.h" } }] });
    expect(options.series[0].tooltip.valueFormatter(21.46)).toBe("21,5 °C");
    expect(options.series[1].tooltip.valueFormatter(55)).toBe("55 %");
    expect(options.series[0].tooltip.valueFormatter(null)).toBe("–");
    expect(options.series[0].tooltip.valueFormatter([1, 2])).toBe("1,0 °C – 2,0 °C");
  });
  it("formats pie slices with the unit of their own entity", () => {
    const f = build(pie("sensor.t", "sensor.h")).options.series[0].tooltip.valueFormatter;
    expect(f(21.46, 0)).toBe("21,5 °C");
    expect(f(55, 1)).toBe("55 %");
  });
  it("formats y-axis labels per axis via yAxisIndex", () => {
    const { options } = build({ series: [{ data: { ha_entity: "sensor.t" } }, { yAxisIndex: 1, data: { ha_entity: "sensor.h" } }], yAxis: [{}, { position: "right" }] });
    expect(options.yAxis[0].axisLabel.formatter(20)).toBe("20,0 °C");
    expect(options.yAxis[1].axisLabel.formatter(50)).toBe("50 %");
  });
  it("bars of a category axis label their value axis with the unit of their entities", () => {
    const bars = { xAxis: { type: "category", data: ["a", "b"] }, series: [{ type: "bar", data: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.t" }] }] };
    expect(build(bars).options.yAxis.axisLabel.formatter(20)).toBe("20,0 °C");
    const mixed = { ...bars, series: [{ type: "bar", data: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.h" }] }] };
    expect(build(mixed).options.yAxis.axisLabel.formatter(5)).toBe("5");
  });
  it("mixed units on one axis: numbers only", () => {
    expect(build({ series: [{ data: { ha_entity: "sensor.t" } }, { data: { ha_entity: "sensor.h" } }] }).options.yAxis.axisLabel.formatter(5)).toBe("5");
  });
  it("follows the profile's number format, also 1'234'567.89 (quote_decimal) with German as language", () => {
    const fmt = (number_format: string) => formatNumber({ locale: { language: "de", number_format } } as unknown as HomeAssistant, 1234567.891, 2);
    // The apostrophe is ' or ’ depending on the ICU version.
    expect(fmt("quote_decimal")).toMatch(/^1['’]234['’]567\.89$/);
    expect(fmt("language")).toBe("1.234.567,89");
    expect(fmt("comma_decimal")).toBe("1,234,567.89");
  });
  it("without a display precision: fewer decimals the bigger the value", () => {
    const en = { locale: { language: "en", number_format: "language" } } as unknown as HomeAssistant;
    expect([1731.35, 639.57, 20.46, 1.234, 0.19, 0.0012345, 0].map((v) => formatNumber(en, v))).toEqual(["1,731", "640", "20.5", "1.23", "0.19", "0.0012", "0"]);
    // Axis labels keep two decimals: ticks of a slowly changing large value stay apart.
    expect([1013.2, 1013.4, 1013.25].map((v) => formatNumber(en, v, undefined, true))).toEqual(["1,013.2", "1,013.4", "1,013.25"]);
  });
  it("never shows a minus zero (values that round to 0, axis ticks at -0)", () => {
    const { options } = build(ts);
    expect(options.series[0].tooltip.valueFormatter(-0.04)).toBe("0,0 °C");
    expect(options.yAxis.axisLabel.formatter(-0)).toBe("0,0 °C");
    expect(options.yAxis.axisLabel.formatter(-0.5)).toBe("-0,5 °C");
  });
  it("keeps the user's formatters and leaves category axes alone", () => {
    const f = () => "x";
    expect(build({ ...ts, yAxis: { axisLabel: { formatter: f } } }).options.yAxis.axisLabel.formatter).toBe(f);
    expect(build({ ...ts, series: [{ data: { ha_entity: "sensor.t" }, tooltip: { valueFormatter: f } }] }).options.series[0].tooltip.valueFormatter).toBe(f);
    expect(build({ ...ts, yAxis: { type: "category" } }).options.yAxis.axisLabel).toBeUndefined();
  });
});

describe("x values (data.x)", () => {
  const day = Date.UTC(2026, 10, 27, 11); // 12:00 in Berlin, the middle of a day bucket
  const echarts = (group?: Record<string, any>) => ({
    dataZoom: [{ type: "inside" }],
    series: [{ type: "scatter", name: "COP", data: { ha_entity: "sensor.h", ...(group ? { group } : {}), x: { ha_entity: "sensor.t", ...(group ? { group } : {}) } } }],
  });
  const buildXY = (e: Record<string, any>) => {
    const refs = findRefs(e, {});
    const seriesData = new Map<FoundRef, SeriesPoint[]>();
    for (const r of refs) seriesData.set(r, r.kind === "x" ? [[day, 2.46], [day + D, -1]] : [[day, 3.1], [day + D, null]]);
    return buildOptions({ echarts: e, refs, hass, el: document.documentElement, timeZone: "Europe/Berlin", seriesData, transforms: new Map(), zoom: true } as BuildContext);
  };

  it("draws [x, y, time] points on a value axis with the x entity's unit, without time axis, toolbox or axis tooltip", () => {
    const o = buildXY(echarts({ every: "1d", func: "avg" }));
    expect(o.series[0].data).toEqual([[2.46, 3.1, day]]);
    expect(o.xAxis.type).toBe("value");
    expect(o.xAxis.scale).toBe(true);
    expect(o.xAxis.axisLabel.formatter(-1.5)).toBe("-1,5 °C");
    expect(o.yAxis.axisLabel.formatter(55)).toBe("55 %");
    expect(o.tooltip.trigger).toBe("item");
    expect(o.toolbox).toBeUndefined();
  });

  it("the tooltip names the day of a daily point, then the x value and the series value", () => {
    const o = buildXY(echarts({ every: "1d", func: "avg" }));
    const html = o.series[0].tooltip.formatter({ value: [2.46, 3.1, day], marker: "<i></i>", seriesName: "COP" });
    expect(html).toContain("27.11.2026");
    expect(html).not.toContain("12:00");
    expect(html).toMatch(/Temp:<\/span>&nbsp;<b>2,5 °C<\/b>/);
    expect(html).toMatch(/<i><\/i><span>COP:<\/span>&nbsp;<b>3,1 %<\/b>/);
  });

  it("ungrouped points show their time too", () => {
    const o = buildXY(echarts());
    expect(o.series[0].tooltip.formatter({ value: [2.46, 3.1, day], seriesName: "COP" })).toContain("12:00");
  });

  it("keeps the user's axis and tooltip", () => {
    const e = echarts({ every: "1d", func: "avg" });
    const o = buildXY({ ...e, xAxis: { type: "log", axisLabel: { formatter: "{value}!" } }, series: [{ ...e.series[0], tooltip: { formatter: "mine" } }] });
    expect(o.xAxis.type).toBe("log");
    expect(o.xAxis.axisLabel.formatter).toBe("{value}!");
    expect(o.series[0].tooltip.formatter).toBe("mine");
  });
});

describe("tooltip", () => {
  it("lays time series out like Apex: time in a header, a row per series with the value in bold", () => {
    const { options } = build({ series: [{ data: { ha_entity: "sensor.t" } }, { name: "<b>H</b>", data: { ha_entity: "sensor.h" } }] }, { range: { start: 0, end: 86_400_000 } });
    const t = Date.parse("2026-11-28T12:00:00Z");
    const html = options.tooltip.formatter([
      { axisValue: t, seriesIndex: 0, seriesName: "Temp", value: [t, 21.46], marker: "<span class=m></span>" },
      { axisValue: t, seriesIndex: 1, seriesName: "<b>H</b>", value: [t, 55] },
      { axisValue: t, seriesIndex: 2, seriesName: "Missing", value: [t, null] },
    ]);
    expect(html).toContain("13:00");
    expect(html).toContain("<span class=m></span><span>Temp:</span>&nbsp;<b>21,5 °C</b>");
    // Names and values are text, even when they contain HTML.
    expect(html).toContain("<span>&#60;b&#62;H&#60;/b&#62;:</span>&nbsp;<b>55 %</b>");
    expect(html).not.toContain("Missing");
    expect(html).toContain("border-bottom:1px solid var(--divider-color)");
  });
  it("lists every series with its nearest value, also those ECharts did not report (own timestamps per entity)", () => {
    const H = 3_600_000;
    const series = [
      { name: "A", type: "line", data: [[0, 1], [2 * H, 2], [4 * H, 3]] },
      { name: "B", type: "bar", data: [[H, 10], [3 * H, 30]], tooltip: { valueFormatter: (v: number) => `${v} W` } },
      { name: "Off", type: "line", data: [[0, 5]] },
      { name: "Late", type: "line", data: [[10 * H, 1], [11 * H, 2]] },
      { name: "Box", type: "boxplot", data: [[0, 1, 2, 3, 4, 5]] },
    ];
    const live = { series: () => series, color: (i: number) => (i === 1 ? "#00ff00" : undefined), shown: (name: unknown) => name !== "Off" };
    const html = axisTooltip([{ axisValue: 2 * H, axisValueLabel: "t", seriesIndex: 0, seriesName: "A", value: [2 * H, 2], marker: "<i></i>" }], series, undefined, live);
    expect(html).toContain("<i></i><span>A:</span>&nbsp;<b>2</b>");
    // B's nearest point is at 1 h or 3 h (both 1 h away): the earlier one; its own color as the marker.
    expect(html).toContain('background-color:#00ff00;"></span><span>B:</span>&nbsp;<b>10 W</b>');
    // Hidden in the legend, no data near the time, or not [t, y] points: left out.
    expect(html).not.toContain("Off");
    expect(html).not.toContain("Late");
    expect(html).not.toContain("Box");
  });
  it("finds the nearest point within the data", () => {
    const data = [[0, "a"], [10, "b"], [20, "c"]];
    expect([-5, 0, 4, 6, 20, 30, 45].map((t) => nearestValue(data, t))).toEqual(["a", "a", "a", "b", "c", "c", undefined]);
    // Step lines: the value drawn there (end: held until the next point; start: the next one).
    expect([-5, 0, 4, 9, 10, 25].map((t) => nearestValue(data, t, "end"))).toEqual([undefined, "a", "a", "a", "b", "c"]);
    expect([0, 4, 10, 25].map((t) => nearestValue(data, t, "start"))).toEqual(["a", "b", "b", undefined]);
    // A step end line that ended: nothing after more than the gap before its last point.
    expect(nearestValue(data, 35, "end")).toBeUndefined();
    expect(nearestValue([[5, 1]], 5)).toBe(1);
    expect(nearestValue([[5, 1]], 6)).toBeUndefined();
    expect(nearestValue([], 1)).toBeUndefined();
    expect(nearestValue(undefined, 1)).toBeUndefined();
  });
  it("keeps the user's formatter and leaves item tooltips (pies) to ECharts", () => {
    const own = () => "x";
    expect(build({ ...ts, tooltip: { formatter: own } }).options.tooltip.formatter).toBe(own);
    expect(build({ ...ts, tooltip: { trigger: "item" } }).options.tooltip.formatter).toBeUndefined();
    expect(build(pie("sensor.t")).options.tooltip.formatter).toBeUndefined();
  });
  it("shows shaped values and works without a header formatter", () => {
    expect(axisTooltip([{ axisValue: 5, axisValueLabel: "five", seriesIndex: 0, seriesName: "R", value: [5, 1, 2] }], [{}])).toContain("<b>1 – 2</b>");
    expect(axisTooltip([{ axisValue: 5, seriesIndex: 0, seriesName: "R", value: 3 }], [{}])).toContain(">5</div>");
    expect(axisTooltip([], [])).toBe("");
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&#60;a href=&#34;x&#34;&#62;&#39;&#38;&#39;&#60;/a&#62;");
  });
});

describe("live references", () => {
  it("number and text positions", () => {
    const { options } = build({
      title: { text: { ha_entity: "sensor.t" }, subtext: { ha_entity: "sensor.h" } },
      series: [{ data: { ha_entity: "sensor.t" }, markLine: { data: [{ yAxis: { ha_entity: "sensor.h" } }] } }],
    });
    expect(options.title).toMatchObject({ text: "21.46 °C", subtext: "55 %" });
    expect(options.series[0].markLine.data[0].yAxis).toBe(55);
  });
  it("values inside data (category bars, radar)", () => {
    const { options } = build({ series: [{ type: "radar", data: [{ name: "Load", value: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.h" }] }] }] });
    expect(options.series[0].data).toEqual([{ name: "Load", value: [21.46, 55] }]);
  });
  it("unavailable is null, or 0 with fill zero; missing entities are null", () => {
    expect(build({ series: [{ type: "pie", data: [{ ha_entity: "sensor.off" }] }] }).options.series[0].data[0].value).toBeNull();
    expect(build({ series: [{ type: "pie", data: [{ ha_entity: "sensor.off", fill: "zero" }] }] }).options.series[0].data[0].value).toBe(0);
    expect(build(pie("sensor.nope")).options.series[0].data[0].value).toBeNull();
  });
  it("resolveSeries returns the same series as buildOptions, apart from what buildOptions adds", () => {
    const { options, ctx } = build({ series: [{ type: "bar", data: { ha_entity: "sensor.t" } }] });
    const { series } = resolveSeries(ctx);
    expect((series[0] as any).data).toEqual(options.series[0].data);
  });
  it("combines live values of several entities and names the series after all of them", () => {
    const { options } = build({
      title: { text: { ha_entity: ["sensor.t", "sensor.h"], combine: "sum" }, subtext: { ha_entity: ["sensor.t", "sensor.off"], combine: "sum" } },
      series: [
        { data: { ha_entity: ["sensor.t", "sensor.h"], combine: "max" }, markLine: { data: [{ yAxis: { ha_entity: ["sensor.t", "sensor.h"], combine: "diff" } }] } },
        { data: { ha_entity: ["sensor.t", "sensor.h"], combine: "sum" } },
      ],
    });
    expect(options.title).toMatchObject({ text: "76,5 °C", subtext: "–" });
    expect(options.series[0].markLine.data[0].yAxis).toBeCloseTo(-33.54);
    expect(options.series.map((s: any) => s.name)).toEqual(["max(Temp, Hum)", "Temp + Hum"]);
  });
  it("reduces pie slices from the data of the span", () => {
    const echarts = { series: [{ type: "pie", data: [{ ha_entity: "sensor.t", reduce: "sum" }, { ha_entity: "sensor.h" }] }] };
    const refs = findRefs(echarts, {});
    const seriesData = new Map<FoundRef, SeriesPoint[]>([[refs[0], [[0, 2], [1, 3]]]]);
    const { options } = build(echarts, { refs, seriesData, range: { start: 0, end: 2 } });
    expect(options.series[0].data.map((d: any) => d.value)).toEqual([5, 55]);
  });
  it("formats values deeper in a series with the unit they share, plain numbers when units differ", () => {
    // A markLine with an entity of its own does not give the static values its unit.
    const marked = build({ series: [{ type: "line", data: [[0, 5], [1, 6]], markLine: { data: [{ yAxis: { ha_entity: "sensor.t" } }] } }] }).options;
    expect(marked.series[0].tooltip?.valueFormatter).toBeUndefined();
    const same = build({ series: [{ type: "radar", data: [{ value: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.t" }] }] }] }).options;
    expect(same.series[0].tooltip.valueFormatter(21.4985)).toBe("21,5 °C");
    const mixed = build({ series: [{ type: "radar", data: [{ value: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.h" }] }] }] }).options;
    expect(mixed.series[0].tooltip.valueFormatter(56.36586)).toBe("56,4");
  });
  it("puts the names and values of several gauge needles side by side", () => {
    const one = build({ series: [{ type: "gauge", data: [{ ha_entity: "sensor.t" }] }] }).options.series[0].data[0];
    expect(one.title?.offsetCenter).toBeUndefined();
    const data = build({ series: [{ type: "gauge", data: [{ ha_entity: "sensor.t" }, { value: { ha_entity: "sensor.h" }, detail: { offsetCenter: [0, 0] } }] }] }).options.series[0].data;
    expect(data[0]).toMatchObject({ title: { offsetCenter: ["-70%", "75%"] }, detail: { offsetCenter: ["-70%", "100%"] } });
    expect(data[1]).toMatchObject({ title: { offsetCenter: ["70%", "75%"] }, detail: { offsetCenter: [0, 0] } });
    // Settings of the series for all needles are not overridden by the item layout.
    const own = build({ series: [{ type: "gauge", detail: { offsetCenter: [0, "40%"] }, title: { fontSize: 14 }, data: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.h" }] }] }).options.series[0].data;
    expect(own[0].detail.offsetCenter).toBeUndefined();
    expect(own[0].title.fontSize).toBeUndefined();
    expect(own[0].title.offsetCenter).toEqual(["-70%", "75%"]);
  });
  it("stacks time series by time: a state holds until the next, a missing bucket stays empty", () => {
    const raw = build({ series: [{ stack: "a", data: { ha_entity: "sensor.t" } }, { stack: "a", data: { ha_entity: "sensor.h" } }] }, {}, { 0: [[0, 1], [10, 2]], 1: [[5, 7], [10, 8]] }).options.series;
    expect(raw[0].data).toEqual([[0, 1], [5, 1], [10, 2]]);
    expect(raw[1].data).toEqual([[0, null], [5, 7], [10, 8]]);
    const grouped = build(
      { series: [{ type: "bar", stack: "a", data: { ha_entity: "sensor.t", group: { every: "1h" } } }, { type: "bar", stack: "a", data: { ha_entity: "sensor.h", group: { every: "1h" } } }] },
      {},
      { 0: [[0, 1], [H, 2]], 1: [[H, 3]] },
    ).options.series;
    expect(grouped[1].data).toEqual([[0, null], [H, 3]]);
    // Statistics are values per period: a day without one stays empty, it does not repeat the day before.
    const D = 86_400_000;
    const stats = build(
      { series: [{ type: "bar", stack: "a", data: { ha_entity: "sensor.t", source: "statistics", period: "day", stat: "change" } }, { type: "bar", stack: "a", data: { ha_entity: "sensor.h", source: "statistics", period: "day", stat: "change" } }] },
      {},
      { 0: [[0, 1], [D, 2], [2 * D, 3]], 1: [[0, 5], [2 * D, 6]] },
    ).options.series;
    expect(stats[1].data).toEqual([[0, 5], [D, null], [2 * D, 6]]);
    // Different stacks, and series without one, are left as they are.
    const apart = build({ series: [{ stack: "a", data: { ha_entity: "sensor.t" } }, { stack: "b", data: { ha_entity: "sensor.h" } }] }, {}, { 0: [[0, 1]], 1: [[5, 7]] }).options.series;
    expect(apart.map((s: any) => s.data)).toEqual([[[0, 1]], [[5, 7]]]);
  });
  it("formats combined values deeper in a series with the unit of their entities", () => {
    const options = build({ series: [{ type: "radar", data: [{ value: [{ ha_entity: ["sensor.t", "sensor.t"] }] }] }] }).options;
    expect(options.series[0].tooltip.valueFormatter(21.4985)).toBe("21,5 °C");
  });
  it("shows a formatter's own lines as one value, not as a shape", () => {
    const html = axisTooltip([{ axisValue: 5, seriesIndex: 0, seriesName: "Out", value: [5, 2] }], [{ tooltip: { valueFormatter: () => "2 W\n(peak)" } }]);
    expect(html).toContain("<b>2 W (peak)</b>");
    expect(html).not.toContain("undefined");
  });
  it("a transform of a text value gets the state text, a number when the state is one", () => {
    const states = { ...hass.states, "climate.x": state("climate.x", "heat") };
    const [r] = findRefs({ title: { text: { ha_entity: "climate.x" } } }, {});
    const seen: unknown[] = [];
    const transforms = new Map([[r, (x: unknown) => (seen.push(x), x === "heat" ? "Heizen" : x)]]) as BuildContext["transforms"];
    expect(liveText({ hass: { ...hass, states }, transforms }, r)).toBe("Heizen");
    const [t] = findRefs({ title: { text: { ha_entity: "sensor.t" } } }, {});
    liveText({ hass, transforms: new Map([[t, (x: unknown) => (seen.push(x), x)]]) as BuildContext["transforms"] }, t);
    expect(seen).toEqual(["heat", 21.46]);
  });
  it("rejects reduce and fetched sources for values outside the series (they show the current state)", () => {
    expect(() => findRefs({ yAxis: { max: { ha_entity: "sensor.t", reduce: "max" } }, series: [] }, {})).toThrow(/yAxis\.max\.reduce/);
    expect(() => findRefs({ title: { text: { ha_entity: "sensor.t", source: "state", map: "EVAL:(x) => x" } }, series: [] }, {})).toThrow(/title\.text\.source/);
    // A text in a series (a label) shows the current state too.
    expect(() => findRefs({ series: [{ label: { text: { ha_entity: "sensor.t", reduce: "avg" } } }] }, {})).toThrow(/series\[0\]\.label\.text\.reduce/);
  });
  it("labels each value of a candle and a box in the tooltip", () => {
    const candle = build({ series: [{ type: "candlestick", data: { ha_entity: "sensor.t", group: { every: "1d", func: "ohlc" } } }] }).options.series[0];
    expect(candle.tooltip.valueFormatter([2.1, -3, -5, 3])).toBe("Erster\t2,1 °C\nLetzter\t-3,0 °C\nMin\t-5,0 °C\nMax\t3,0 °C");
    const html = axisTooltip([{ axisValue: 5, seriesIndex: 0, seriesName: "Out", value: [5, 2.1, -3, -5, 3] }], [candle]);
    expect(html).toContain("<span>Out</span>");
    expect(html).toContain("Erster:&nbsp;<b>2,1 °C</b>");
    expect(html).toContain("Max:&nbsp;<b>3,0 °C</b>");
  });
  it("reduces values deeper in a series (radar points, treemap tiles) from the data of the span", () => {
    const echarts = {
      series: [
        { type: "radar", data: [{ value: [{ ha_entity: "sensor.t", reduce: "avg" }, { ha_entity: "sensor.h" }] }] },
        { type: "treemap", data: [{ name: "A", children: [{ name: "B", value: { ha_entity: "sensor.t", reduce: "max" } }] }] },
      ],
    };
    const refs = findRefs(echarts, {});
    expect(refs.map((r) => r.kind)).toEqual(["number", "number", "number"]);
    const seriesData = new Map<FoundRef, SeriesPoint[]>([[refs[0], [[0, 2], [1, 4]]], [refs[2], [[0, 2], [1, 4]]]]);
    const { options } = build(echarts, { refs, seriesData, range: { start: 0, end: 2 } });
    expect(options.series[0].data[0].value).toEqual([3, 55]);
    expect(options.series[1].data[0].children[0].value).toBe(4);
  });
});

describe("theme", () => {
  it("takes colors from HA variables, for every axis", () => {
    const theme = echartsTheme(document.documentElement, false);
    expect(theme.textStyle.color).toBe("#666666");
    expect(theme.title.textStyle).toEqual({ color: "#666666", fontSize: 16, fontWeight: 400 });
    expect(theme.tooltip).toMatchObject({ backgroundColor: "#fafafa", borderColor: "#dddddd" });
    for (const axis of ["timeAxis", "valueAxis", "categoryAxis", "logAxis"]) expect(theme[axis].splitLine.lineStyle.color).toBe("#dddddd");
    expect(theme.backgroundColor).toBe("transparent");
    expect(theme.legend).toMatchObject({ icon: "circle", itemWidth: 10, itemHeight: 10, padding: [5, 20] });
    expect(theme.radar.splitLine.lineStyle.color).toBe("#dddddd");
    expect(theme.gauge).toMatchObject({ axisLine: { lineStyle: { color: [[1, "#dddddd"]] } }, detail: { color: "#111111" } });
  });
  it("resolves var() with fallbacks in the options", () => {
    const { options } = build({ color: ["var(--my-red)", "var(--nope, #00ff00)"], series: [{ itemStyle: { color: "var(--my-red)" }, data: { ha_entity: "sensor.t" } }] });
    expect(options.color).toEqual(["#ff0000", "#00ff00"]);
    expect(options.series[0].itemStyle.color).toBe("#ff0000");
  });
  it("resolves var() whose fallback has brackets or another var()", () => {
    const { options } = build({
      color: ["var(--my-red, rgb(1, 2, 3))", "var(--my-red, var(--nope))", "var(--nope, rgb(1, 2, 3))", "var(--nope, var(--my-red))", "var(--nope, var(--no, #abc))"],
      series: [{ lineStyle: { shadowColor: "0 0 var(--nope) var(--my-red)" }, data: { ha_entity: "sensor.t" } }],
    });
    expect(options.color).toEqual(["#ff0000", "#ff0000", "rgb(1, 2, 3)", "#ff0000", "#abc"]);
    expect(options.series[0].lineStyle.shadowColor).toBe("0 0  #ff0000");
  });
  it("hands the points of time series over as they are, without copying them", () => {
    const points: SeriesPoint[] = [[0, 1], [1, 2]];
    const { options } = build({ series: [{ itemStyle: { color: "var(--my-red)" }, data: { ha_entity: "sensor.t" } }, { type: "pie", data: [{ value: { ha_entity: "sensor.h" }, itemStyle: { color: "var(--my-red)" } }] }] }, {}, { 0: points });
    expect(options.series[0].data).toBe(points);
    expect(options.series[0].itemStyle.color).toBe("#ff0000");
    // Items (pie slices) are the user's: their colors are resolved.
    expect(options.series[1].data[0].itemStyle.color).toBe("#ff0000");
  });
});

describe("shapes", () => {
  const g = (func: string) => ({ ha_entity: "sensor.t", group: { every: "1h", func } });
  it("candlestick points are [t, open, close, low, high]", () => {
    const { options } = build({ series: [{ type: "candlestick", data: g("ohlc") }] }, {}, { 0: [{ x: 1, y: [1, 4, 0, 2] }, { x: 2, y: null }] });
    expect(options.series[0].data).toEqual([[1, 1, 2, 0, 4]]);
  });
  it("boxplot points are [t, min, q1, median, q3, max]", () => {
    const { options } = build({ series: [{ type: "boxplot", data: g("box") }] }, {}, { 0: [{ x: 1, y: [0, 1, 2, 3, 4] }] });
    expect(options.series[0].data).toEqual([[1, 0, 1, 2, 3, 4]]);
  });
  it("a range on a custom series is a band the card draws, unless the series has its own renderItem", () => {
    const { options } = build({ series: [{ type: "custom", data: g("range") }] }, {}, { 0: [{ x: 1, y: [0, 2] }] });
    expect(options.series[0]).toMatchObject({ data: [[1, 0, 2]], renderItem: bandRenderItem, encode: { x: 0, y: [1, 2] } });
    const own = () => null;
    expect(build({ series: [{ type: "custom", renderItem: own, data: g("range") }] }).options.series[0].renderItem).toBe(own);
  });
  it("the band joins each point to the next, with gaps where values are missing", () => {
    const points = [[0, 1, 3], [10, 2, 4], [20, NaN, NaN]];
    const api = { value: (d: number, i: number) => points[i][d], coord: ([x, y]: number[]) => [x * 10, y * 10], visual: () => "#123456" };
    const quad = bandRenderItem({ dataIndexInside: 0, dataInsideLength: 3 }, api) as any;
    expect(quad.shape.points).toEqual([[0, 10], [100, 20], [100, 40], [0, 30]]);
    expect(quad.style).toMatchObject({ fill: "#123456", opacity: 0.35 });
    expect(bandRenderItem({ dataIndexInside: 1, dataInsideLength: 3 }, api)).toBeNull();
    expect(bandRenderItem({ dataIndexInside: 2, dataInsideLength: 3 }, api)).toBeNull();
  });
});

describe("heatmap pivot", () => {
  const echarts = { series: [{ type: "heatmap", data: { ha_entity: "sensor.t", group: { every: "1h", func: "avg" }, pivot: "day" } }] };
  const day = Date.UTC(2026, 10, 27);
  const data = { 0: [[day + H / 2, 21.46], [day + 24 * H + H / 2, 20], [day + 24 * H + 1.5 * H, 22]] as SeriesPoint[] };
  it("turns the points into cells, with rows and columns as category axes", () => {
    const { options } = build(echarts, { timeZone: "UTC" }, data);
    expect(options.series[0].data).toEqual([[0, 0, 21.46], [0, 1, 20], [1, 1, 22]]);
    expect(options.xAxis).toMatchObject({ type: "category", data: ["00", "01"], splitLine: { show: false } });
    expect(options.yAxis).toMatchObject({ type: "category", data: ["Fr., 27. Nov.", "Sa., 28. Nov."] });
    expect(options.legend).toBeUndefined();
  });
  it("shades from the card background to the series color, with values in the cells while they fit", () => {
    const { options } = build(echarts, { timeZone: "UTC" }, data);
    expect(options.visualMap).toMatchObject({ show: false, min: 20, max: 22, inRange: { color: ["#fafafa", "#03a9f4"] } });
    expect(options.series[0].label.show).toBe(true);
    expect(options.series[0].label.formatter({ value: [0, 0, 21.46] })).toBe("21,5");
    expect(options.series[0].tooltip.valueFormatter([0, 0, 21.46])).toBe("21,5 °C");
    expect(options.series[0].itemStyle).toMatchObject({ borderColor: "#fafafa", borderWidth: 2 });
    const colored = build({ series: [{ ...echarts.series[0], itemStyle: { color: "#ef6c00" } }] }, { timeZone: "UTC" }, data).options;
    expect(colored.visualMap.inRange.color[1]).toBe("#ef6c00");
  });
});

describe("day, week and month buckets", () => {
  const g = (every: string, func = "avg") => ({ data: { ha_entity: "sensor.t", group: { every, func } } });
  const day = Date.UTC(2026, 10, 22);
  it("labels each bucket under its middle, with ticks on the borders", () => {
    const { options } = build({ series: [g("1d", "max")] }, { timeZone: "UTC", range: { start: day, end: day + 7 * D } });
    expect(options.xAxis.axisLabel.customValues).toEqual(Array.from({ length: 7 }, (_, i) => day + i * D + D / 2));
    expect(options.xAxis.axisTick.customValues).toHaveLength(8);
    expect(options.xAxis.axisLabel.formatter(day + D / 2)).toBe("22. Nov.");
    expect(options.xAxis.axisPointer.label.formatter({ value: day + D / 2 })).toBe("So., 22. Nov. 2026");
    expect(options.xAxis.splitLine.show).toBe(false);
  });
  it("months are labeled with month and year", () => {
    const start = Date.UTC(2025, 10, 1);
    const { options } = build({ series: [g("1mo", "last")] }, { timeZone: "UTC", range: { start, end: Date.UTC(2026, 11, 1) } });
    expect(options.xAxis.axisLabel.customValues).toHaveLength(13);
    expect(options.xAxis.axisLabel.formatter(Date.UTC(2025, 10, 16))).toBe("Nov. 2025");
  });
  it("rolling spans, mixed buckets and own labels keep the time axis labels", () => {
    expect(build({ series: [g("1d")] }, { timeZone: "Europe/Berlin", range: { start: day + H, end: day + 7 * D } }).options.xAxis.axisLabel.customValues).toBeUndefined();
    expect(build({ series: [g("1d")], xAxis: { axisLabel: { customValues: [1] } } }, { timeZone: "UTC", range: { start: day, end: day + D } }).options.xAxis.axisLabel.customValues).toEqual([1]);
    expect(bucketLabels({ refs: findRefs({ series: [g("1d")] }, {}), timeZone: "UTC" })).toBeUndefined();
  });
  it("needs every series in the same bucket of a day or more", () => {
    expect(dayBucket(findRefs({ series: [g("1d"), g("1h")] }, {}))).toBe(0);
    expect(dayBucket(findRefs({ series: [g("1h")] }, {}))).toBe(0);
    expect(dayBucket(findRefs({ series: [{ data: { ha_entity: "sensor.t" } }] }, {}))).toBe(0);
    expect(dayBucket(findRefs({ series: [g("1mo", "last")] }, {}))).toBeCloseTo(30.44 * D);
  });
});

describe("zoom", () => {
  const zoomable = { dataZoom: [{ type: "inside" }, { type: "slider", start: 50 }, { type: "inside", yAxisIndex: 0 }], series: [{ data: { ha_entity: "sensor.t" } }] };
  it("keeps the window of x-axis zooms at the shown range and the axis at the extent", () => {
    const { options } = build(zoomable, { zoom: true, range: { start: 1000, end: 2000 }, extent: { start: 500, end: 2000 } });
    expect(options.dataZoom[0]).toMatchObject({ startValue: 1000, endValue: 2000 });
    expect(options.dataZoom[1]).toEqual({ type: "slider", startValue: 1000, endValue: 2000, filterMode: "none" });
    expect(options.dataZoom[2]).toEqual({ type: "inside", yAxisIndex: 0 });
    // Lines of sparse sensors run to the window edges; a user's filterMode stays.
    expect(options.dataZoom[0].filterMode).toBe("none");
    const own = build({ ...zoomable, dataZoom: [{ type: "inside", filterMode: "filter" }] }, { zoom: true, range: { start: 1000, end: 2000 } }).options;
    expect(own.dataZoom[0].filterMode).toBe("filter");
    expect(options.xAxis).toMatchObject({ min: 500, max: 2000 });
  });
  it("adds a toolbox with zoom, zoom in and out, reset and download unless set", () => {
    const zoomBy = vi.fn();
    const { options } = build(zoomable, { zoom: true, range: { start: 1000, end: 2000 }, zoomBy });
    expect(Object.keys(options.toolbox.feature)).toEqual(["dataZoom", "myZoomIn", "myZoomOut", "restore", "saveAsImage"]);
    expect(options.toolbox.feature.myZoomIn).toMatchObject({ show: true, title: "Vergrößern" });
    options.toolbox.feature.myZoomIn.onclick();
    options.toolbox.feature.myZoomOut.onclick();
    expect(zoomBy.mock.calls).toEqual([[0.5], [2]]);
    expect(build({ ...zoomable, toolbox: { show: false } }, { zoom: true, range: { start: 1, end: 2 } }).options.toolbox).toEqual({ show: false });
    expect(build(ts).options.toolbox).toBeUndefined();
  });
  it("a data update sends the data, the x range and the windows the card keeps", () => {
    const { options } = build({ ...zoomable, xAxis: [{}, {}] }, { zoom: true, range: { start: 1000, end: 2000 }, extent: { start: 500, end: 2000 } });
    expect(dataUpdate(options)).toEqual({
      series: [{ data: options.series[0].data }],
      // Labels and ticks of the card's own are cleared (null) when there are none, e.g. after zooming out of buckets.
      xAxis: [{ min: 500, max: 2000, axisLabel: { formatter: options.xAxis[0].axisLabel.formatter, customValues: null, showMinLabel: false, showMaxLabel: false }, axisTick: { customValues: null }, minInterval: 0 }],
      dataZoom: [{ startValue: 1000, endValue: 2000 }, { startValue: 1000, endValue: 2000 }, {}],
    });
  });
  it("a data update moves bucket labels with the span", () => {
    const day = Date.UTC(2026, 10, 22);
    const { options } = build({ series: [{ data: { ha_entity: "sensor.t", group: { every: "1d", func: "max" } } }, 5] }, { timeZone: "UTC", range: { start: day, end: day + 2 * D } });
    const update = dataUpdate(options);
    expect(update.series).toEqual([{ data: options.series[0].data }, {}]);
    expect(update.xAxis[0]).toEqual({ min: day, max: day + 2 * D, minInterval: 0, axisLabel: { formatter: options.xAxis.axisLabel.formatter, customValues: [day + D / 2, day + 1.5 * D], showMinLabel: true, showMaxLabel: true }, axisTick: { customValues: [day, day + D, day + 2 * D] } });
    expect(dataUpdate({ series: { data: [1] } })).toEqual({ series: [{ data: [1] }] });
  });
});

describe("clicks", () => {
  it("find the entity of the clicked item, series, or the first one", () => {
    const refs = findRefs({ series: [{ data: { ha_entity: "sensor.a" } }, { type: "pie", data: [{ ha_entity: "sensor.b" }, { ha_entity: "sensor.c" }] }] }, {});
    expect(refAt(refs, 0)?.ref.ha_entity).toBe("sensor.a");
    expect(refAt(refs, 1, 1)?.ref.ha_entity).toBe("sensor.c");
    expect(refAt(refs, -1)?.ref.ha_entity).toBe("sensor.a");
    expect(refAt(findRefs({ title: { text: { ha_entity: "sensor.x" } } }, {}), -1)?.ref.ha_entity).toBe("sensor.x");
  });
});

describe("charts of several grids", () => {
  const two = (lower: Record<string, any> = {}, extra: Record<string, any> = {}) => ({
    grid: [{ top: 40, height: 100 }, { top: 160, height: 40 }],
    xAxis: [{ gridIndex: 0 }, { gridIndex: 1, ...lower }],
    yAxis: [{ gridIndex: 0 }, { gridIndex: 1 }],
    series: [{ data: { ha_entity: "sensor.t" } }, { xAxisIndex: 1, yAxisIndex: 1, data: { ha_entity: "sensor.h" } }],
    ...extra,
  });
  it("every x axis with time series gets the span, labels and tooltip time", () => {
    const { options } = build(two(), { range: { start: 1000, end: 2000 } });
    for (const x of options.xAxis) {
      expect(x).toMatchObject({ type: "time", min: 1000, max: 2000, containShape: false, axisLabel: { hideOverlap: true } });
      expect(typeof x.axisLabel.formatter).toBe("function");
      expect(typeof x.axisPointer.label.formatter).toBe("function");
    }
    // Units on the value axis of each grid.
    expect(options.yAxis[1].axisLabel.formatter(55)).toBe("55 %");
  });
  it("user values of a further axis win; an axis without time series stays as it is", () => {
    const { options } = build(two({ min: "dataMin", axisLabel: { formatter: "{HH}:{mm}" } }), { range: { start: 1000, end: 2000 } });
    expect(options.xAxis[1]).toMatchObject({ type: "time", min: "dataMin", axisLabel: { formatter: "{HH}:{mm}" } });
    expect(options.xAxis[1].max).toBeUndefined();
    const cat = build(two({ type: "category" }), { range: { start: 1000, end: 2000 } }).options;
    expect(cat.xAxis[1].min).toBeUndefined();
    const unused = build({ xAxis: [{}, { gridIndex: 1 }], series: [{ data: { ha_entity: "sensor.t" } }] }, { range: { start: 1000, end: 2000 } }).options;
    expect(unused.xAxis[1]).toEqual({ gridIndex: 1 });
  });
  it("labels the buckets of each axis on its own", () => {
    const day = Date.UTC(2026, 10, 22);
    const chart = two();
    chart.series[0].data = { ha_entity: "sensor.t", group: { every: "1d", func: "max" } } as any;
    const { options } = build(chart, { timeZone: "UTC", range: { start: day, end: day + 2 * D } });
    expect(options.xAxis[0].axisLabel.customValues).toEqual([day + D / 2, day + 1.5 * D]);
    // Raw points below: times, not the days of the grid above.
    expect(options.xAxis[1].axisLabel.customValues).not.toEqual([day + D / 2, day + 1.5 * D]);
    expect(options.xAxis[1].splitLine?.show).not.toBe(false);
  });
  it("links the axis pointers and zooms all grids together; the user's settings win", () => {
    const { options } = build(two({}, { dataZoom: [{ type: "inside" }, { type: "inside", xAxisIndex: 0 }] }), { zoom: true, range: { start: 1000, end: 2000 } });
    expect(options.axisPointer).toEqual({ link: [{ xAxisIndex: [0, 1] }] });
    expect(options.dataZoom[0]).toMatchObject({ xAxisIndex: [0, 1], startValue: 1000, endValue: 2000 });
    expect(options.dataZoom[1].xAxisIndex).toBe(0);
    expect(build(two({}, { axisPointer: { link: [] } })).options.axisPointer).toEqual({ link: [] });
    expect(build(ts).options.axisPointer).toBeUndefined();
  });
  it("the pointer of a further grid follows the mouse instead of snapping to its points; the user's setting wins", () => {
    const { options } = build(two(), { range: { start: 1000, end: 2000 } });
    expect(options.xAxis[0].axisPointer.snap).toBeUndefined();
    expect(options.xAxis[1].axisPointer.snap).toBe(false);
    expect(build(two({ axisPointer: { snap: true } })).options.xAxis[1].axisPointer.snap).toBe(true);
    expect(build(ts).options.xAxis.axisPointer?.snap).toBeUndefined();
  });
  it("the tooltip header takes the time of the first time axis, not a point of another grid", () => {
    const params = [
      { axisDim: "x", axisIndex: 1, axisValue: 3 * H, axisValueLabel: "03:00", seriesIndex: 1, seriesName: "Window", value: [3 * H, 1] },
      { axisDim: "x", axisIndex: 0, axisValue: 2 * H, axisValueLabel: "02:00", seriesIndex: 0, seriesName: "Temp", value: [2 * H, 20] },
    ];
    const html = axisTooltip(params, [{}, {}], undefined, undefined, [0, 1]);
    expect(html).toContain(">02:00</div>");
    expect(html).not.toContain("03:00");
    // Only entries of another grid: their time is all there is.
    expect(axisTooltip([params[0]], [{}, {}], undefined, undefined, [0, 1])).toContain(">03:00</div>");
  });
  it("the tooltip follows time on x when a grid has a category y axis (rows of states)", () => {
    const chart = two();
    chart.yAxis[1] = { gridIndex: 1, type: "category", data: ["Window"] } as any;
    expect(build(chart).options.tooltip.axisPointer).toEqual({ axis: "x" });
    expect(build({ ...chart, tooltip: { axisPointer: { axis: "y" } } }).options.tooltip.axisPointer).toEqual({ axis: "y" });
    expect(build(two()).options.tooltip.axisPointer).toBeUndefined();
  });
  it("a data update moves every time axis", () => {
    const { options } = build(two(), { range: { start: 1000, end: 2000 } });
    const update = dataUpdate(options);
    expect(update.xAxis).toHaveLength(2);
    expect(update.xAxis[1]).toMatchObject({ min: 1000, max: 2000, axisLabel: { formatter: options.xAxis[1].axisLabel.formatter } });
    const cat = dataUpdate(build(two({ type: "category" }), { range: { start: 1000, end: 2000 } }).options);
    expect(cat.xAxis).toHaveLength(1);
  });
  it("the tooltip lists the nearest values of series on every time axis", () => {
    const series = [
      { name: "A", type: "line", data: [[0, 1], [2 * H, 2]] },
      { name: "B", type: "line", xAxisIndex: 1, data: [[0, 5], [2 * H, 6]] },
      { name: "C", type: "line", xAxisIndex: 2, data: [[0, 7], [2 * H, 8]] },
    ];
    const live = { series: () => series, color: () => undefined, shown: () => true };
    const html = axisTooltip([{ axisValue: 2 * H, seriesIndex: 0, seriesName: "A", value: [2 * H, 2] }], series, undefined, live, [0, 1]);
    expect(html).toContain("<span>B:</span>&nbsp;<b>6</b>");
    expect(html).not.toContain("C:");
  });
});

describe("labels in the HA number format", () => {
  it("value labels get the number with the entity's precision, without unit; the user's formatter wins", () => {
    const { options } = build({ series: [{ type: "bar", label: { show: true }, data: { ha_entity: "sensor.t" } }, { type: "line", data: { ha_entity: "sensor.h" } }] });
    const f = options.series[0].label.formatter;
    expect(f({ value: [0, 21.4666667] })).toBe("21,5");
    expect(f({ value: [0, null] })).toBe("");
    expect(f({ value: 1234.5 })).toBe("1.234,5");
    // No label set up: nothing filled.
    expect(options.series[1].label).toBeUndefined();
    const own = build({ series: [{ type: "bar", label: { show: true, formatter: "{c} kWh" }, data: { ha_entity: "sensor.t" } }] }).options;
    expect(own.series[0].label.formatter).toBe("{c} kWh");
  });
  it("bars of item values take the precision of their own entity; pies keep ECharts' labels", () => {
    const { options } = build({ xAxis: { type: "category" }, series: [{ type: "bar", label: { show: true }, data: [{ ha_entity: "sensor.t" }, { ha_entity: "sensor.h" }] }] });
    expect(options.series[0].label.formatter({ value: 21.46, dataIndex: 0 })).toBe("21,5");
    expect(options.series[0].label.formatter({ value: 55.25, dataIndex: 1 })).toBe("55,3");
    expect(build({ series: [{ type: "pie", label: { show: true }, data: [{ ha_entity: "sensor.t" }] }] }).options.series[0].label.formatter).toBeUndefined();
  });
  it("markLine and markPoint labels: numbers in the HA format, a vertical line on the time axis its time", () => {
    const { options } = build(
      { series: [{ data: { ha_entity: "sensor.t" }, markLine: { data: [{ type: "average" }, { xAxis: 0 }] }, markPoint: { data: [{ type: "max" }] } }] },
      { timeZone: "UTC", range: { start: 0, end: D } },
    );
    const ml = options.series[0].markLine.label.formatter;
    expect(ml({ value: 20.3333, data: { type: "average" } })).toBe("20,3");
    expect(ml({ value: 13 * H, data: { xAxis: 13 * H } })).toBe("13:00");
    expect(options.series[0].markPoint.label.formatter({ value: 22.05 })).toBe("22,1");
    const own = build({ series: [{ data: { ha_entity: "sensor.t" }, markLine: { label: { formatter: "Setpoint" }, data: [{ yAxis: 21 }] } }] }).options;
    expect(own.series[0].markLine.label.formatter).toBe("Setpoint");
  });
  it("a gauge shows its value with the unit", () => {
    const { options } = build({ series: [{ type: "gauge", data: [{ value: { ha_entity: "sensor.h" } }] }] });
    expect(options.series[0].detail.formatter(55.25)).toBe("55,3{unit|%}");
    expect(options.series[0].detail.rich.unit).toMatchObject({ fontSize: 16 });
    const mixed = build({ series: [{ type: "gauge", data: [{ value: { ha_entity: "sensor.h" } }, { value: { ha_entity: "sensor.t" } }] }] }).options;
    expect(mixed.series[0].detail.formatter(55.25)).toBe("55,3");
    expect(build({ series: [{ type: "gauge", detail: { formatter: "{value}" }, data: [{ value: { ha_entity: "sensor.h" } }] }] }).options.series[0].detail.formatter).toBe("{value}");
  });
});
