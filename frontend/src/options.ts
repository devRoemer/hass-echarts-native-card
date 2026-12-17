// Builds the final ECharts option: references resolved, then "we only fill what is empty".

import { formatAxisTime, formatNumber, formatState, formatTooltipTime, formatValue, precisionOf, unitOf } from "./format";
import { localize, type TextKey } from "./localize";
import { fillPath } from "./merge";
import { combineValues } from "./pipeline/combine";
import { pivotRows } from "./pipeline/pivot";
import { parseState, toNumber } from "./pipeline/process";
import { isTimeSeries, replaceRefs, seriesType, ITEM_TYPES, type FoundRef } from "./refs";
import { pairPoints } from "./pipeline/pair";
import { makeBucketer, maxOf, minOf } from "./pipeline/group";
import { addDays, addDuration, browserTimeZone, parseCalendarDuration, startOf, startOfDays, tzOffset } from "./time";
import { resolveCssVars } from "./theme";
import { uses12Hour } from "./format";
import type { HomeAssistant, Point, SeriesPoint } from "./types";

/** What the tooltip reads from the drawn chart. */
export interface LiveChart {
  /** The series with their current data. */
  series(): unknown[] | undefined;
  /** The color ECharts gave a series. */
  color(seriesIndex: number): unknown;
  /** Whether a series is shown (not switched off in the legend). */
  shown(name: unknown): boolean;
}

export interface BuildContext {
  echarts: Record<string, any>;
  refs: FoundRef[];
  hass: HomeAssistant;
  el: Element;
  timeZone: string;
  /** Time series and values reduced from the span, per reference. */
  seriesData: Map<FoundRef, SeriesPoint[]>;
  /** The displayed window: the span, or the zoomed window. */
  range?: { start: number; end: number };
  /**
   * The x-axis extent when it reaches past the window (charts with dataZoom: ECharts zooms and pans only within the
   * axis extent, so it reaches half a window past both edges, but not past the end of the span).
   */
  extent?: { start: number; end: number };
  /** The chart has a dataZoom over time: the card keeps its window (startValue/endValue) at `range`. */
  zoom?: boolean;
  /** The toolbox's zoom in and out buttons: the window around its middle, `factor` times as long. */
  zoomBy?: (factor: number) => void;
  /** The chart as drawn now, for the tooltip (data updates merge new data into the chart after buildOptions). */
  live?: LiveChart;
  transforms: Map<FoundRef, (x: unknown, t: number, hass: unknown) => unknown>;
}

/** Series types drawn on x/y axes. */
const CARTESIAN = ["line", "bar", "scatter", "effectScatter", "candlestick", "boxplot", "heatmap", "custom", "pictorialBar"];

const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Current numeric value of a live reference (number or scalar position); several entities are combined. */
export function liveNumber(ctx: Pick<BuildContext, "hass" | "transforms">, r: FoundRef): number | null {
  const raw = liveRaw(ctx, r);
  if (raw === undefined) return null;
  const transform = ctx.transforms.get(r);
  let value = toNumber(transform ? transform(raw, Date.now(), ctx.hass) : raw);
  if (value === null && r.ref.fill === "zero") return 0;
  return value;
}

/**
 * The current state as a transform gets it: a number, or the state text ("heat", "on"); several entities combined
 * (a number). Undefined while an entity is missing.
 */
function liveRaw(ctx: Pick<BuildContext, "hass">, r: FoundRef): number | string | null | undefined {
  const current = (e: string) => {
    const stateObj = ctx.hass.states[e];
    return stateObj ? parseState(r.ref.attribute !== undefined ? stateObj.attributes[r.ref.attribute] : stateObj.state) : undefined;
  };
  if (r.ref.entities.length === 1) return current(r.ref.ha_entity as string);
  const values = r.ref.entities.map(current);
  if (values.some((v) => v === undefined)) return undefined;
  return combineValues(values.map((v) => toNumber(v)), r.ref.combine);
}

export function liveText(ctx: Pick<BuildContext, "hass" | "transforms">, r: FoundRef): string {
  const transform = ctx.transforms.get(r);
  if (transform) {
    const raw = liveRaw(ctx, r);
    const out = raw === undefined ? undefined : transform(raw, Date.now(), ctx.hass);
    return out === undefined || out === null ? "–" : String(out);
  }
  if (r.ref.entities.length > 1) return formatValue(ctx.hass, liveNumber(ctx, r), r.ref.entities[0], r.ref.attribute);
  return formatState(ctx.hass, r.ref.ha_entity, r.ref.attribute);
}

/**
 * The entity's name as HA's own cards show it (device and entity name, from the registry); before HA 2026.5 the
 * friendly_name attribute.
 */
export function entityName(hass: HomeAssistant, entityId: string): string {
  const stateObj = hass.states[entityId];
  let name: string | undefined;
  try {
    name = stateObj && hass.formatEntityName?.(stateObj);
  } catch {
    name = undefined;
  }
  return name || stateObj?.attributes?.friendly_name || entityId;
}

export function friendlyName(hass: HomeAssistant, r: FoundRef): string {
  const names = r.ref.entities.map((e) => entityName(hass, e));
  const name =
    names.length === 1 ? names[0] : r.ref.combine === "sum" ? names.join(" + ") : r.ref.combine === "diff" ? names.join(" − ") : `${r.ref.combine}(${names.join(", ")})`;
  return r.ref.attribute !== undefined ? `${name} ${r.ref.attribute}` : name;
}

/** The name HA shows with area and device in front, e.g. "Küche Thermometer Temperatur". */
function contextName(hass: HomeAssistant, r: FoundRef): string {
  const stateObj = hass.states[r.ref.ha_entity];
  let name: string | undefined;
  try {
    name = stateObj && hass.formatEntityName?.(stateObj, [{ type: "area" }, { type: "device" }, { type: "entity" }]);
  } catch {
    name = undefined;
  }
  name ||= r.ref.ha_entity;
  return r.ref.attribute !== undefined ? `${name} ${r.ref.attribute}` : name;
}

/**
 * A pie slice (or gauge value) from the data of the span: `reduce` sum/avg/min/max over the points (avg weighted
 * by time), `last` the latest value (for state/service sources, whose current state is not the value).
 */
export function reducePoints(points: SeriesPoint[], reduce: string, end: number): number | null {
  const p = points.filter((x): x is [number, number] => Array.isArray(x) && x[1] !== null);
  if (!p.length) return null;
  const values = p.map((x) => x[1]);
  switch (reduce) {
    case "sum":
      return values.reduce((a, b) => a + b, 0);
    case "min":
      return minOf(values);
    case "max":
      return maxOf(values);
    case "avg": {
      let total = 0;
      let weight = 0;
      p.forEach(([t, v], i) => {
        const w = (i + 1 < p.length ? p[i + 1][0] : Math.max(end, t + 1)) - t;
        total += v * w;
        weight += w;
      });
      return weight ? total / weight : values[values.length - 1];
    }
    default:
      return values[values.length - 1];
  }
}

/**
 * The bucket (ms, months as 30.44 days) when every time series is grouped into the same bucket of a day or more,
 * else 0: then each point stands for a day, week or month, and its label belongs under it, without a time.
 */
export function dayBucket(refs: FoundRef[]): number {
  const series = refs.filter(isTimeSeries);
  const every = series[0]?.ref.group?.every;
  if (!every || series.some((r) => r.ref.group?.every !== every || r.ref.group?.func === "raw")) return 0;
  const d = parseCalendarDuration(every);
  const bucket = d.months * 30.44 * 86_400_000 + d.ms;
  return bucket >= 86_400_000 ? bucket : 0;
}

/** The time series reference of each echarts.series index. */
export function seriesRefs(refs: FoundRef[]): Map<number, FoundRef> {
  const map = new Map<number, FoundRef>();
  for (const r of refs) if (r.kind === "series") map.set(r.seriesIndex!, r);
  return map;
}

/** The reference behind a clicked or hovered point: the item (pie slice) or the series, else the first one. */
export function refAt(refs: FoundRef[], seriesIndex: number, dataIndex?: number): FoundRef | undefined {
  return (
    refs.find((r) => r.kind === "scalar" && r.seriesIndex === seriesIndex && r.itemIndex === dataIndex) ??
    refs.find((r) => r.kind === "series" && r.seriesIndex === seriesIndex) ??
    refs.find((r) => r.kind === "series" || r.kind === "scalar") ??
    refs[0]
  );
}

/** The value a reference stands for right now. */
export function resolveRef(ctx: BuildContext, r: FoundRef): unknown {
  if (r.kind === "series" && r.xRef) return pairPoints(ctx.seriesData.get(r) ?? [], ctx.seriesData.get(r.xRef) ?? []);
  if (r.kind === "series") return ctx.seriesData.get(r) ?? [];
  if (r.kind === "text") return liveText(ctx, r);
  const data = r.kind === "scalar" || r.kind === "number" ? ctx.seriesData.get(r) : undefined;
  if (data) return reducePoints(data, r.ref.reduce, Math.min(ctx.range?.end ?? Date.now(), Date.now()));
  return liveNumber(ctx, r);
}

/** Heatmap axes from a pivot: columns (x) and rows (y, oldest first, so the newest row is on top). */
export interface PivotAxes {
  columns: string[];
  rows: string[];
  min: number;
  max: number;
}

/**
 * The data of a shaped series as ECharts wants it: candlestick [t, open, close, low, high], boxplot
 * [t, min, q1, median, q3, max], a range band (custom) [t, low, high]. Points without a value are left out.
 */
function shapeData(type: string, data: unknown): unknown {
  if (!Array.isArray(data) || !["candlestick", "boxplot", "custom"].includes(type)) return data;
  const out: unknown[] = [];
  for (const p of data) {
    // A custom series with its own renderItem may get plain values: [t, y] as for a line.
    if (type === "custom" && Array.isArray(p)) {
      out.push(p);
      continue;
    }
    if (!isObject(p) || !Array.isArray(p.y)) continue;
    const y = p.y as number[];
    out.push(type === "candlestick" ? [p.x, y[0], y[3], y[2], y[1]] : [p.x, ...y]);
  }
  return out;
}

/**
 * A range band for `type: custom` with `group.func: range`: one quad from each [t, low, high] to the next, so the
 * band has gaps where values are missing. Reads the points through the API, so data-only updates keep working.
 */
export function bandRenderItem(params: { dataIndexInside: number; dataInsideLength: number }, api: any): unknown {
  const i = params.dataIndexInside;
  if (i + 1 >= params.dataInsideLength) return null;
  const p = [0, 1, 2].map((d) => api.value(d, i) as number);
  const q = [0, 1, 2].map((d) => api.value(d, i + 1) as number);
  if (![...p, ...q].every(Number.isFinite)) return null;
  const points = [api.coord([p[0], p[1]]), api.coord([q[0], q[1]]), api.coord([q[0], q[2]]), api.coord([p[0], p[2]])];
  return { type: "polygon", shape: { points }, style: { fill: api.visual("color"), opacity: 0.35 } };
}

export function resolveSeries(ctx: BuildContext): { series: unknown[]; pivot?: PivotAxes } {
  // All references below echarts.series: time series, values of items (pie slices) and values inside data.
  const resolved = replaceRefs(
    { series: asArray(ctx.echarts.series) },
    ctx.refs.filter((r) => r.path[0] === "series"),
    (r) => resolveRef(ctx, r),
  );
  const names = seriesNames(ctx.hass, ctx.refs);
  const bySeries = seriesRefs(ctx.refs);
  const locale = ctx.hass.locale?.language ?? ctx.hass.language ?? "en";
  let pivot: PivotAxes | undefined;
  const series = (resolved.series as unknown[]).map((s, i) => {
    if (!isObject(s)) return s;
    const out: Record<string, any> = { ...s };
    out.type ??= "line";
    const r = bySeries.get(i);
    if (r) {
      if (out.name === undefined) out.name = names.get(r);
      if (r.ref.pivot) {
        // Heatmap: [column, row, value]; the columns and rows become the category axes.
        const rows = pivotRows(out.data as [number, number | null][], r.ref.pivot, r.ref.group!.every!, ctx.timeZone, locale, uses12Hour(ctx.hass));
        const columns = rows.reduce<string[]>((a, row) => (row.data.length > a.length ? row.data.map((d) => d.x) : a), []);
        const data: [number, number, number][] = [];
        rows.forEach((row, y) => row.data.forEach((d, x) => d.y !== null && data.push([x, y, d.y])));
        const values = data.map((d) => d[2]);
        pivot = { columns, rows: rows.map((row) => row.name), min: values.length ? minOf(values) : 0, max: values.length ? maxOf(values) : 1 };
        out.data = data;
      } else {
        out.data = shapeData(out.type, out.data);
        // Like HA's own charts: lines without a marker on every point.
        if (out.type === "line") fillPath(out, "showSymbol", false);
        if (out.type === "custom" && out.renderItem === undefined) {
          out.renderItem = bandRenderItem;
          fillPath(out, "encode", { x: 0, y: [1, 2] });
        }
      }
    }
    // Item values (pie slices, gauges): {name, value}, named after the entity.
    if (Array.isArray(out.data)) {
      const items = ctx.refs.filter((x) => x.kind === "scalar" && x.seriesIndex === i);
      if (items.length) {
        out.data = out.data.map((d: unknown, j: number) => {
          const ref = items.find((x) => x.itemIndex === j);
          if (!ref) return d;
          return isObject(d) ? { ...d, name: d.name ?? names.get(ref) } : { name: names.get(ref), value: d };
        });
      }
    }
    return out;
  });
  alignStacks(series, bySeries);
  return { series, pivot };
}

/**
 * Stacked time series on the same timestamps. ECharts stacks a time or value axis point by point by position in the
 * data, not by time: two sensors recorded at different moments (or a bucket one of them lacks) would add up values
 * of different times. Every series of a stack gets every timestamp of the stack: a recorded state holds until the next
 * one (so its value is carried to the timestamps of the others), a missing bucket of a grouped series stays empty.
 */
export function alignStacks(series: unknown[], bySeries: Map<number, FoundRef>): void {
  const stacks = new Map<string, number[]>();
  series.forEach((s, i) => {
    const r = bySeries.get(i);
    if (!isObject(s) || s.stack === undefined || s.stack === null || !r || r.kind !== "series" || r.xRef || r.ref.pivot) return;
    if (!Array.isArray(s.data) || !s.data.every((p) => Array.isArray(p) && p.length === 2)) return;
    const key = `${String(s.stack)}|${Number(s.xAxisIndex ?? 0)}|${Number(s.yAxisIndex ?? 0)}`;
    stacks.set(key, [...(stacks.get(key) ?? []), i]);
  });
  for (const members of stacks.values()) {
    if (members.length < 2) continue;
    const times = [...new Set(members.flatMap((i) => ((series[i] as Record<string, any>).data as Point[]).map((p) => p[0])))].sort((a, b) => a - b);
    for (const i of members) {
      const s = series[i] as Record<string, any>;
      const own = new Map((s.data as Point[]).map((p) => [p[0], p[1]]));
      // Every timestamp once already (duplicates count as missing ones).
      if (own.size === times.length && (s.data as Point[]).length === times.length) continue;
      const group = bySeries.get(i)!.ref.group;
      // Statistics are values per period, not states: a period without one stays empty.
      const held = (!group?.every || group.func === "raw") && bySeries.get(i)!.ref.source !== "statistics";
      // Before its first point a series has no state to hold.
      const first = (s.data as Point[])[0]?.[0] ?? Infinity;
      let last: number | null = null;
      s.data = times.map((t) => {
        if (own.has(t)) last = own.get(t)!;
        else if (!held || t < first) return [t, null];
        return [t, last];
      });
    }
  }
}

/** Default names per reference (series and items): the entity name, with area and device where two would be the same. */
export function seriesNames(hass: HomeAssistant, refs: FoundRef[]): Map<FoundRef, string> {
  const named = refs.filter((r) => r.kind === "series" || r.kind === "scalar");
  const names = new Map<FoundRef, string>();
  for (const r of named) names.set(r, friendlyName(hass, r));
  const counts = new Map<string, number>();
  for (const n of names.values()) counts.set(n, (counts.get(n) ?? 0) + 1);
  for (const r of named) if ((counts.get(names.get(r)!) ?? 0) > 1) names.set(r, contextName(hass, r));
  return names;
}

/**
 * Labels for series grouped into days, weeks or months: one under the middle of each bucket (where its column
 * stands), with the date; the ticks mark the bucket borders. ECharts' own time ticks would sit on the borders, so
 * each label would stand between two columns. Only when the span consists of whole buckets.
 */
export function bucketLabels(ctx: Pick<BuildContext, "refs" | "range" | "timeZone">): { starts: number[]; middles: number[]; bucket: number } | undefined {
  const bucket = dayBucket(ctx.refs);
  const every = ctx.refs.find(isTimeSeries)?.ref.group?.every;
  if (!bucket || !every || !ctx.range) return undefined;
  const buckets = makeBucketer(every, ctx.timeZone);
  if (buckets.start(ctx.range.start) !== ctx.range.start) return undefined;
  const starts = [ctx.range.start];
  while (starts[starts.length - 1] < ctx.range.end && starts.length <= 400) starts.push(buckets.next(starts[starts.length - 1]));
  if (starts[starts.length - 1] !== ctx.range.end) return undefined;
  const middles = starts.slice(0, -1).map((t, i) => (t + starts[i + 1]) / 2);
  return { starts, middles, bucket };
}

/** "21.5 °C" for a reference, the number alone without one; arrays (ranges, candles) value by value. */
function valueText(hass: HomeAssistant, r: FoundRef | undefined, value: unknown, axis = false): string {
  if (Array.isArray(value)) return value.map((v) => valueText(hass, r, v, axis)).join(" – ");
  if (typeof value !== "number") return value === null || value === undefined || value === "-" ? "–" : String(value);
  // A combined reference (several entities) formats like its first entity, as its unit does.
  return r ? formatValue(hass, value, r.ref.entities[0], r.ref.attribute, axis) : formatNumber(hass, value, undefined, axis);
}

/**
 * Labels ECharts would print as raw numbers (21.4666667, 1795305600000), in the HA format instead: value labels of
 * bars, lines and points (label.show) and the labels of markLines and markPoints get the number with the entity's
 * precision, without the unit (the axis and the tooltip have it); a vertical markLine on the time axis gets its time
 * like the axis labels. A gauge's value gets its unit, as a gauge has no axis to name it.
 */
function fillLabels(ctx: BuildContext, series: unknown[], bySeries: Map<number, FoundRef>, locale: string): void {
  const { hass } = ctx;
  const number = (r: FoundRef | undefined, v: unknown): string =>
    typeof v === "number" ? formatNumber(hass, v, r ? precisionOf(hass, r.ref.entities[0]) : undefined) : v === null || v === undefined ? "" : String(v);
  const length = ctx.range ? ctx.range.end - ctx.range.start : 86_400_000;
  const time = (v: number) => formatAxisTime(locale, ctx.timeZone, v, length, uses12Hour(hass));
  series.forEach((s, i) => {
    if (!isObject(s)) return;
    const r = bySeries.get(i);
    const items = ctx.refs.filter((x) => x.kind === "scalar" && x.seriesIndex === i);
    // Heatmap cells have their own labels; points of x and y are [x, y, t].
    if ((!r && !items.length) || r?.ref.pivot || r?.xRef) return;
    const refAt = (dataIndex: unknown) => r ?? items.find((x) => x.itemIndex === dataIndex) ?? items[0];
    const type = seriesType(s);
    if (type === "gauge") {
      const units = new Set(items.map((x) => unitOf(hass.states[x.ref.entities[0]], x.ref.attribute)));
      const shared = units.size === 1 ? items[0] : undefined;
      // The unit smaller than the number, so the value stays inside the dial's scale.
      const unit = shared ? unitOf(hass.states[shared.ref.entities[0]], shared.ref.attribute) : undefined;
      if (s.detail?.formatter === undefined && unit) fillPath(s, "detail.rich.unit", { fontSize: 16, padding: [0, 0, 0, 2] });
      fillPath(s, "detail.formatter", (v: unknown) => (unit && typeof v === "number" ? `${number(shared, v)}{unit|${unit}}` : valueText(hass, shared, v)));
      return;
    }
    if (!POINT_TYPES.includes(type)) return;
    if (isObject(s.label)) {
      fillPath(s, "label.formatter", (p: { value?: unknown; dataIndex?: number }) => number(refAt(p?.dataIndex), Array.isArray(p?.value) ? p.value[1] : p?.value));
    }
    if (r && isObject(s.markLine)) {
      fillPath(s, "markLine.label.formatter", (p: { value?: unknown; data?: Record<string, unknown> }) => {
        const vertical = isObject(p?.data) && p.data.xAxis !== undefined && p.data.yAxis === undefined;
        return vertical && typeof p.value === "number" && ctx.range ? time(p.value) : number(r, p?.value);
      });
    }
    if (r && isObject(s.markPoint)) fillPath(s, "markPoint.label.formatter", (p: { value?: unknown }) => number(r, p?.value));
  });
}

/** What each value of a shaped point is, in the order of its data: candlestick [open, close, low, high], boxplot. */
const SHAPE_LABELS: Record<string, TextKey[]> = {
  candlestick: ["tooltip.first", "tooltip.last", "tooltip.min", "tooltip.max"],
  boxplot: ["tooltip.min", "tooltip.q1", "tooltip.median", "tooltip.q3", "tooltip.max"],
};

/** A shaped point as one line per value, "label<tab>value": the tooltip shows them as rows below the series name. */
function shapeText(hass: HomeAssistant, r: FoundRef | undefined, value: unknown[], labels: TextKey[]): string {
  return labels.map((key, i) => `${localize(hass, key)}\t${valueText(hass, r, value[i])}`).join("\n");
}

/**
 * Room right of the plot for the labels at the end of horizontal markLines ("Now", "Setpoint"), which ECharts does
 * not keep any for: about 7 px per character of the longest (a value without a formatter counts as 6).
 */
function markLineRoom(list: Record<string, any>[]): number {
  let chars = 0;
  for (const s of list) {
    const ml = s.markLine;
    if (!isObject(ml) || ml.label?.show === false || (ml.label?.position ?? "end") !== "end") continue;
    for (const d of asArray(ml.data)) {
      // Horizontal lines: at a value of the y axis or at the series' average, min or max.
      if (!isObject(d) || (d.yAxis === undefined && d.type === undefined) || d.label?.show === false) continue;
      const f = d.label?.formatter ?? ml.label?.formatter;
      chars = Math.max(chars, typeof f === "string" ? f.replace(/\{[^}]*\}/g, "000000").length : 6);
    }
  }
  return chars ? chars * 7 + 10 : 0;
}

export function buildOptions(ctx: BuildContext): Record<string, any> {
  const { hass } = ctx;
  const user = replaceRefs(ctx.echarts, ctx.refs, (r) => resolveRef(ctx, r));
  const { series, pivot } = resolveSeries(ctx);
  user.series = series;
  const list = series.filter(isObject);
  const bySeries = seriesRefs(ctx.refs);
  const hasTimeSeries = ctx.refs.some(isTimeSeries);
  const cartesian = list.some((s) => CARTESIAN.includes(seriesType(s)) && (s.coordinateSystem ?? "cartesian2d") === "cartesian2d");
  const items = list.some((s) => ITEM_TYPES.includes(seriesType(s)));
  const locale = hass.locale?.language ?? hass.language ?? "en";

  // Like HA's own charts: values appear directly, no draw-in animation.
  fillPath(user, "animation", false);
  // ECharts 6 puts a title 15 px below the top; in a card it sits right below the card's edge, like HA's own titles.
  for (const t of asArray(user.title).filter(isObject)) {
    if (t.bottom === undefined) fillPath(t, "top", 0);
    // Like Apex: 15 px from the card's left edge (ECharts adds its 5 px padding).
    if (t.right === undefined) fillPath(t, "left", 10);
  }
  fillPath(user, "tooltip.trigger", hasTimeSeries ? "axis" : "item");

  // Values in tooltips: number format, precision and unit of the series' entity (of the item's for pie slices).
  series.forEach((s, i) => {
    if (!isObject(s)) return;
    const r = bySeries.get(i);
    const itemRefs = ctx.refs.filter((x) => x.kind === "scalar" && x.seriesIndex === i);
    if (!r && !itemRefs.length) {
      // Values deeper in the series (radar points, treemap tiles, sankey links): with the unit and precision of
      // their entities when they share a unit, else as a plain number.
      // Only values in its data: a markLine or gauge max with an entity of its own does not set the unit of the values.
      const deep = ctx.refs.filter((x) => x.kind === "number" && x.path[0] === "series" && x.path[1] === i && x.path[2] === "data");
      if (!deep.length) return;
      const units = new Set(deep.map((x) => unitOf(hass.states[x.ref.entities[0]], x.ref.attribute)));
      const shared = units.size === 1 ? deep[0] : undefined;
      fillPath(s, "tooltip.valueFormatter", (value: unknown) => valueText(hass, shared, value));
      return;
    }
    // Heatmap cells get their own (below): their value is [column, row, value].
    if (r?.ref.pivot) return;
    // Points of x and y: the time they belong to, then both values with their units.
    if (r?.xRef) {
      fillPath(s, "tooltip.formatter", (p: { value?: unknown; marker?: unknown; seriesName?: unknown }) =>
        pairTooltip(hass, r, p, locale, ctx.timeZone),
      );
      fillPath(s, "tooltip.padding", 0);
      return;
    }
    const labels = SHAPE_LABELS[seriesType(s)];
    fillPath(s, "tooltip.valueFormatter", (value: unknown, dataIndex?: number) => {
      const ref = r ?? itemRefs.find((x) => x.itemIndex === dataIndex) ?? itemRefs[0];
      return labels && Array.isArray(value) && value.length === labels.length ? shapeText(hass, ref, value, labels) : valueText(hass, ref, value);
    });
  });

  fillLabels(ctx, series, bySeries, locale);

  // MarkLine labels ("Now", "Setpoint") in the text color: ECharts' own is dark text with a white outline, which
  // blurs on a dark card (it only adds the outline when no color is set).
  for (const s of list) if (isObject(s.markLine)) fillPath(s, "markLine.label.color", "var(--primary-text-color, #212121)");

  // Several needles on one gauge: ECharts puts every name and value in the same spot; they go side by side below.
  for (const s of list) {
    if (seriesType(s) !== "gauge" || !Array.isArray(s.data) || s.data.length < 2) continue;
    const n = s.data.length;
    s.data = s.data.map((d: unknown, k: number) => {
      const item = isObject(d) ? d : { value: d };
      const x = `${Math.round(-70 + (140 * k) / (n - 1))}%`;
      // What the series sets for all its needles stays: an item setting of its own would win over it.
      const layout: [string, string, unknown][] = [
        ["title", "offsetCenter", [x, "75%"]],
        ["title", "fontSize", 11],
        ["detail", "offsetCenter", [x, "100%"]],
        ["detail", "fontSize", 16],
      ];
      for (const [part, key, value] of layout) if (s[part]?.[key] === undefined) fillPath(item, `${part}.${key}`, value);
      return item;
    });
  }

  // The x axes showing time series (more than one with a chart of several grids).
  let timeAxes: number[] = [];
  if (cartesian) {
    if (user.xAxis === undefined) user.xAxis = {};
    if (user.yAxis === undefined) user.yAxis = {};
    const x = asArray(user.xAxis).filter(isObject)[0];
    const y = asArray(user.yAxis).filter(isObject)[0];
    if (pivot && x && y) {
      fillPath(x, "type", "category");
      fillPath(x, "data", pivot.columns);
      fillPath(y, "type", "category");
      fillPath(y, "data", pivot.rows);
      // Cells, not lines: no split lines (they would show through where the running row has no cells yet).
      fillPath(x, "splitLine.show", false);
      fillPath(y, "splitLine.show", false);
    } else if (hasTimeSeries && x) {
      fillPath(x, "type", "time");
    } else if (x) {
      // Points of x and y: a value axis that fits the x values, labeled with their unit.
      const xRef = ctx.refs.find((r) => r.kind === "x");
      if (xRef) {
        fillPath(x, "type", "value");
        fillPath(x, "scale", true);
        fillPath(x, "axisLabel.formatter", (v: number) => valueText(hass, xRef, v, true));
      }
    }
    timeAxes = fillTimeAxes(ctx, user, list, locale);
    fillValueAxes(user, ctx.refs, hass);
  }

  // A legend once there is more than one thing to tell apart.
  const named = items ? list.reduce((n, s) => n + (Array.isArray(s.data) ? s.data.length : 0), 0) : list.filter((s) => s.name !== undefined).length;
  const legend = user.legend === undefined && (items || named > 1) && !pivot;
  if (legend) user.legend = { type: "scroll", bottom: 0 };
  const toolbox = !!(ctx.zoom && hasTimeSeries);
  if (cartesian && user.grid === undefined) {
    const title = asArray(user.title).some((t: any) => t?.text);
    user.grid = {
      left: 10,
      right: Math.max(15, markLineRoom(list)),
      top: title ? 40 : toolbox ? 36 : 16,
      bottom: user.legend !== undefined && user.legend?.show !== false ? 36 : 8,
      outerBoundsMode: "same",
      outerBoundsContain: "axisLabel",
    };
  }
  if (legend && items) {
    // Room for the legend below the pie.
    for (const s of list) if (seriesType(s) === "pie") fillPath(s, "center", ["50%", "45%"]), fillPath(s, "radius", "65%");
  }

  if (pivot) {
    const s = list.find((x) => seriesType(x) === "heatmap");
    const r = s && bySeries.get(series.indexOf(s));
    // One color for all cells, shaded by value from the card background (low) to the series color (high).
    fillPath(user, "visualMap", {
      show: false,
      min: pivot.min,
      max: pivot.max === pivot.min ? pivot.min + 1 : pivot.max,
      inRange: { color: ["var(--card-background-color)", s?.itemStyle?.color ?? s?.color ?? "var(--primary-color)"] },
    });
    if (s) {
      // Numbers in the cells only while they fit (a day of hours has 24 columns), without the unit (the tooltip has it).
      fillPath(s, "label.show", pivot.columns.length <= 12);
      fillPath(s, "label.formatter", (p: { value?: unknown[] }) => {
        const v = p?.value?.[2];
        return typeof v === "number" ? formatNumber(hass, v, r ? precisionOf(hass, r.ref.ha_entity) : undefined) : "";
      });
      // Gaps between the cells in the card color.
      fillPath(s, "itemStyle.borderColor", "var(--card-background-color)");
      fillPath(s, "itemStyle.borderWidth", 2);
      // The heatmap's tooltip value is [column, row, value]: the value alone.
      fillPath(s, "tooltip.valueFormatter", (value: unknown) => valueText(hass, r, Array.isArray(value) ? value[2] : value));
    }
  }

  if (hasTimeSeries && user.tooltip?.trigger === "axis" && user.tooltip.formatter === undefined) {
    // Like Apex: the time in a header strip, then each series with its name and its value in bold.
    const x = asArray(user.xAxis).filter(isObject)[0];
    const header = x?.axisPointer?.label?.formatter;
    fillPath(user, "tooltip.padding", 0);
    const live = ctx.live;
    user.tooltip.formatter = (params: unknown) => axisTooltip(params, live?.series() ?? series, header, live, timeAxes);
  }
  if (timeAxes.length > 1) {
    // Grids below each other over the same time: the pointer and the tooltip move through all of them together.
    if (user.axisPointer?.link === undefined) fillPath(user, "axisPointer.link", [{ xAxisIndex: timeAxes }]);
    // The pointer follows the mouse in the other grids too: snapping to their few points (state changes) would move
    // it, and through the link the whole chart, far from where the mouse is.
    const xs = asArray(user.xAxis);
    for (const a of timeAxes.slice(1)) if (isObject(xs[a])) fillPath(xs[a], "axisPointer.snap", false);
  }
  if (timeAxes.length && asArray(user.yAxis).some((y) => isObject(y) && y.type === "category")) {
    // A category y axis (rows of states) would take the axis tooltip over: it follows time on x instead.
    if (isObject(user.tooltip)) fillPath(user.tooltip, "axisPointer.axis", "x");
  }

  if (toolbox) {
    // The window is the card's: it moves with rolling spans and loads data while zooming (see BuildContext.extent).
    for (const z of asArray(user.dataZoom).filter(isObject)) {
      // Several grids over time zoom together.
      if (z.yAxisIndex === undefined && z.xAxisIndex === undefined && timeAxes.length > 1) z.xAxisIndex = timeAxes;
      if (z.yAxisIndex !== undefined || !asArray(z.xAxisIndex ?? 0).includes(0) || !ctx.range) continue;
      delete z.start;
      delete z.end;
      z.startValue = ctx.range.start;
      z.endValue = ctx.range.end;
      // ECharts' default (filter) drops the points outside the window, so a line of a sensor that reports rarely
      // would only start at its first point inside the window. The data around the window stays drawn instead.
      fillPath(z, "filterMode", "none");
    }
    // Zoom in and out are the card's own buttons (ECharts has none): a magnifier with a plus or minus.
    const magnifier = "path://M3,10A7,7 0 1,1 17,10A7,7 0 1,1 3,10Z M15,15L21,21 M7,10H13";
    const button = (title: string, icon: string, factor: number) => ({ show: true, title, icon, onclick: () => ctx.zoomBy?.(factor) });
    fillPath(user, "toolbox", {
      right: 8,
      top: 0,
      feature: {
        dataZoom: { yAxisIndex: "none" },
        myZoomIn: button(localize(hass, "toolbox.zoom_in"), `${magnifier} M10,7V13`, 0.5),
        myZoomOut: button(localize(hass, "toolbox.zoom_out"), magnifier, 2),
        restore: {},
        saveAsImage: {},
      },
    });
  }

  // The points of time series are the card's own numbers, without var(): they are left out of the walk, which would
  // otherwise copy every point on every render.
  const points = series.map((s, i) => (isObject(s) && bySeries.has(i) ? s.data : undefined));
  user.series = series.map((s, i) => (points[i] === undefined ? s : { ...(s as Record<string, any>), data: undefined }));
  const out = resolveCssVars(user, ctx.el) as Record<string, any>;
  points.forEach((data, i) => {
    if (data !== undefined) out.series[i].data = data;
  });
  return out;
}

/**
 * The tooltip of a point of x and y, laid out like the axis tooltip: the time it belongs to (the date alone for
 * points of a day or more) in the header strip, then the x value under its entity's name and the series value.
 */
export function pairTooltip(
  hass: HomeAssistant,
  r: FoundRef,
  p: { value?: unknown; marker?: unknown; seriesName?: unknown },
  locale: string,
  timeZone: string,
): string {
  const v = Array.isArray(p.value) ? p.value : [];
  const [x, y, t] = v as [number, number, number];
  const every = r.ref.group?.func !== "raw" ? r.ref.group?.every : undefined;
  const d = every ? parseCalendarDuration(every) : undefined;
  const daily = !!d && (d.months > 0 || d.ms >= 86_400_000);
  const title =
    typeof t !== "number"
      ? ""
      : daily
        ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(t)
        : formatTooltipTime(locale, timeZone, t, uses12Hour(hass));
  const row = (marker: string, name: unknown, text: unknown) =>
    `<div style="display:flex;align-items:center;gap:2px;margin-top:4px">${marker}<span>${escapeHtml(name)}:</span>&nbsp;<b>${escapeHtml(text)}</b></div>`;
  const xRef = r.xRef!;
  const rows = [row("", friendlyName(hass, xRef), valueText(hass, xRef, x)), row(typeof p.marker === "string" ? p.marker : "", p.seriesName, valueText(hass, r, y))];
  return (
    `<div style="padding:5px 10px;font-size:12px;background:color-mix(in srgb, var(--primary-text-color) 8%, transparent);border-bottom:1px solid var(--divider-color)">${escapeHtml(title)}</div>` +
    `<div style="padding:2px 10px 7px;font-size:12px">${rows.join("")}</div>`
  );
}

/** Escapes text for the HTML of the card's own tooltip (entity names and units can contain anything). */
export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Series types whose points are [t, y]: the tooltip finds their value at any time. */
const POINT_TYPES = ["line", "bar", "scatter", "effectScatter", "pictorialBar"];

/**
 * The value of [t, y] points nearest to `time`; none before the first point or after the last one (by more than the
 * distance to the next point).
 */
export function nearestValue(data: unknown, time: number, step?: unknown): unknown {
  if (!Array.isArray(data) || !data.length) return undefined;
  const x = (k: number) => (Array.isArray(data[k]) ? Number(data[k][0]) : NaN);
  let lo = 0;
  let hi = data.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x(mid) < time) lo = mid + 1;
    else hi = mid;
  }
  // A step line shows what it draws there: step end holds a value until the next point, step start (true) shows the
  // next value from the previous point on.
  if ((step === "end" || step === "start" || step === true) && time < x(0)) return undefined;
  if (step === "end" && x(lo) > time) return data[lo - 1][1];
  // Past the last point a step end line ends like any other: after more than the gap before it.
  const n = data.length - 1;
  if (step === "end" && time > x(n) && n > 0 && time - x(n) > x(n) - x(n - 1)) return undefined;
  if ((step === "start" || step === true) && x(lo) < time) return undefined;
  if (step === "end" || step === "start" || step === true) return data[lo][1];
  const k = lo > 0 && Math.abs(x(lo - 1) - time) <= Math.abs(x(lo) - time) ? lo - 1 : lo;
  const gap = data.length > 1 ? Math.abs(x(Math.min(k + 1, data.length - 1)) - x(Math.max(k - 1, 0))) : 0;
  if (!(Math.abs(x(k) - time) <= gap)) return undefined;
  return data[k][1];
}

const isEmpty = (raw: unknown) => raw === null || raw === undefined || raw === "-" || (Array.isArray(raw) && raw.every((x) => x === null || x === undefined));

/**
 * The tooltip of time series, laid out like Apex's: the time in a header strip set off by its background and a
 * divider, below it a row per series with the series marker, the name and the value in bold (formatted by the
 * series' tooltip.valueFormatter). ECharts only reports series with a point at exactly the hovered time, which
 * history with its own timestamps per entity rarely has; with the live chart, [t, y] series show their nearest
 * value too, like Apex. Series without a value there are left out.
 */
export function axisTooltip(params: unknown, series: unknown[], header?: unknown, live?: LiveChart, timeAxes: number[] = [0]): string {
  const list = (Array.isArray(params) ? params : [params]).filter(isObject);
  if (!list.length) return "";
  // The time of the first time axis: an entry of another grid carries its own data point's time.
  const at = list.find((p) => p.axisDim === "x" && Number(p.axisIndex ?? 0) === timeAxes[0]) ?? list[0];
  const time = at.axisValue;
  const title = typeof header === "function" ? header({ value: time }) : (at.axisValueLabel ?? time);
  const reported = new Map(list.map((p) => [p.seriesIndex, p]));
  const row = (marker: string, name: unknown, text: unknown) =>
    `<div style="display:flex;align-items:center;gap:2px;margin-top:4px">${marker}<span>${escapeHtml(name)}:</span>&nbsp;<b>${escapeHtml(text)}</b></div>`;
  const rows: string[] = [];
  const indices = live ? series.map((_, i) => i) : list.map((p) => p.seriesIndex as number);
  for (const i of indices) {
    const s = series[i] as Record<string, any> | undefined;
    const p = reported.get(i);
    let raw: unknown;
    let marker = typeof p?.marker === "string" ? p.marker : "";
    if (p) {
      const v = p.value;
      raw = Array.isArray(v) ? (v.length > 2 ? v.slice(1) : v[1]) : v;
    } else if (live && isObject(s) && POINT_TYPES.includes(seriesType(s)) && timeAxes.includes(Number(s.xAxisIndex ?? 0)) && s.tooltip?.show !== false && live.shown(s.name)) {
      raw = nearestValue(s.data, Number(time), s.step);
      const color = live.color(i);
      if (typeof color === "string") marker = `<span style="display:inline-block;margin-right:4px;border-radius:10px;width:10px;height:10px;background-color:${escapeHtml(color)};"></span>`;
    } else continue;
    if (isEmpty(raw)) continue;
    const format = s?.tooltip?.valueFormatter;
    const text = typeof format === "function" ? format(raw, p?.dataIndex) : Array.isArray(raw) ? raw.join(" – ") : raw;
    const lines = String(text).split("\n");
    if (lines.length > 1 && lines.every((l) => l.includes("\t"))) {
      // A shaped point (candle, box): the series name, then a labelled row per value.
      rows.push(`<div style="display:flex;align-items:center;gap:2px;margin-top:4px">${marker}<span>${escapeHtml(p?.seriesName ?? s?.name)}</span></div>`);
      for (const line of lines) {
        const [label, value] = line.split("\t");
        rows.push(`<div style="margin-left:14px">${escapeHtml(label)}:&nbsp;<b>${escapeHtml(value)}</b></div>`);
      }
    } else rows.push(row(marker, p?.seriesName ?? s?.name, lines.length > 1 ? lines.join(" ") : text));
  }
  return (
    `<div style="padding:5px 10px;font-size:12px;background:color-mix(in srgb, var(--primary-text-color) 8%, transparent);border-bottom:1px solid var(--divider-color)">${escapeHtml(title)}</div>` +
    `<div style="padding:2px 10px 7px;font-size:12px">${rows.join("")}</div>`
  );
}

/**
 * Every x axis with time series gets the span, labels and tooltip time of the card: the first one as soon as the chart
 * has time series, every further one (a chart of several grids) when series with time series are drawn on it. Each
 * axis labels its own buckets (days on one grid, hours on another). Returns the indices of the time axes.
 */
function fillTimeAxes(ctx: BuildContext, user: Record<string, any>, list: Record<string, any>[], locale: string): number[] {
  if (!ctx.refs.some(isTimeSeries)) return [];
  const series = asArray(user.series);
  const axisOf = (r: FoundRef) => Number((series[r.seriesIndex!] as Record<string, any> | undefined)?.xAxisIndex ?? 0);
  const out: number[] = [];
  asArray(user.xAxis).forEach((x, a) => {
    if (!isObject(x)) return;
    const own = ctx.refs.filter((r) => isTimeSeries(r) && axisOf(r) === a);
    if (a > 0) {
      if (!own.length && !list.some((s) => Number(s.xAxisIndex ?? 0) === a && x.type === "time")) return;
      fillPath(x, "type", "time");
    }
    if (x.type !== "time") return;
    // The buckets of the series on this axis; the first axis falls back to all (series on axes the user set up).
    const refs = own.length ? ctx.refs.filter((r) => !isTimeSeries(r) || axisOf(r) === a) : ctx.refs;
    fillTimeAxis({ ...ctx, refs }, x, locale);
    out.push(a);
  });
  return out;
}

/** Ticks closer to an end of the time axis than this share of the span get no label. */
const EDGE_LABEL_GAP = 0.08;

/** The time axis: the span (or the zoom extent), labels and the tooltip's time in the HA language and time zone. */
function fillTimeAxis(ctx: BuildContext, x: Record<string, any>, locale: string): void {
  const range = ctx.extent ?? ctx.range;
  const ownEdgeLabels = x.axisLabel?.showMinLabel === undefined && x.axisLabel?.showMaxLabel === undefined;
  // Labels the card places itself (customValues) are all inside the axis: ECharts would hide the first and last of
  // them with showMinLabel/showMaxLabel off.
  const showEdgeLabels = () => {
    if (!ownEdgeLabels) return;
    x.axisLabel.showMinLabel = true;
    x.axisLabel.showMaxLabel = true;
  };
  if (range && x.min === undefined && x.max === undefined) {
    // The axis shows the span, not whatever the data happens to cover (gaps at the start stay visible).
    x.min = range.start;
    x.max = range.end;
    // Exactly the span: ECharts 6 would widen it so bars at the edges fit whole (containShape), which leaves the
    // lines short of the edges. Edge bars are cut off at the border instead.
    fillPath(x, "containShape", false);
    // No labels at the very start and end: they would be the odd times of the span's edges (16:15), and ECharts
    // keeps room for half a label beyond the edge even when it hides one for overlapping.
    fillPath(x, "axisLabel.showMinLabel", false);
    fillPath(x, "axisLabel.showMaxLabel", false);
  }
  const tz = ctx.timeZone;
  const labels = ctx.range && !x.axisLabel?.formatter && !x.axisLabel?.customValues ? bucketLabels(ctx) : undefined;
  if (labels) {
    const months = labels.bucket >= 28 * 86_400_000;
    const fmt = new Intl.DateTimeFormat(locale, months ? { month: "short", year: "numeric", timeZone: tz } : { day: "numeric", month: "short", timeZone: tz });
    const tip = new Intl.DateTimeFormat(locale, months ? { month: "long", year: "numeric", timeZone: tz } : { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: tz });
    fillPath(x, "axisLabel.customValues", labels.middles);
    fillPath(x, "axisTick.customValues", labels.starts);
    showEdgeLabels();
    fillPath(x, "axisLabel.formatter", (v: number) => fmt.format(v));
    // Labels that would touch are left out.
    fillPath(x, "axisLabel.hideOverlap", true);
    fillPath(x, "splitLine.show", false);
    // The day the bucket starts: half a bucket back would be the day before for a 23-hour day.
    fillPath(x, "axisPointer.label.formatter", (p: { value: number }) => tip.format(labels.starts.filter((t) => t <= p.value).pop() ?? p.value - labels.bucket / 2));
    return;
  }
  // Like HA: times on short spans, dates at midnight and on long spans; in the HA time zone and 12/24 h setting.
  const length = ctx.range ? ctx.range.end - ctx.range.start : 86_400_000;
  const hour12 = uses12Hour(ctx.hass);
  // No text for ticks right at the ends of the axis: ECharts keeps room for their labels beyond the edge before it
  // hides them for overlapping, which leaves a wide margin. The update sends this formatter along as the span moves.
  const edge = length * EDGE_LABEL_GAP;
  const lo = typeof x.min === "number" ? x.min : undefined;
  const hi = typeof x.max === "number" ? x.max : undefined;
  const atEdge = (v: number) => (lo !== undefined && v >= lo && v - lo < edge) || (hi !== undefined && v <= hi && hi - v < edge);
  // Spans over 2 days are labeled with dates (formatAxisTime): ticks of whole days, or ECharts' ticks of hours would
  // repeat each date.
  const own = x.axisLabel?.formatter === undefined && x.axisLabel?.customValues === undefined && x.interval === undefined;
  if (own && length > 2 * 86_400_000) fillPath(x, "minInterval", 86_400_000);
  // ECharts puts its ticks at full hours and midnights of the browser's zone. When HA shows another zone, the card
  // places them itself, at full hours and midnights of the HA zone.
  const ticks = own && range && zoneDiffers(tz, range) ? zoneTicks(range, length, tz, (ctx.el as HTMLElement).clientWidth) : undefined;
  if (ticks) {
    fillPath(x, "axisLabel.customValues", ticks);
    fillPath(x, "axisTick.customValues", ticks);
    showEdgeLabels();
  }
  fillPath(x, "axisLabel.formatter", (v: number) => (atEdge(v) ? "" : formatAxisTime(locale, tz, v, length, hour12)));
  fillPath(x, "axisLabel.hideOverlap", true);
  fillPath(x, "axisPointer.label.formatter", (p: { value: number }) => formatTooltipTime(locale, tz, p.value, hour12));
}

/** The HA zone has another offset than the browser's somewhere in the range. */
function zoneDiffers(tz: string, range: { start: number; end: number }): boolean {
  if (tz === browserTimeZone()) return false;
  const browser = (t: number) => -new Date(t).getTimezoneOffset() * 60_000;
  return tzOffset(range.start, tz) !== browser(range.start) || tzOffset(range.end, tz) !== browser(range.end);
}

const HOUR = 3_600_000;
/** Steps of the card's own ticks: hours, days, weeks (from Monday) and months, as ECharts picks them. */
const TICK_STEPS: { ms: number; hours?: number; days?: number; months?: number }[] = [
  ...[1, 2, 3, 6, 12].map((hours) => ({ ms: hours * HOUR, hours })),
  ...[1, 2, 7, 14].map((days) => ({ ms: days * 24 * HOUR, days })),
  ...[1, 3, 6, 12].map((months) => ({ ms: months * 30.44 * 24 * HOUR, months })),
];

/** Ticks at full hours, midnights, Mondays or the 1st in the zone, about one per 80 px. */
export function zoneTicks(range: { start: number; end: number }, length: number, tz: string, width = 0): number[] {
  const most = Math.max(2, Math.floor((width || 400) / 80));
  // Spans over 2 days are labeled with dates (formatAxisTime): whole days at least, or dates would repeat.
  const step = TICK_STEPS.find((s) => length / s.ms <= most && (length <= 2 * 24 * HOUR || s.ms >= 24 * HOUR)) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const out: number[] = [];
  if (step.hours) {
    // Every full hour of the zone whose hour is a multiple of the step (zones with half-hour offsets included).
    for (let t = startOf(range.start, "hour", tz); t <= range.end; t += HOUR) {
      const hour = Math.round((((t + tzOffset(t, tz)) % 86_400_000) + 86_400_000) % 86_400_000 / HOUR);
      if (t >= range.start && hour % step.hours === 0) out.push(t);
    }
  } else if (step.days) {
    for (let t = startOfDays(range.start, step.days, tz); t <= range.end; t = addDays(t, step.days, tz)) if (t >= range.start) out.push(t);
  } else {
    const n = step.months!;
    for (let t = startOf(range.start, "month", tz); t <= range.end; t = addDuration(t, { months: 1, ms: 0 }, tz)) {
      const month = new Date(t + 15 * 86_400_000).getUTCMonth();
      if (t >= range.start && month % n === 0) out.push(t);
    }
  }
  return out;
}

/**
 * Value axes: HA number format with unit, from the references of the series on the axis (yAxisIndex): their time
 * series, or the values of their items (bars of a category axis); several units on one axis give the plain number.
 * The axis fits the data (scale), except under bars, which start at zero.
 */
function fillValueAxes(user: Record<string, any>, allRefs: FoundRef[], hass: HomeAssistant): void {
  const axes = asArray(user.yAxis);
  const series = asArray(user.series);
  axes.forEach((axis, a) => {
    if (!isObject(axis) || (axis.type ?? "value") !== "value") return;
    const onAxis = series
      .map((s, i) => [s, i] as const)
      .filter(([s]) => isObject(s) && CARTESIAN.includes(seriesType(s)) && ((s as any).yAxisIndex ?? 0) === a);
    const refs = onAxis.flatMap(([, i]) => allRefs.filter((r) => (r.kind === "series" || r.kind === "scalar") && r.seriesIndex === i));
    const units = new Set(refs.map((r) => unitOf(hass.states[r.ref.ha_entity], r.ref.attribute) ?? ""));
    const shared = units.size === 1 ? refs[0] : undefined;
    fillPath(axis, "axisLabel.formatter", (v: number) => valueText(hass, shared, v, true));
    if (!onAxis.some(([s]) => seriesType(s) === "bar")) fillPath(axis, "scale", true);
  });
}

/**
 * The part of the options a data update sends (merged into the chart): the series data, the x range (rolling spans
 * move, labels of grouped days with them) and the zoom window.
 */
export function dataUpdate(options: Record<string, any>): Record<string, any> {
  const series = (Array.isArray(options.series) ? options.series : [options.series]).map((s: any) => (s && typeof s === "object" ? { data: s.data } : {}));
  const update: Record<string, any> = { series };
  const axes: unknown[] = Array.isArray(options.xAxis) ? options.xAxis : options.xAxis === undefined ? [] : [options.xAxis];
  // The first axis as before, and every further time axis (charts of several grids).
  if (axes.length && axes[0] && typeof axes[0] === "object") {
    update.xAxis = axes.map((x, i) => (x && typeof x === "object" && (i === 0 || (x as any).type === "time") ? axisPatch(x as Record<string, any>) : {}));
    while (update.xAxis.length > 1 && !Object.keys(update.xAxis[update.xAxis.length - 1]).length) update.xAxis.pop();
  }
  if (options.dataZoom !== undefined) {
    // Only the windows the card keeps (see buildOptions); a zoom of the user's own stays where it is.
    update.dataZoom = (Array.isArray(options.dataZoom) ? options.dataZoom : [options.dataZoom]).map((z: any) =>
      z?.startValue !== undefined && z?.endValue !== undefined ? { startValue: z.startValue, endValue: z.endValue } : {},
    );
  }
  return update;
}

/** What a data update sends of one time axis: its range, and its labels and ticks as the card fills them. */
function axisPatch(x: Record<string, any>): Record<string, any> {
  const patch: Record<string, any> = { min: x.min, max: x.max };
  // The label formatter knows the span's ends (no text at the edges): it moves along with them.
  // So do the ticks of whole days, which come and go as zooming crosses 2 days.
  // The card's labels and ticks change with the window (bucket labels, ticks in the HA zone, none): they are
  // always sent, null clears what the chart had (a merge would keep it).
  if (typeof x.axisLabel?.formatter === "function") {
    patch.axisLabel = {
      formatter: x.axisLabel.formatter,
      customValues: x.axisLabel.customValues ?? null,
      showMinLabel: x.axisLabel.showMinLabel ?? null,
      showMaxLabel: x.axisLabel.showMaxLabel ?? null,
    };
    patch.axisTick = { customValues: x.axisTick?.customValues ?? null };
    patch.minInterval = x.minInterval ?? 0;
  } else {
    if (x.axisLabel?.customValues) patch.axisLabel = { customValues: x.axisLabel.customValues };
    if (x.axisTick?.customValues) patch.axisTick = { customValues: x.axisTick.customValues };
  }
  return patch;
}
