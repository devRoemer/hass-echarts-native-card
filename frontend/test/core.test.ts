import { describe, expect, it, vi } from "vitest";
import { completeRef, ConfigError, validateConfig } from "../src/config";
import { compileEChartsEvals, compileEval, compileServiceData } from "../src/eval";
import { deepMerge, fillPath } from "../src/merge";
import { combineSamples, combineValues } from "../src/pipeline/combine";
import { group, groupShaped, makeBucketer, maxOf, minOf, type Bucketer } from "../src/pipeline/group";
import { pivotRows } from "../src/pipeline/pivot";
import { toSamples } from "../src/data";
import { reducePoints } from "../src/options";
import { lttb } from "../src/pipeline/lttb";
import { pairPoints } from "../src/pipeline/pair";
import { parseState, processSeries as processAny, toNumber, type ProcessOptions } from "../src/pipeline/process";
import { checkShapes, findRefs, replaceRefs } from "../src/refs";
import { addDuration, effectiveTimeZone, nextSpanChange, parseCalendarDuration, parseDuration, resolveSpan, startOf } from "../src/time";
import { formatAxisTime } from "../src/format";
import type { Point, Sample } from "../src/types";

/** processSeries for [t, y] results (no shape funcs). */
const processSeries = (samples: Sample[], o: ProcessOptions) => processAny(samples, o) as Point[];

const H = 3_600_000;

describe("parseDuration", () => {
  it("parses units and combinations", () => {
    expect(parseDuration("24h")).toBe(24 * H);
    expect(parseDuration("1h30m")).toBe(1.5 * H);
    expect(parseDuration("-1d")).toBe(-24 * H);
    expect(parseDuration("500ms")).toBe(500);
  });
  it("rejects garbage", () => {
    expect(() => parseDuration("1 day")).toThrow();
    expect(() => parseDuration("h")).toThrow();
  });
});

describe("spans and time zones", () => {
  it("aligns to the start of the day in the zone", () => {
    const now = Date.parse("2026-11-28T10:30:00Z");
    expect(new Date(startOf(now, "day", "Europe/Berlin")).toISOString()).toBe("2026-11-27T23:00:00.000Z");
    expect(new Date(startOf(now, "day", "America/New_York")).toISOString()).toBe("2026-11-28T05:00:00.000Z");
  });
  it("handles DST changes", () => {
    // 2026-03-29: Europe/Berlin switches from UTC+1 to UTC+2.
    const now = Date.parse("2026-03-29T12:00:00Z");
    const { start, end } = resolveSpan({ start: "day" }, now, "Europe/Berlin");
    expect(new Date(start).toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(end - start).toBe(23 * H);
  });
  it("resolves yesterday via offset", () => {
    const now = Date.parse("2026-11-28T10:30:00Z");
    const { start, end } = resolveSpan({ start: "day", offset: "-1d" }, now, "UTC");
    expect(new Date(start).toISOString()).toBe("2026-11-27T00:00:00.000Z");
    expect(new Date(end).toISOString()).toBe("2026-11-28T00:00:00.000Z");
  });
  it("offsets and durations in days count calendar days across a DST change", () => {
    // The day after the switch to summer time: yesterday had 23 hours.
    const now = Date.parse("2026-03-30T10:00:00Z");
    const yesterday = resolveSpan({ start: "day", offset: "-1d" }, now, "Europe/Berlin");
    expect(new Date(yesterday.start).toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(new Date(yesterday.end).toISOString()).toBe("2026-03-29T22:00:00.000Z");
    const week = resolveSpan({ start: "day", offset: "-6d", duration: "7d" }, now, "Europe/Berlin");
    expect(new Date(week.start).toISOString()).toBe("2026-03-23T23:00:00.000Z");
    expect(new Date(week.end).toISOString()).toBe("2026-03-30T22:00:00.000Z");
  });
  it("weeks start on Monday", () => {
    const sat = Date.parse("2026-11-28T10:00:00Z");
    expect(new Date(startOf(sat, "week", "UTC")).toISOString()).toBe("2026-11-23T00:00:00.000Z");
  });
  it("follows the HA profile setting", () => {
    expect(effectiveTimeZone("auto", "server", "Europe/Berlin")).toBe("Europe/Berlin");
    expect(effectiveTimeZone("Asia/Tokyo", "server", "Europe/Berlin")).toBe("Asia/Tokyo");
  });
});

describe("validateConfig", () => {
  const base = { type: "custom:hass-echarts-native-card", echarts: { series: [] } };
  it("applies defaults", () => {
    const c = validateConfig(base);
    expect(c.span).toBe("24h");
    expect(c.refresh).toBe("live");
    expect(c.time_zone).toBe("auto");
  });
  it("points ECharts options at the echarts block", () => {
    expect(() => validateConfig({ ...base, xAxis: {} })).toThrow(/belong under "echarts:"/);
  });
  it("ignores HA keys", () => {
    expect(() => validateConfig({ ...base, grid_options: { rows: 4 }, visibility: [] })).not.toThrow();
  });
  it("never validates echarts", () => {
    expect(() => validateConfig({ ...base, echarts: { whatever: { stepSize: 5 } } })).not.toThrow();
  });
  it("requires echarts", () => {
    expect(() => validateConfig({ type: "x" })).toThrow(ConfigError);
    expect(() => validateConfig({ type: "x", echarts: [] })).toThrow(/object of ECharts options/);
  });
  it("validates the height and the ECharts URL", () => {
    expect(validateConfig({ ...base, height: 150 }).height).toBe(150);
    expect(() => validateConfig({ ...base, height: "150px" })).toThrow(/height/);
    expect(() => validateConfig({ ...base, height: 10 })).toThrow(/at least 50/);
    expect(() => validateConfig({ ...base, echarts_url: 5 })).toThrow(/echarts_url/);
  });
  it("validates spans", () => {
    expect(validateConfig({ ...base, span: { start: "day", offset: "-1d" } }).span).toEqual({ start: "day", offset: "-1d" });
    expect(() => validateConfig({ ...base, span: { start: "fortnight" } })).toThrow(/span.start/);
  });
});

describe("findRefs", () => {
  it("classifies references by position", () => {
    const refs = findRefs(
      {
        series: [
          { name: "a", data: { ha_entity: "sensor.a" }, markLine: { data: [{ yAxis: { ha_entity: "input_number.c" } }] } },
          { type: "pie", data: [{ ha_entity: "sensor.b" }, { value: { ha_entity: "sensor.e" }, itemStyle: { color: "red" } }] },
        ],
        title: { text: { ha_entity: "sensor.d" }, subtext: { ha_entity: "sensor.f" } },
      },
      {},
    );
    expect(refs.map((r) => [r.kind, r.ref.ha_entity, r.seriesIndex, r.itemIndex])).toEqual([
      ["series", "sensor.a", 0, undefined],
      ["number", "input_number.c", undefined, undefined],
      ["scalar", "sensor.b", 1, 0],
      ["scalar", "sensor.e", 1, 1],
      ["text", "sensor.d", undefined, undefined],
      ["text", "sensor.f", undefined, undefined],
    ]);
  });
  it("applies defaults only where they make sense", () => {
    const refs = findRefs(
      { series: [{ data: { ha_entity: "sensor.a" } }], yAxis: { min: { ha_entity: "sensor.b" } } },
      { group: { every: "10m", func: "avg" }, fill: "zero" },
    );
    expect(refs[0].ref.group).toEqual({ every: "10m", func: "avg" });
    expect(refs[1].ref.group).toBeUndefined();
    expect(refs[1].ref.fill).toBe("zero");
  });
  it("reports the path of bad keys", () => {
    expect(() => findRefs({ series: [{ data: { ha_entity: "sensor.a", sourcee: "x" } }] }, {})).toThrow(
      /echarts\.series\[0\]\.data\.sourcee/,
    );
  });
  it("rejects time series references outside series", () => {
    expect(() => findRefs({ foo: { data: { ha_entity: "sensor.a" } } }, {})).toThrow(/only allowed in echarts.series/);
  });
  it("replaces references in a copy", () => {
    const options = { series: [{ type: "pie", data: [{ ha_entity: "sensor.b" }] }] };
    const refs = findRefs(options, {});
    const out = replaceRefs(options, refs, () => 42);
    expect(out.series[0].data).toEqual([42]);
    expect(options.series[0].data[0]).toEqual({ ha_entity: "sensor.b" });
  });
});

describe("x values (data.x)", () => {
  const xy = (series: Record<string, any> = {}, x: Record<string, any> = {}) => ({
    series: [{ type: "scatter", ...series, data: { ha_entity: "sensor.cop", ...(series.data ?? {}), x: { ha_entity: "sensor.outdoor", ...x } } }],
  });

  it("finds the x reference next to its series, linked to it and completed with the defaults", () => {
    const refs = findRefs(xy(), { source: "statistics", group: { every: "1d", func: "avg" } });
    expect(refs.map((r) => [r.kind, r.path.join(".")])).toEqual([
      ["series", "series.0.data"],
      ["x", "series.0.data.x"],
    ]);
    expect(refs[0].xRef).toBe(refs[1]);
    expect(refs[1].seriesIndex).toBe(0);
    expect(refs[1].ref).toMatchObject({ ha_entity: "sensor.outdoor", source: "statistics", group: { every: "1d", func: "avg" } });
    // The series' own keys do not leak into its x reference.
    expect(refs[0].ref).not.toHaveProperty("x");
  });

  it("leaves the x reference out of the replaced copy", () => {
    const echarts = xy();
    const refs = findRefs(echarts, {});
    const out = replaceRefs(echarts, refs, (r) => (r.kind === "series" ? [[1, 2, 3]] : "x!"));
    expect(out.series[0].data).toEqual([[1, 2, 3]]);
  });

  it("rejects x where it cannot pair, with the path", () => {
    expect(() => findRefs({ title: { text: { ha_entity: "sensor.t", x: { ha_entity: "sensor.o" } } } }, {})).toThrow(/echarts\.title\.text\.x: only applies to echarts\.series\[\]\.data/);
    expect(() => findRefs({ series: [{ type: "pie", data: [{ ha_entity: "sensor.t", x: { ha_entity: "sensor.o" } }] }] }, {})).toThrow(/series\[0\]\.data\[0\]\.x: only applies/);
    expect(() => findRefs({ series: [{ data: { ha_entity: "sensor.t", x: "sensor.o" } }] }, {})).toThrow(/data\.x: must be a reference/);
    expect(() => findRefs(xy({}, { x: { ha_entity: "sensor.z" } }), {})).toThrow(/data\.x\.x: an x reference has no x/);
    expect(() => validateConfig({ type: "t", defaults: { x: { ha_entity: "sensor.o" } }, echarts: {} })).toThrow(/defaults\.x: only applies to a series' data/);
    // The x reference is checked like any other.
    expect(() => findRefs(xy({}, { group: { every: "1d", func: "nope" } }), {})).toThrow(/data\.x\.group\.func/);
  });

  it("needs a series type that draws points, and no time series or shapes in the same chart", () => {
    const check = (echarts: Record<string, any>) => checkShapes(echarts, findRefs(echarts, {}));
    expect(() => check(xy())).not.toThrow();
    expect(() => check(xy({ type: "line" }))).not.toThrow();
    expect(() => check(xy({ type: "bar" }))).toThrow(/data\.x: needs series type scatter, effectScatter, line/);
    expect(() => check(xy({ type: "scatter", data: { group: { every: "1d", func: "range" } } }))).toThrow(/range makes a shape/);
    expect(() => check(xy({}, { group: { every: "1d", func: "box" } }))).toThrow(/box makes a shape/);
    const mixed = { series: [...xy().series, { data: { ha_entity: "sensor.t" } }] };
    expect(() => check(mixed)).toThrow(/cannot also show time series/);
    const two = { series: [...xy().series, ...xy().series] };
    expect(() => check(two)).not.toThrow();
  });

  it("pairs each point with the x value in effect at its time", () => {
    // Same buckets: each pairs with its own.
    expect(pairPoints([[10, 3.1], [20, 2.8]], [[10, 5], [20, -2]])).toEqual([[5, 3.1, 10], [-2, 2.8, 20]]);
    // Own timestamps: the last x at or before the point; none yet, or a gap on either side: left out.
    expect(pairPoints([[5, 1], [15, 2], [25, null], [35, 4]], [[10, 7], [30, null]])).toEqual([[7, 2, 15]]);
    // Shaped points have no single value.
    expect(pairPoints([{ x: 10, y: [1, 2] }], [[10, 5]])).toEqual([]);
    expect(pairPoints([], [[10, 5]])).toEqual([]);
  });
});

describe("EVAL", () => {
  it("compiles functions with the scope", () => {
    const scope = { hass: { x: 2 }, entities: {}, chart: undefined };
    const out = compileEChartsEvals({ a: { f: "EVAL:(v) => v * hass.x" }, series: [{ data: { ha_entity: "s.a", transform: "EVAL:(x)=>x" } }] }, scope);
    expect(out.a.f(21)).toBe(42);
    expect(out.series[0].data.transform).toBe("EVAL:(x)=>x");
  });
  it("reports syntax errors with the path", () => {
    expect(() => compileEChartsEvals({ a: [{ f: "EVAL:(v => " }] }, { hass: 0, entities: {}, chart: 0 })).toThrow(/echarts\.a\[0\]\.f/);
  });
});

describe("merge", () => {
  it("lets the user win", () => {
    expect(deepMerge({ a: { b: 1, c: 2 } }, { a: { b: 3 } })).toEqual({ a: { b: 3, c: 2 } });
  });
  it("fills only empty paths", () => {
    const o: any = { chart: { type: "bar" } };
    fillPath(o, "chart.type", "line");
    fillPath(o, "chart.height", 280);
    expect(o.chart).toEqual({ type: "bar", height: 280 });
  });
});

describe("pipeline", () => {
  it("parses HA states", () => {
    expect(toNumber("21.5")).toBe(21.5);
    expect(toNumber("unavailable")).toBeNull();
    expect(toNumber("on")).toBe(1);
  });
  it("groups with step semantics", () => {
    const data: Point[] = [
      [0, 1],
      [30 * 60_000, 3],
      [3 * H, 5],
    ];
    // Points sit in the middle of their bucket.
    expect(group(data, "avg", H, 0, 4 * H, "UTC")).toEqual([
      [0.5 * H, 2],
      [1.5 * H, 3],
      [2.5 * H, 3],
      [3.5 * H, 5],
    ]);
    expect(group(data, "sum", H, 0, 4 * H, "UTC")[1]).toEqual([1.5 * H, null]);
  });
  it("buckets stay evenly spaced; the partial ones at the edges are kept at their middle", () => {
    // Span 18:52 – 22:30 (now) with 2 h buckets: 18–20 is cut at the start, 22–24 is still running.
    const start = 18 * H + 52 * 60_000;
    const data: Point[] = [[17 * H, 1], [19 * H, 2], [23 * H, 3]];
    const out = group(data, "max", 2 * H, start, 22.5 * H, "UTC");
    expect(out.map((p) => p[0] / H)).toEqual([19, 21, 23]);
    // A bucket that ends exactly at the span start is not part of it.
    expect(group([[0, 1]], "max", 2 * H, 2 * H, 4 * H, "UTC").map((p) => p[0] / H)).toEqual([3]);
  });
  it("diff compares bucket ends", () => {
    const data: Point[] = [
      [0, 10],
      [H, 15],
      [2 * H, 18],
    ];
    expect(group(data, "diff", H, 0, 3 * H, "UTC").map((p) => p[1])).toEqual([null, 5, 3]);
  });
  it("downsamples and keeps gaps", () => {
    const data: Point[] = Array.from({ length: 5000 }, (_, i) => [i * 1000, i === 2500 ? null : Math.sin(i / 50)]);
    const out = lttb(data, 500);
    expect(out.length).toBeLessThan(600);
    expect(out.some((p) => p[1] === null)).toBe(true);
    expect(out[0]).toEqual(data[0]);
    expect(out[out.length - 1]).toEqual(data[data.length - 1]);
  });
  it("extends step data to now and clips to the range", () => {
    const ref = { ha_entity: "sensor.a", entities: ["sensor.a"] as string[], combine: "sum", source: "auto", period: "hour", fill: "null", reduce: "last" } as const;
    const out = processSeries(
      [
        [-H, 1],
        [H, 2],
      ],
      { ref, start: 0, end: 4 * H, now: 3 * H, timeZone: "UTC", maxPoints: 1000, stepData: true },
    );
    expect(out).toEqual([
      [0, 1],
      [H, 2],
      [3 * H, 2],
    ]);
  });
  it("groups a forecast (data beyond now) up to its last point", () => {
    const ref = { ha_entity: "weather.a", entities: ["weather.a"] as string[], combine: "sum", source: "service", period: "hour", fill: "null", reduce: "last", group: { every: "1d", func: "max" } } as const;
    const hourly: Sample[] = Array.from({ length: 72 }, (_, i) => [i * H, i]);
    const out = processSeries(hourly, { ref, start: 0, end: 72 * H, now: H, timeZone: "UTC", maxPoints: 1000, stepData: false });
    expect(out.map((p) => p[1])).toEqual([23, 47, 71]);
  });
  it("hands transform the time a value is shown at (after offset)", () => {
    const ref = { ha_entity: "sensor.a", entities: ["sensor.a"] as string[], combine: "sum", source: "auto", period: "hour", fill: "null", reduce: "last", offset: "-1d" } as const;
    const seen: number[] = [];
    processSeries([[-20 * H, 7]], { ref, start: 0, end: 24 * H, now: 24 * H, timeZone: "UTC", maxPoints: 1000, stepData: false, transform: (x, t) => (seen.push(t), x) });
    expect(seen).toEqual([4 * H]);
  });
  it("shifts offset data onto the displayed range", () => {
    const ref = { ha_entity: "sensor.a", entities: ["sensor.a"] as string[], combine: "sum", source: "auto", period: "hour", fill: "null", reduce: "last", offset: "-1d" } as const;
    const out = processSeries([[-20 * H, 7]], { ref, start: 0, end: 24 * H, now: 24 * H, timeZone: "UTC", maxPoints: 1000, stepData: false });
    expect(out).toEqual([[4 * H, 7]]);
  });
});

describe("validation errors name the key", () => {
  const base = { type: "x", echarts: {} };
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ ...base, echarts: [] }, /echarts: must be an object/],
    [{ ...base, span: "-1h" }, /span: must be positive/],
    [{ ...base, span: true }, /span: must be a duration/],
    [{ ...base, span: 0 }, /span: must be positive/],
    [{ ...base, span: "24" }, /span: invalid duration "24": add a unit, e.g. 24h or 24d/],
    [{ ...base, span: 86_400_000 }, /^(?!)/],
    [{ ...base, span: { start: "day", foo: 1 } }, /span.foo: unknown key/],
    [{ ...base, refresh: "sometimes" }, /refresh: invalid duration/],
    [{ ...base, time_zone: "Mars/Olympus" }, /time_zone: unknown time zone/],
    [{ ...base, time_zone: 5 }, /time_zone: must be/],
    [{ ...base, tap_action: "more-info" }, /tap_action: must be an action/],
    [{ ...base, echarts_url: 1 }, /echarts_url: must be a URL/],
    [{ ...base, defaults: [] }, /defaults: must be an object/],
    [{ ...base, defaults: { ha_entity: "sensor.a", group: { every: "1h", func: "avg" } } }, /^(?!)/],
    [{ ...base, defaults: { group: { func: "avg" } } }, /defaults.group.every: is required/],
    [{ ...base, defaults: { group: { every: "1h", func: "mode" } } }, /defaults.group.func: must be one of/],
    [{ ...base, defaults: { group: { every: "1h", step: 1 } } }, /defaults.group.step: unknown key/],
    [{ ...base, defaults: { group: 5 } }, /defaults.group: must be/],
    [{ ...base, defaults: { source: "cloud" } }, /defaults.source: must be one of/],
    [{ ...base, defaults: { transform: "x => x" } }, /defaults.transform: must be a string starting with "EVAL:"/],
    [{ ...base, defaults: { attribute: 1 } }, /defaults.attribute: must be a string/],
    [{ ...base, defaults: { reduce: "sum" } }, /^(?!)/],
    [{ ...base, defaults: { reduce: "mode" } }, /defaults.reduce: must be one of/],
    [{ ...base, defaults: { combine: "mul" } }, /defaults.combine: must be one of/],
    [{ ...base, defaults: { map: "x => x" } }, /defaults.map: must be a string starting with "EVAL:"/],
    [{ ...base, defaults: { pivot: "month" } }, /defaults.pivot: must be one of/],
    // The references may bring their own group; a heatmap without one is named at its reference.
    [{ ...base, defaults: { pivot: "day" } }, /^(?!)/],
    [{ ...base, refresh: 0 }, /refresh: must be live, manual or at least 1m/],
    [{ ...base, refresh: 120000 }, /^(?!)/],
    [{ ...base, refresh: "0s" }, /refresh: must be live, manual or at least 1m/],
    [{ ...base, refresh: "30s" }, /refresh: must be live, manual or at least 1m/],
    [{ ...base, refresh: "-1m" }, /refresh: must be live, manual or at least 1m/],
    [{ ...base, refresh: "1m" }, /^(?!)/],
    // Browsers run intervals over about 24.8 days at once: the card would reload in a loop.
    [{ ...base, refresh: "24d" }, /^(?!)/],
    [{ ...base, refresh: "30d" }, /refresh: must be live, manual or at least 1m and at most 24d/],
    [{ ...base, span: { start: "day", duration: "-1d" } }, /span.duration: must be positive/],
    [{ ...base, span: { start: "day", offset: "-1d", duration: "2d" } }, /^(?!)/],
    [{ ...base, defaults: { service: "get forecasts" } }, /defaults.service: must be a service/],
  ];
  for (const [config, error] of cases) {
    it(JSON.stringify(config), () => {
      if (error.source === "^(?!)") expect(() => validateConfig(config)).not.toThrow();
      else expect(() => validateConfig(config)).toThrow(error);
    });
  }
  it("accepts entity lists and rejects malformed IDs in references", () => {
    const [r] = findRefs({ series: [{ data: { ha_entity: ["a.b", "c.d"], combine: "avg" } }] }, {});
    expect(r.ref).toMatchObject({ ha_entity: "a.b", entities: ["a.b", "c.d"], combine: "avg" });
    expect(() => findRefs({ series: [{ data: { ha_entity: "temperature" } }] }, {})).toThrow(/entity ID like/);
    expect(() => findRefs({ series: [{ data: { ha_entity: [] } }] }, {})).toThrow(/entity ID like/);
    expect(() => findRefs({ series: [{ data: { ha_entity: "a.b", combine: "sum" } }] }, {})).toThrow(/combine: needs a list/);
    expect(() => findRefs({ series: [{ data: { ha_entity: ["a.b", "c.d", "e.f"], combine: "diff" } }] }, {})).toThrow(/exactly two/);
  });
  it("checks the keys of state and service sources", () => {
    expect(() => findRefs({ series: [{ data: { ha_entity: "weather.home", source: "service" } }] }, {})).toThrow(/service: is required/);
    expect(() => findRefs({ series: [{ data: { ha_entity: "weather.home", source: "service", service: "weather.get_forecasts" } }] }, {})).toThrow(/map: is required/);
    expect(() => findRefs({ series: [{ data: { ha_entity: "weather.home", source: "state" } }] }, {})).toThrow(/map: is required/);
    expect(() => findRefs({ series: [{ data: { ha_entity: "sensor.a", map: "EVAL:(x) => []" } }] }, {})).toThrow(/map: only applies/);
    expect(() => findRefs({ series: [{ data: { ha_entity: "sensor.a", service: "weather.get_forecasts" } }] }, {})).toThrow(/service: only applies/);
    const [r] = findRefs({ series: [{ data: { ha_entity: "weather.home", source: "state", map: "EVAL:(s) => []" } }] }, {});
    expect(r.ref.source).toBe("state");
    expect(() => findRefs({ series: [{ data: { ha_entity: "sensor.a", refresh: "5m" } }] }, {})).toThrow(/refresh: only applies to source: service/);
    const svc = { ha_entity: "weather.home", source: "service", service: "weather.get_forecasts", map: "EVAL:(x) => []" };
    expect(() => findRefs({ series: [{ data: { ...svc, refresh: "30s" } }] }, {})).toThrow(/refresh: must be at least 1m/);
    expect(findRefs({ series: [{ data: { ...svc, refresh: "1m" } }] }, {})[0].ref.refresh).toBe("1m");
    expect(() => findRefs({ series: [{ data: { ...svc, refresh: "30d" } }] }, {})).toThrow(/at most 24d/);
  });
  it("checks a reference together with the card's defaults", () => {
    // Source, service and group may come from defaults.
    const [state] = findRefs({ series: [{ data: { ha_entity: "weather.home", map: "EVAL:(s) => []" } }] }, { source: "state" });
    expect(state.ref.source).toBe("state");
    const [svc] = findRefs({ series: [{ data: { ha_entity: "weather.home" } }] }, { source: "service", service: "weather.get_forecasts", map: "EVAL:(x) => []", refresh: "1h" });
    expect(svc.ref).toMatchObject({ source: "service", refresh: "1h" });
    const [heat] = findRefs({ series: [{ type: "heatmap", data: { ha_entity: "sensor.a", pivot: "day" } }] }, { group: { every: "1h", func: "avg" } });
    expect(heat.ref.pivot).toBe("day");
    expect(() => findRefs({ series: [{ type: "heatmap", data: { ha_entity: "sensor.a" } }] }, { pivot: "day" })).toThrow(/series\[0\].data.group: pivot: day needs group/);
    // A default meant for the service references does not break the others; a too short one still counts.
    expect(() => findRefs({ series: [{ data: { ha_entity: "sensor.a" } }] }, { refresh: "1h" })).not.toThrow();
    expect(() => findRefs({ series: [{ data: { ha_entity: "weather.home" } }] }, { source: "service", service: "weather.get_forecasts", map: "EVAL:(x) => []", refresh: "10s" })).toThrow(
      /refresh: must be at least 1m/,
    );
    expect(() => findRefs({ series: [{ data: { ha_entity: "weather.home" } }] }, { source: "service" })).toThrow(/service: is required/);
  });
  it("evaluates EVAL strings in service_data on every call", () => {
    const scope = { hass: undefined, entities: {}, chart: undefined };
    let n = 0;
    const data = compileServiceData({ type: "hourly", n: "EVAL:(hass) => hass.base + 1", list: ["EVAL:() => 'x'", 2], nested: { k: "EVAL:() => ++globalThis.__n" } }, "s", scope);
    (globalThis as any).__n = n;
    expect(data({ base: 1 })).toEqual({ type: "hourly", n: 2, list: ["x", 2], nested: { k: 1 } });
    expect(data({ base: 5 })).toMatchObject({ n: 6, nested: { k: 2 } });
    expect(compileServiceData(undefined, "s", scope)(undefined)).toEqual({});
  });
});

describe("group functions", () => {
  const data: Point[] = [
    [0, 1],
    [10 * 60_000, 5],
    [20 * 60_000, 3],
  ];
  const at = (func: Parameters<typeof group>[1]) => group(data, func, H, 0, H, "UTC")[0][1];
  it.each([
    ["avg", 3],
    ["min", 1],
    ["max", 5],
    ["first", 1],
    ["last", 3],
    ["sum", 9],
    ["median", 3],
    ["delta", 2],
  ] as const)("%s", (func, expected) => expect(at(func)).toBe(expected));
  it.each([
    ["avg", 3],
    ["min", 1],
    ["max", 5],
    ["first", 1],
    ["last", 3],
    ["sum", 9],
    ["median", 3],
    ["delta", 2],
  ] as const)("%s over plain values (statistics)", (func, expected) => {
    const data: Point[] = [
      [0, 1],
      [10 * 60_000, 5],
      [20 * 60_000, 3],
    ];
    expect(group(data, func, H, 0, H, "UTC", false)[0][1]).toBe(expected);
  });
  it("diff over plain values compares bucket ends", () => {
    const data: Point[] = [
      [0, 10],
      [H, 15],
      [2 * H, 18],
    ];
    expect(group(data, "diff", H, 0, 3 * H, "UTC", false).map((p) => p[1])).toEqual([null, 5, 3]);
  });
  it("increase counts a drop of a meter as a reset (daily counter resetting shortly after midnight)", () => {
    const D = 24 * H;
    const data: Point[] = [
      [-H, 12.3], // yesterday's total, carried into the day
      [2 * 60_000, 0], // reset at 00:02
      [6 * H, 2.5],
      [12 * H, 5],
    ];
    expect(group(data, "increase", D, 0, D, "UTC")[0][1]).toBe(5);
    // delta stays last minus first (right for temperatures), which a reset makes negative.
    expect(group(data, "delta", D, 0, D, "UTC")[0][1]).toBeCloseTo(-7.3);
    // Statistics (plain values) the same; without a reset increase equals delta.
    expect(group([[0, 4], [H, 1], [2 * H, 3]], "increase", D, 0, D, "UTC", false)[0][1]).toBe(3);
    expect(group([[0, 1], [H, 5], [2 * H, 9]], "increase", D, 0, D, "UTC", false)[0][1]).toBe(8);
  });
  it("weighted delta and avg over a zero-length bucket fall back to the held value", () => {
    const data: Point[] = [
      [0, 2],
      [30 * 60_000, 6],
    ];
    expect(group(data, "delta", H, 0, H, "UTC")[0][1]).toBe(4);
    // A running bucket that just started: the value in effect counts.
    expect(group([[0, 7]], "avg", H, 0, 1, "UTC")[0][1]).toBe(7);
  });
  it("median of an even count (plain aggregation)", () => expect(group([[0, 1], [1, 4]], "median", H, 0, H, "UTC", false)[0][1]).toBe(2.5));
  it("raw passes data through", () => expect(group(data, "raw", H, 0, H, "UTC")).toBe(data));
  it("day buckets align to local midnight", () => {
    const out = group([[Date.parse("2026-11-28T10:00:00Z"), 1]], "max", 24 * H, Date.parse("2026-11-27T23:00:00Z"), Date.parse("2026-11-28T23:00:00Z"), "Europe/Berlin");
    // Bucket 28 Nov 00:00–24:00 Berlin, point at its middle (noon Berlin).
    expect(out.map((p) => new Date(p[0]).toISOString())).toEqual(["2026-11-28T11:00:00.000Z"]);
  });
  it("statistics (not step data) do not carry into empty buckets", () => {
    const data: Point[] = [[0.5 * H, 3]];
    expect(group(data, "avg", H, 0, 3 * H, "UTC", false).map((p) => p[1])).toEqual([3, null, null]);
    expect(group(data, "avg", H, 0, 3 * H, "UTC", true).map((p) => p[1])).toEqual([3, 3, 3]);
  });
  it("a bucket that starts unavailable and stays so is empty", () => {
    expect(group([[0, 1], [H, null]], "avg", H, 0, 3 * H, "UTC").map((p) => p[1])).toEqual([1, null, null]);
  });
  it("state data is weighted by duration (a 3-minute defrost in a 5-minute bucket)", () => {
    const M = 60_000;
    // heating (0) until 07:45:15, defrost (-0.05) until 07:48:15, then heating again; bucket 07:45–07:50.
    const b = 7 * H + 45 * M;
    const data: Point[] = [[b - 10 * M, 0], [b + 15_000, -0.05], [b + 3 * M + 15_000, 0]];
    const at = (func: Parameters<typeof group>[1]) => group(data, func, 5 * M, b, b + 5 * M, "UTC")[0][1];
    expect(at("median")).toBe(-0.05);
    expect(at("min")).toBe(-0.05);
    expect(at("max")).toBe(0);
    expect(at("avg")).toBeCloseTo(-0.05 * 0.6, 10);
    expect(at("first")).toBe(0);
    expect(at("last")).toBe(0);
    // Plain (statistics) aggregation only looks at the recorded values.
    expect(group(data, "median", 5 * M, b, b + 5 * M, "UTC", false)[0][1]).toBe(-0.025);
  });
  it("the running bucket is weighted up to now only", () => {
    const data: Point[] = [[0, 10], [30 * 60_000, 20]];
    // Bucket 0–1 h, now = 40 min: 10 for 30 min, 20 for 10 min.
    expect(group(data, "avg", H, 0, 40 * 60_000, "UTC")[0][1]).toBeCloseTo(12.5, 10);
  });
});

describe("fill and transform", () => {
  const ref = { ha_entity: "s.a", entities: ["s.a"] as string[], combine: "sum", source: "auto", period: "hour", reduce: "last" } as const;
  const opts = { start: 0, end: 10, now: 10, timeZone: "UTC", maxPoints: 100, stepData: false };
  const data: Point[] = [
    [1, 1],
    [2, null],
    [3, 3],
  ];
  it("fill null / last / zero", () => {
    expect(processSeries(data, { ...opts, ref: { ...ref, fill: "null" } }).map((p) => p[1])).toEqual([1, null, 3]);
    expect(processSeries(data, { ...opts, ref: { ...ref, fill: "last" } }).map((p) => p[1])).toEqual([1, 1, 3]);
    expect(processSeries(data, { ...opts, ref: { ...ref, fill: "zero" } }).map((p) => p[1])).toEqual([1, 0, 3]);
  });
  it("transform runs before fill and may return strings", () => {
    const out = processSeries(data, { ...opts, ref: { ...ref, fill: "null" }, transform: (x) => (x === null ? null : String(Number(x) * 10)) });
    expect(out.map((p) => p[1])).toEqual([10, null, 30]);
  });
  it("transform sees numbers for numeric states and the text otherwise (map enum states)", () => {
    const states: Sample[] = [
      [1, "system_operationmode_defrost"],
      [2, "system_operationmode_heating"],
      [3, 21.5],
      [4, null],
    ];
    const seen: unknown[] = [];
    const out = processSeries(states, {
      ...opts,
      ref: { ...ref, fill: "null" },
      transform: (x) => {
        seen.push(x);
        return x === "system_operationmode_defrost" ? -0.05 : typeof x === "number" ? x : 0;
      },
    });
    expect(seen).toEqual(["system_operationmode_defrost", "system_operationmode_heating", 21.5, null]);
    expect(out.map((p) => p[1])).toEqual([-0.05, 0, 21.5, 0]);
  });
  it("without transform, text states become numbers where HA has a meaning (on/off) and null otherwise", () => {
    const out = processSeries([[1, "on"], [2, "off"], [3, "heating"], [4, 7]], { ...opts, ref: { ...ref, fill: "null" } });
    expect(out.map((p) => p[1])).toEqual([1, 0, null, 7]);
  });
  it("parseState", () => {
    expect(parseState("21.5")).toBe(21.5);
    expect(parseState("w2_status_ein")).toBe("w2_status_ein");
    expect(parseState("unavailable")).toBeNull();
    expect(parseState("unknown")).toBeNull();
    expect(parseState(undefined)).toBeNull();
    expect(parseState("")).toBe("");
    expect(parseState(false)).toBe(0);
    expect(parseState({})).toBeNull();
    expect(parseState(NaN)).toBeNull();
  });
  it("toNumber edge cases", () => {
    expect(toNumber("")).toBeNull();
    expect(toNumber(" 7 ")).toBe(7);
    expect(toNumber(Infinity)).toBeNull();
    expect(toNumber(true)).toBe(1);
    expect(toNumber({})).toBeNull();
    expect(toNumber("off")).toBe(0);
  });
});

describe("time helpers", () => {
  it("aligned spans for every unit", () => {
    const now = Date.parse("2026-11-28T10:34:56Z");
    const r = (start: any) => {
      const { start: s, end: e } = resolveSpan({ start }, now, "UTC");
      return [new Date(s).toISOString(), new Date(e).toISOString()];
    };
    expect(r("minute")).toEqual(["2026-11-28T10:34:00.000Z", "2026-11-28T10:35:00.000Z"]);
    expect(r("hour")).toEqual(["2026-11-28T10:00:00.000Z", "2026-11-28T11:00:00.000Z"]);
    expect(r("month")).toEqual(["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
    expect(r("year")).toEqual(["2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]);
    expect(resolveSpan({ start: "day", duration: "2d" }, now, "UTC").end - resolveSpan({ start: "day" }, now, "UTC").start).toBe(48 * H);
  });
  it("local time zone setting", () => {
    expect(effectiveTimeZone("local", "server", "Asia/Tokyo")).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(effectiveTimeZone(undefined, undefined, "Asia/Tokyo")).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});

describe("calendar months and years", () => {
  const iso = (t: number) => new Date(t).toISOString();
  it("parses months and years", () => {
    expect(parseCalendarDuration("13mo")).toEqual({ months: 13, ms: 0 });
    expect(parseCalendarDuration("-1y")).toEqual({ months: -12, ms: 0 });
    expect(parseCalendarDuration("1mo2d")).toEqual({ months: 1, ms: 2 * 24 * H });
    expect(parseCalendarDuration("10m")).toEqual({ months: 0, ms: 10 * 60_000 });
    expect(() => parseCalendarDuration("1.5mo")).toThrow(/whole numbers/);
  });
  it("adds months on the calendar, clamping the day and keeping local time across DST", () => {
    expect(iso(addDuration(Date.parse("2026-01-31T10:00:00Z"), { months: 1, ms: 0 }, "UTC"))).toBe("2026-02-28T10:00:00.000Z");
    // 1 Mar 00:00 CET (UTC+1) + 1 month = 1 Apr 00:00 CEST (UTC+2).
    expect(iso(addDuration(Date.parse("2026-02-28T23:00:00Z"), { months: 1, ms: 0 }, "Europe/Berlin"))).toBe("2026-03-31T22:00:00.000Z");
    expect(iso(addDuration(Date.parse("2026-11-01T00:00:00Z"), { months: -12, ms: 0 }, "UTC"))).toBe("2025-11-01T00:00:00.000Z");
  });
  it("spans: the last 13 months including the current one", () => {
    const r = resolveSpan({ start: "month", offset: "-12mo", duration: "13mo" }, Date.parse("2026-11-29T10:00:00Z"), "Europe/Berlin");
    expect(iso(r.start)).toBe("2025-10-31T23:00:00.000Z");
    expect(iso(r.end)).toBe("2026-11-30T23:00:00.000Z");
    expect(resolveSpan("1y", Date.parse("2026-11-29T10:00:00Z"), "UTC").start).toBe(Date.parse("2025-11-29T10:00:00Z"));
  });
  it("month buckets start on the 1st at local midnight and have their real length", () => {
    const b = makeBucketer("1mo", "Europe/Berlin");
    const nov = b.start(Date.parse("2026-11-15T12:00:00Z"));
    expect(iso(nov)).toBe("2026-10-31T23:00:00.000Z");
    expect(iso(b.next(nov))).toBe("2026-11-30T23:00:00.000Z");
    const q = makeBucketer("3mo", "UTC");
    expect(iso(q.start(Date.parse("2026-11-15T00:00:00Z")))).toBe("2026-10-01T00:00:00.000Z");
    expect(iso(makeBucketer("1y", "UTC").start(Date.parse("2026-11-15T00:00:00Z")))).toBe("2026-01-01T00:00:00.000Z");
  });
  it("runs of hours follow the wall clock from midnight across both DST changes", () => {
    const starts = (every: string, from: string, n: number) => {
      const b = makeBucketer(every, "Europe/Berlin");
      const out = [b.start(Date.parse(from))];
      while (out.length < n) out.push(b.next(out[out.length - 1]));
      return out.map(iso);
    };
    // Autumn: 00–03 CEST is 4 hours (02:00–03:00 twice), then back on the 3-hour grid in CET.
    expect(starts("3h", "2026-10-24T22:30:00Z", 4)).toEqual(["2026-10-24T22:00:00.000Z", "2026-10-25T02:00:00.000Z", "2026-10-25T05:00:00.000Z", "2026-10-25T08:00:00.000Z"]);
    // Spring: 00–03 CET is 2 hours, then 03:00 CEST on.
    expect(starts("3h", "2026-03-28T23:30:00Z", 3)).toEqual(["2026-03-28T23:00:00.000Z", "2026-03-29T01:00:00.000Z", "2026-03-29T04:00:00.000Z"]);
    // Every start is later than the one before, also for 2-hour runs that start in the repeated or skipped hour.
    for (const [every, from] of [["2h", "2026-10-24T20:00:00Z"], ["2h", "2026-03-28T20:00:00Z"], ["6h", "2026-10-24T12:00:00Z"]]) {
      const list = starts(every, from, 8).map(Date.parse);
      expect(list.every((t, i) => i === 0 || t > list[i - 1]), `${every} ${from}`).toBe(true);
    }
    // Zones west of UTC resolve a skipped hour earlier, some zones change at midnight: every time still lies in the run
    // that starts at or before it, and every run start is the start of its own run.
    for (const [zone, day] of [["America/New_York", "2024-03-10"], ["America/Santiago", "2024-09-08"], ["America/Santiago", "2024-04-07"], ["Australia/Lord_Howe", "2024-10-06"]]) {
      for (const every of ["2h", "3h", "12h"]) {
        const b = makeBucketer(every, zone);
        for (let t = Date.parse(`${day}T00:00:00Z`) - 86_400_000; t < Date.parse(`${day}T00:00:00Z`) + 2 * 86_400_000; t += 15 * 60_000) {
          const start = b.start(t);
          const next = b.next(start);
          expect(start <= t && t < next && b.start(next) === next, `${zone} ${every} ${iso(t)}`).toBe(true);
        }
      }
    }
  });
  it("a midnight skipped by DST (Santiago) starts the day when the clock jumps, the next days at midnight", () => {
    const tz = "America/Santiago";
    // 7 Sep 2025: 00:00 jumps to 01:00 (-04 → -03).
    const jump = Date.parse("2025-09-07T04:00:00Z");
    const now = Date.parse("2025-09-06T23:30:00-04:00");
    expect(nextSpanChange({ start: "day" }, now, tz)).toBe(jump);
    expect(resolveSpan({ start: "day" }, now, tz)).toEqual({ start: Date.parse("2025-09-06T00:00:00-04:00"), end: jump });
    expect(resolveSpan({ start: "day", offset: "-1d" }, Date.parse("2025-09-08T12:00:00-03:00"), tz).start).toBe(jump);
    const b = makeBucketer("1d", tz);
    const starts = [b.start(now)];
    while (starts.length < 4) starts.push(b.next(starts[starts.length - 1]));
    expect(starts.map(iso)).toEqual(["2025-09-06T04:00:00.000Z", "2025-09-07T04:00:00.000Z", "2025-09-08T03:00:00.000Z", "2025-09-09T03:00:00.000Z"]);
  });
  it("2-hour runs on the night the clocks go back: both runs of 02:00 fall into the 02:00 run", () => {
    const b = makeBucketer("2h", "Europe/Berlin");
    // 25 Oct 2026: 02:00–03:00 runs twice, first in CEST (00:00Z), then in CET (01:00Z).
    const first = Date.parse("2026-10-25T00:30:00Z");
    const second = Date.parse("2026-10-25T01:30:00Z");
    expect(iso(b.start(first))).toBe("2026-10-25T00:00:00.000Z");
    expect(iso(b.start(second))).toBe("2026-10-25T00:00:00.000Z");
    // 00:00 CEST to the first 02:00 is 2 hours; the 02:00 run lasts until 04:00 CET (3 hours).
    expect(iso(b.start(Date.parse("2026-10-24T23:30:00Z")))).toBe("2026-10-24T22:00:00.000Z");
    expect(iso(b.next(Date.parse("2026-10-24T22:00:00Z")))).toBe("2026-10-25T00:00:00.000Z");
    expect(iso(b.next(Date.parse("2026-10-25T00:00:00Z")))).toBe("2026-10-25T03:00:00.000Z");
  });
  it("spans from an hour: 24h is 24 hours, also over a DST change", () => {
    const tz = "Europe/Berlin";
    // 25 Oct 2026 10:20 CET, the day with 25 hours.
    const now = Date.parse("2026-10-25T09:20:00Z");
    const r = resolveSpan({ start: "hour", offset: "-23h", duration: "24h" }, now, tz);
    expect(r.end - r.start).toBe(24 * H);
    expect(iso(r.end)).toBe("2026-10-25T10:00:00.000Z");
    // From a midnight, 1d is still a calendar day (25 hours here).
    const day = resolveSpan({ start: "day", duration: "1d" }, now, tz);
    expect(day.end - day.start).toBe(25 * H);
  });
  it("where DST skips midnight (Santiago), 01:30 is not read as the day's midnight", () => {
    const tz = "America/Santiago";
    // 7 Sep 2025: 00:00 jumps to 01:00 (-04 → -03); 01:30 that day.
    const now = Date.parse("2025-09-07T01:30:00-03:00");
    // A month back keeps the wall-clock time; only day-aligned spans count the day's first instant as midnight.
    expect(resolveSpan("1mo", now, tz).start).toBe(Date.parse("2025-08-07T01:30:00-04:00"));
    expect(resolveSpan({ start: "hour", offset: "-1mo" }, now, tz).start).toBe(Date.parse("2025-08-07T01:00:00-04:00"));
    expect(resolveSpan({ start: "day", offset: "-1mo" }, now, tz).start).toBe(Date.parse("2025-08-07T00:00:00-04:00"));
    // The first instant of that day is labelled as a date, like a midnight.
    const jump = Date.parse("2025-09-07T01:00:00-03:00");
    expect(formatAxisTime("en", tz, jump, 24 * H)).toBe("Sep 7");
    expect(formatAxisTime("en", tz, jump + H, 24 * H)).toBe("02:00");
  });
  it("day buckets run from local midnight to midnight, 25 hours on the night the clocks go back", () => {
    const b = makeBucketer("1d", "Europe/Berlin");
    // 25 Oct 2026: the clocks go back at 03:00 CEST.
    const day = b.start(Date.parse("2026-10-25T12:00:00Z"));
    expect(iso(day)).toBe("2026-10-24T22:00:00.000Z");
    expect(iso(b.next(day))).toBe("2026-10-25T23:00:00.000Z");
    expect(iso(b.next(b.next(day)))).toBe("2026-10-26T23:00:00.000Z");
    // One value per hour: the long day sums 25 of them, no 1-hour bucket in between.
    const data: Point[] = [];
    for (let t = Date.parse("2026-10-23T22:00:00Z"); t < Date.parse("2026-10-26T23:00:00Z"); t += H) data.push([t, 1]);
    const sums = group(data, "sum", "1d", Date.parse("2026-10-23T22:00:00Z"), Date.parse("2026-10-26T23:00:00Z"), "Europe/Berlin", false);
    expect(sums.map((p) => p[1])).toEqual([24, 25, 24]);
  });
  it("week buckets are calendar weeks from Monday", () => {
    const w = makeBucketer("1w", "Europe/Berlin");
    // Thursday 26 Nov 2026 lies in the week from Monday 23 Nov.
    const week = w.start(Date.parse("2026-11-26T12:00:00Z"));
    expect(iso(week)).toBe("2026-11-22T23:00:00.000Z");
    expect(iso(w.next(week))).toBe("2026-11-29T23:00:00.000Z");
  });
  it("groups hourly statistics into months, at the middle of each month", () => {
    // Hourly values of a monthly running value that resets at the end of each month.
    const data: Point[] = [];
    for (let t = Date.parse("2026-09-01T00:30:00Z"); t < Date.parse("2026-11-10T00:00:00Z"); t += H) {
      const d = new Date(t);
      data.push([t, d.getUTCMonth() + d.getUTCDate() / 100]);
    }
    const out = group(data, "last", "1mo", Date.parse("2026-09-01T00:00:00Z"), Date.parse("2026-11-10T00:00:00Z"), "UTC", false);
    expect(out.map((p) => [iso(p[0]).slice(0, 10), p[1]])).toEqual([
      ["2026-09-16", 8.3],
      ["2026-10-16", 9.31],
      ["2026-11-16", 10.09],
    ]);
  });
  it("months and years only where they make sense", () => {
    const base = { type: "x", echarts: {} };
    expect(() => validateConfig({ ...base, span: "13mo" })).not.toThrow();
    expect(() => validateConfig({ ...base, span: { start: "month", offset: "-12mo", duration: "13mo" } })).not.toThrow();
    expect(() => validateConfig({ ...base, defaults: { group: { every: "1mo", func: "last" } } })).not.toThrow();
    expect(() => validateConfig({ ...base, span: "-1mo" })).toThrow(/span: must be positive/);
    // A plain number is milliseconds, like the other durations.
    expect(validateConfig({ ...base, span: 86_400_000 }).span).toBe("86400000ms");
    expect(() => validateConfig({ ...base, refresh: "1mo" })).toThrow(/only work in span and group.every/);
    expect(() => validateConfig({ ...base, defaults: { offset: "-1mo" } })).toThrow(/only work in span and group.every/);
    expect(() => validateConfig({ ...base, defaults: { group: { every: "1mo2d", func: "last" } } })).toThrow(/whole months or years only/);
  });
});

describe("phase 2 pipeline", () => {
  const M = 60_000;
  it("groups into shapes: range, ohlc, box; state history carries the value in effect", () => {
    const data: Point[] = [
      [-5 * M, 4],
      [10 * M, 1],
      [20 * M, 7],
      [40 * M, 3],
      [70 * M, 9],
    ];
    expect(groupShaped(data, "range", "1h", 0, 2 * H, "UTC")).toEqual([
      { x: 30 * M, y: [1, 7] },
      { x: 90 * M, y: [3, 9] },
    ]);
    expect(groupShaped(data, "ohlc", "1h", 0, H, "UTC")).toEqual([{ x: 30 * M, y: [4, 7, 1, 3] }]);
    // Statistics (not step data): only the values in the bucket.
    expect(groupShaped(data, "ohlc", "1h", 0, H, "UTC", false)).toEqual([{ x: 30 * M, y: [1, 7, 1, 3] }]);
    expect(groupShaped([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], "box", "1h", 0, H, "UTC", false)).toEqual([{ x: 30 * M, y: [1, 2, 3, 4, 5] }]);
    expect(groupShaped([], "range", "1h", 0, H, "UTC")).toEqual([{ x: 30 * M, y: null }]);
  });

  it("combines series on the union of their timestamps", () => {
    const a: Sample[] = [[0, 1], [20, 3]];
    const b: Sample[] = [[10, 10], [20, "unavailable" as any]];
    expect(combineSamples([a, b], "sum")).toEqual([[0, null], [10, 11], [20, null]]);
    expect(combineSamples([a, b], "avg")).toEqual([[0, 1], [10, 5.5], [20, 3]]);
    expect(combineSamples([a, [[0, 0.5]]], "diff")).toEqual([[0, 0.5], [20, 2.5]]);
    expect(combineSamples([a, b], "max")).toEqual([[0, 1], [10, 10], [20, 3]]);
    expect(combineValues([2, null], "min")).toBe(2);
  });

  it("pivots grouped points into a row per day, oldest first, every row with every column", () => {
    const day = Date.UTC(2026, 10, 27);
    const points: Point[] = [
      [day + 0.5 * H, 1],
      [day + 1.5 * H, 2],
      [day + 24 * H + 0.5 * H, 3],
    ];
    const rows = pivotRows(points, "day", "1h", "UTC", "en", false);
    expect(rows.map((r) => r.name)).toEqual(["Fri, Nov 27", "Sat, Nov 28"]);
    expect(rows[0].data).toEqual([{ x: "00", y: 1 }, { x: "01", y: 2 }]);
    // The running day stops at its last value.
    expect(rows[1].data).toEqual([{ x: "00", y: 3 }]);
    expect(pivotRows(points, "day", "1h", "UTC", "en", true)[0].data[0].x).toBe("12 AM");
    expect(pivotRows([[day + 12 * H, 5]], "week", "1d", "UTC", "en", false)[0].data[0].x).toBe("Fri");
    // The Sunday the clocks go forward has 23 hours: its middle minus 12 h would be Saturday.
    const b = makeBucketer("1d", "Europe/Berlin");
    const sat = b.start(Date.parse("2025-03-29T12:00:00Z"));
    const sun = b.next(sat);
    const week = pivotRows([[(sat + sun) / 2, 6], [(sun + b.next(sun)) / 2, 7]], "week", "1d", "Europe/Berlin", "en", false)[0].data;
    expect(week.slice(-2)).toEqual([{ x: "Sat", y: 6 }, { x: "Sun", y: 7 }]);
  });

  it("turns map results into sorted samples", () => {
    expect(toSamples([["2026-11-28T01:00:00Z", 2], [Date.UTC(2026, 10, 28), 1], { x: new Date(Date.UTC(2026, 10, 28, 2)), y: null }, ["bad", 3]])).toEqual([
      [Date.UTC(2026, 10, 28), 1],
      [Date.UTC(2026, 10, 28, 1), 2],
      [Date.UTC(2026, 10, 28, 2), null],
    ]);
    expect(() => toSamples({})).toThrow(/array/);
  });

  it("reduces the points of the span to one value, avg weighted by time", () => {
    const p: Point[] = [[0, 10], [30, null], [60, 20]];
    expect(reducePoints(p, "sum", 120)).toBe(30);
    expect(reducePoints(p, "max", 120)).toBe(20);
    expect(reducePoints(p, "last", 120)).toBe(20);
    // 10 for 60, 20 for 60 → 15
    expect(reducePoints(p, "avg", 120)).toBe(15);
    expect(reducePoints([], "avg", 120)).toBeNull();
  });
});

describe("EVAL and shape checks", () => {
  const scope = { hass: undefined, entities: {}, chart: undefined };
  it("reports errors at compile time, logs them at call time, or rethrows for map", () => {
    expect(() => compileEval("EVAL:(() => { throw new Error('boom') })()", "echarts.x", scope)).toThrow(/echarts.x: EVAL error: boom/);
    expect(compileEval("EVAL:42", "echarts.x", scope)()).toBe(42);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(compileEval("EVAL:() => { throw new Error('late') }", "echarts.f", scope)()).toBeUndefined();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    expect(() => compileEval("EVAL:() => { throw new Error('map') }", "echarts.m", scope, { rethrow: true })()).toThrow("map");
  });

  it("checks the data shape each series type needs", () => {
    const check = (options: Record<string, any>) => checkShapes(options, findRefs(options, {}));
    const g = (func: string) => ({ ha_entity: "sensor.a", group: { every: "1h", func } });
    expect(() => check({ series: [{ type: "heatmap", data: g("avg") }] })).toThrow(/heatmaps need pivot/);
    expect(() => check({ series: [{ data: { ...g("avg"), pivot: "day" } }] })).toThrow(/pivot: needs series type heatmap/);
    // A heatmap is a chart of its own: no line over time, no second heatmap next to it.
    const heat = { type: "heatmap", data: { ...g("avg"), pivot: "day" } };
    expect(() => check({ series: [heat] })).not.toThrow();
    expect(() => check({ series: [heat, { data: g("avg") }] })).toThrow(/heatmap is a chart of its own/);
    expect(() => check({ series: [heat, heat] })).toThrow(/heatmap is a chart of its own/);
    expect(() => check({ series: [{ type: "gauge", data: g("avg") }] })).toThrow(/gauge shows values: put a reference per item/);
    expect(() => check({ series: [{ type: "candlestick", data: g("range") }] })).toThrow(/candlestick needs group: {every: …, func: ohlc}/);
    expect(() => check({ series: [{ type: "line", data: g("box") }] })).toThrow(/box needs series type boxplot/);
    expect(() => check({ series: [{ type: "custom", data: g("range") }] })).not.toThrow();
    expect(() => check({ series: [{ type: "custom", data: g("avg") }] })).toThrow(/custom needs group: {every: …, func: range}/);
    // With its own renderItem, a custom series takes plain values (or a band), but no other shape.
    const own = (data: unknown) => ({ series: [{ type: "custom", renderItem: "EVAL:() => undefined", data }] });
    expect(() => check(own({ ha_entity: "sensor.a" }))).not.toThrow();
    expect(() => check(own(g("avg")))).not.toThrow();
    expect(() => check(own(g("range")))).not.toThrow();
    expect(() => check(own(g("ohlc")))).toThrow(/ohlc needs series type candlestick/);
    expect(() => check({ series: [{ type: "heatmap", data: { ...g("avg"), pivot: "week" } }] })).not.toThrow();
    // A pie's slices are values, not time series.
    expect(() => check({ series: [{ type: "pie", data: [{ ha_entity: "sensor.a" }] }] })).not.toThrow();
  });

  it("processSeries hands shaped groups through and labels sub-hour pivot columns with minutes", () => {
    const ref = completeRef({ ha_entity: "sensor.a", group: { every: "1h", func: "range" } }, {});
    expect(processAny([[0, 1], [10, 5]], { ref, start: 0, end: H, now: H, timeZone: "UTC", maxPoints: 100, stepData: false })).toEqual([{ x: H / 2, y: [1, 5] }]);
    const rows = pivotRows([[15 * 60_000, 1], [45 * 60_000, 2]], "day", "30m", "UTC", "en-GB", false);
    expect(rows[0].data.map((d) => d.x)).toEqual(["00:00", "00:30"]);
  });
});

describe("values reduced from the span (pie slices)", () => {
  const NOW = Date.parse("2026-11-28T12:00:00Z");
  const ref = completeRef({ ha_entity: "sensor.a", reduce: "sum" }, {});
  const opts = { ref, start: NOW - 24 * H, end: NOW, now: NOW, timeZone: "UTC", maxPoints: 600 };

  it("keep every point without downsampling, so the result does not depend on the card width", () => {
    // 24 h every 10 s; LTTB to 600 points made the sum 599.5 instead of 8639.5.
    const samples: Sample[] = Array.from({ length: 8640 }, (_, i) => [NOW - 24 * H + i * 10_000, i === 4321 ? 0.5 : 1]);
    const pts = processSeries(samples, { ...opts, stepData: false, downsample: false });
    expect(reducePoints(pts, "sum", NOW)).toBe(8639.5);
    expect(processSeries(samples, { ...opts, stepData: false })).toHaveLength(600);
  });

  it("sum: only the recorded values, not the copies at the span edges", () => {
    const samples: Sample[] = [[NOW - 30 * H, 1], [NOW - 10 * H, 1], [NOW - 5 * H, 1]];
    expect(reducePoints(processSeries(samples, { ...opts, stepData: true }), "sum", NOW)).toBe(4);
    expect(reducePoints(processSeries(samples, { ...opts, stepData: true, pad: false }), "sum", NOW)).toBe(2);
  });
});

describe("large buckets", () => {
  it("minOf / maxOf handle more values than fit as arguments", () => {
    const many = Array.from({ length: 300_000 }, (_, i) => (i === 123_456 ? -5 : i === 200_000 ? 999_999 : i % 10));
    expect(() => Math.max(...many)).toThrow(RangeError);
    expect(minOf(many)).toBe(-5);
    expect(maxOf(many)).toBe(999_999);
  });

  it("a week of 1 s data in one bucket groups without overflowing the stack", () => {
    const end = Date.parse("2026-11-30T00:00:00Z");
    const data: Point[] = Array.from({ length: 7 * 86_400 }, (_, i) => [end - 7 * 86_400_000 + i * 1000, i % 9]);
    // Fixed-length buckets align to the epoch, so the week falls into two buckets; neither may overflow.
    expect(new Set(group(data, "max", "1w", end - 7 * 86_400_000, end, "UTC", false).map((p) => p[1]))).toEqual(new Set([8]));
    expect(groupShaped(data, "range", "1w", end - 7 * 86_400_000, end, "UTC", false).find((p) => p.y)?.y).toEqual([0, 8]);
  });
});

describe("group cost", () => {
  it("computes the first bucket start once, however much data lies before the range", () => {
    const inner = makeBucketer("1h", "Europe/Berlin");
    const calls = { start: 0, next: 0 };
    const counting: Bucketer = {
      start: (ts) => (calls.start++, inner.start(ts)),
      next: (b) => (calls.next++, inner.next(b)),
    };
    const end = Date.parse("2026-11-28T12:00:00Z");
    // 30 days of 1-minute data, the range is the last 2 days (zoomed in).
    const data: Point[] = Array.from({ length: 30 * 1440 }, (_, i) => [end - 30 * 86_400_000 + i * 60_000, i % 7]);
    group(data, "avg", counting, end - 2 * 86_400_000, end, "Europe/Berlin", true);
    expect(calls.start).toBe(1);
    expect(calls.next).toBe(48);
    calls.start = 0;
    groupShaped(data, "range", counting, end - 2 * 86_400_000, end, "Europe/Berlin", true);
    expect(calls.start).toBe(1);
  });
});

describe("default fill", () => {
  const fill = (fields: Record<string, unknown>, defaults: Record<string, unknown> = {}) => completeRef({ ha_entity: "sensor.a", ...fields } as any, defaults as any).fill;
  it("keeps the last value for history and auto, gaps for statistics and mapped data", () => {
    expect(fill({})).toBe("last");
    expect(fill({ source: "history" })).toBe("last");
    expect(fill({ source: "statistics", attribute: "x" })).toBe("last");
    expect(fill({ source: "statistics" })).toBe("null");
    expect(fill({ source: "state", map: "EVAL:x" })).toBe("null");
    expect(fill({ source: "service", service: "a.b", map: "EVAL:x" })).toBe("null");
  });
  it("a fill set in the reference or the card's defaults wins; YAML null means gaps", () => {
    expect(fill({ fill: "null" })).toBe("null");
    expect(fill({}, { fill: "zero" })).toBe("zero");
    const cfg = validateConfig({ echarts: { series: [{ data: { ha_entity: "sensor.a", fill: null } }] } });
    expect(cfg.echarts.series[0].data.fill).toBeNull();
    expect(validateConfig({ defaults: { fill: null }, echarts: {} }).defaults.fill).toBe("null");
  });
});
