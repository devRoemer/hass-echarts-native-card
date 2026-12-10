// Finds data references ({ha_entity: …}) inside the echarts block and classifies them by position.

import { checkRef, completeRef, ConfigError, REF_KEY, validateRefFields, type DataRef } from "./config";

/** x: the x values of a series (`data.x`), paired with its values into [x, y] points. */
export type RefKind = "series" | "scalar" | "number" | "text" | "x";

export interface FoundRef {
  /** Path inside `echarts`, e.g. ["series", 0, "data"]. */
  path: (string | number)[];
  kind: RefKind;
  ref: DataRef;
  /** Index in echarts.series for kind series/scalar. */
  seriesIndex?: number;
  /** Index in series[].data for kind scalar (a pie slice, a gauge needle, a bar of a category axis). */
  itemIndex?: number;
  /** A series with x values of its own (`data.x`): its points are [x, y], not [time, y]. */
  xRef?: FoundRef;
}

export const isRef = (v: unknown): v is Record<string, any> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && REF_KEY in v;

export const formatPath = (path: (string | number)[]): string =>
  "echarts" + path.map((p) => (typeof p === "number" ? `[${p}]` : `.${p}`)).join("");

/** Keys from `defaults` that make sense for live values (no history processing). */
const LIVE_DEFAULT_KEYS: (keyof DataRef)[] = ["attribute", "transform", "fill"];

function refFor(path: (string | number)[], raw: Record<string, any>, kind: RefKind, defaults: Partial<DataRef>): DataRef {
  const fields = validateRefFields(formatPath(path), raw, false);
  let applicable = defaults;
  if (kind === "number" || kind === "text") {
    applicable = {};
    for (const key of LIVE_DEFAULT_KEYS) if (defaults[key] !== undefined) (applicable as any)[key] = defaults[key];
  }
  checkRef(formatPath(path), fields, applicable);
  return completeRef(fields, applicable);
}

/** Keys whose value is text (titles, names); a reference there is the formatted state. */
const TEXT_KEYS = ["text", "subtext"];

export function findRefs(echarts: Record<string, any>, defaults: Partial<DataRef>): FoundRef[] {
  const found: FoundRef[] = [];

  const walk = (value: unknown, path: (string | number)[]) => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, [...path, i]));
      return;
    }
    if (typeof value !== "object" || value === null) return;
    if (isRef(value)) {
      const last = path[path.length - 1];
      let kind: RefKind;
      let seriesIndex: number | undefined;
      let itemIndex: number | undefined;
      // An item of series[].data: the reference itself, or the value of an item with its own keys (name, itemStyle).
      const item = path[0] === "series" && path[2] === "data" && typeof path[3] === "number" && (path.length === 4 || (path.length === 5 && last === "value"));
      if (item) {
        kind = "scalar";
        seriesIndex = path[1] as number;
        itemIndex = path[3] as number;
      } else if (path.length === 3 && path[0] === "series" && last === "data") {
        kind = "series";
        seriesIndex = path[1] as number;
      } else if (last === "data") {
        throw new ConfigError(formatPath(path), "time series references are only allowed in echarts.series[].data");
      } else {
        kind = TEXT_KEYS.includes(String(last)) ? "text" : "number";
      }
      // Texts (a label, a title) always show the current state.
      if (kind === "text" && value.reduce !== undefined) {
        throw new ConfigError(`${formatPath(path)}.reduce`, "only applies to numbers (texts show the current state)");
      }
      // Values outside the series (an axis end, a title) show the current state: nothing fetches a span for them.
      if ((kind === "number" || kind === "text") && path[0] !== "series") {
        if (value.reduce !== undefined) {
          throw new ConfigError(`${formatPath(path)}.reduce`, "only applies to values in echarts.series (the others show the current state)");
        }
        if (value.source === "state" || value.source === "service") {
          throw new ConfigError(`${formatPath(path)}.source`, `${value.source} only applies to values in echarts.series`);
        }
      }
      const own: FoundRef = { path, kind, ref: refFor(path, value, kind, defaults), seriesIndex, itemIndex };
      found.push(own);
      if (value.x !== undefined) {
        if (kind !== "series") throw new ConfigError(`${formatPath(path)}.x`, "only applies to echarts.series[].data");
        const xPath = [...path, "x"];
        own.xRef = { path: xPath, kind: "x", ref: refFor(xPath, value.x, "x", defaults), seriesIndex };
        found.push(own.xRef);
      }
      return;
    }
    for (const [key, child] of Object.entries(value)) walk(child, [...path, key]);
  };

  walk(echarts, []);
  return found;
}

/** A time series on the x-axis (not a heatmap pivot, whose columns are categories, nor a series with x values). */
export const isTimeSeries = (r: FoundRef): boolean => r.kind === "series" && !r.ref.pivot && !r.xRef;

/** Series types that draw [x, y] points of a series with x values. */
const PAIR_TYPES = ["scatter", "effectScatter", "line"];

/** Series types whose data points are not [t, y], and the group func that produces their shape. */
const SHAPE_FOR_TYPE: Record<string, string> = { custom: "range", candlestick: "ohlc", boxplot: "box" };
const TYPES_FOR_SHAPE: Record<string, string> = { range: "custom", ohlc: "candlestick", box: "boxplot" };
/** Series types that show values, not a time series: their references go into the data items. */
export const ITEM_TYPES = ["pie", "gauge", "funnel"];

/** The series type, line when not set (the card fills it). */
export const seriesType = (s: unknown): string => (s && typeof s === "object" && typeof (s as any).type === "string" ? (s as any).type : "line");

/** Checks that each time series has the data shape its series type needs (range/ohlc/box groups, heatmap pivot). */
export function checkShapes(echarts: Record<string, any>, refs: FoundRef[]): void {
  // Points of x and y need a value axis, time series a time axis: one chart cannot have both.
  const paired = refs.find((r) => r.xRef);
  if (paired && refs.some(isTimeSeries)) {
    throw new ConfigError(`${formatPath(paired.path)}.x`, "a chart with x values cannot also show time series; give every series an x, or none");
  }
  // A heatmap's axes are its days and hours (categories): a line or bars over time would not be drawn on them.
  const pivoted = refs.filter((r) => r.kind === "series" && r.ref.pivot);
  if (pivoted.length && (pivoted.length > 1 || refs.some((r) => isTimeSeries(r) || r.xRef))) {
    throw new ConfigError(formatPath(pivoted[0].path), "a heatmap is a chart of its own: it cannot share the chart with other time series or heatmaps");
  }
  for (const r of refs) {
    if (r.kind !== "series") continue;
    const series = echarts.series?.[r.seriesIndex!];
    const type = seriesType(series);
    const func = r.ref.group?.func;
    // A custom series with its own renderItem draws whatever it gets: plain values or a band.
    const own = type === "custom" && series?.renderItem !== undefined;
    const shape = own ? undefined : SHAPE_FOR_TYPE[type];
    const path = formatPath(r.path);
    if (r.xRef) {
      if (!PAIR_TYPES.includes(type)) throw new ConfigError(`${path}.x`, `needs series type ${PAIR_TYPES.join(", ")} (points of x and y)`);
      if (r.ref.pivot) throw new ConfigError(`${path}.pivot`, "does not go with x (a heatmap has its own axes)");
      for (const g of [r.ref.group?.func, r.xRef.ref.group?.func]) {
        if (g && TYPES_FOR_SHAPE[g]) throw new ConfigError(`${path}.group.func`, `${g} makes a shape, not one value per point`);
      }
      if (r.xRef.ref.pivot) throw new ConfigError(`${path}.x.pivot`, "does not go with x");
      continue;
    }
    if (type === "heatmap") {
      if (!r.ref.pivot) throw new ConfigError(path, "heatmaps need pivot: day or week (one row per day or week)");
    } else if (r.ref.pivot) {
      throw new ConfigError(`${path}.pivot`, "needs series type heatmap");
    } else if (ITEM_TYPES.includes(type)) {
      throw new ConfigError(path, `type ${type} shows values: put a reference per item, e.g. data: [{ha_entity: sensor.x}]`);
    } else if (shape && func !== shape) {
      throw new ConfigError(`${path}.group.func`, `series type ${type} needs group: {every: …, func: ${shape}}`);
    } else if (!shape && func && TYPES_FOR_SHAPE[func] && !(own && func === "range")) {
      throw new ConfigError(`${path}.group.func`, `${func} needs series type ${TYPES_FOR_SHAPE[func]}`);
    }
  }
}

/** Returns a deep copy of `echarts` with each reference replaced by `replace(found)`. */
export function replaceRefs(echarts: Record<string, any>, refs: FoundRef[], replace: (r: FoundRef) => unknown): Record<string, any> {
  const copy = deepCopy(echarts);
  // x values go into the points of their series (see resolveRef), not in place.
  for (const r of refs.filter((x) => x.kind !== "x")) {
    let target: any = copy;
    for (const p of r.path.slice(0, -1)) target = target[p];
    target[r.path[r.path.length - 1]] = replace(r);
  }
  return copy;
}

/** Deep copy for plain config data; functions and class instances are kept by reference. */
export function deepCopy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(deepCopy) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepCopy(v);
    return out as T;
  }
  return value;
}
