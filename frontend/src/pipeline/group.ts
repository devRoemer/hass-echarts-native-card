// Bucketing of time series with aggregate functions.

import { SHAPE_FUNCS, type GroupFunc, type ShapeFunc } from "../config";
import { addDays, addDuration, nextHours, parseCalendarDuration, startOf, startOfDays, startOfHours, tzOffset } from "../time";
import type { Point, ShapedPoint } from "../types";

type Aggregate = (values: number[], prevLast: number | null) => number | null;

/**
 * Smallest and largest value. A loop, not Math.min(...v): spreading passes every value as an argument, which
 * overflows the stack beyond about 100,000 values (a week of a sensor reporting every second).
 */
export function minOf(values: number[]): number {
  let min = Infinity;
  for (const v of values) if (v < min) min = v;
  return min;
}
export function maxOf(values: number[]): number {
  let max = -Infinity;
  for (const v of values) if (v > max) max = v;
  return max;
}

type ValueFunc = Exclude<GroupFunc, "raw" | ShapeFunc>;

/**
 * How much a meter rose. A drop counts as a reset (a daily counter, a meter after a power loss): the meter starts
 * again at zero, so the new value is what it rose since, like HA's total_increasing statistics.
 */
function increase(values: number[]): number {
  let total = 0;
  for (let i = 1; i < values.length; i++) total += values[i] >= values[i - 1] ? values[i] - values[i - 1] : values[i];
  return total;
}

const AGGREGATES: Record<ValueFunc, Aggregate> = {
  avg: (v) => v.reduce((a, b) => a + b, 0) / v.length,
  min: (v) => minOf(v),
  max: (v) => maxOf(v),
  first: (v) => v[0],
  last: (v) => v[v.length - 1],
  sum: (v) => v.reduce((a, b) => a + b, 0),
  median: (v) => {
    const s = [...v].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  },
  delta: (v) => v[v.length - 1] - v[0],
  increase: (v) => increase(v),
  diff: (v, prevLast) => (prevLast === null ? null : v[v.length - 1] - prevLast),
};

/** Where buckets start and how long they are. */
export interface Bucketer {
  /** Start of the bucket containing `ts`. */
  start(ts: number): number;
  /** Start of the bucket after the one starting at `b`. */
  next(b: number): number;
}

/**
 * Buckets for `every`: fixed durations ("10m", "2h"), calendar days and weeks ("1d", "1w": local midnight to
 * midnight, 23 or 25 hours over a DST change; weeks start on Monday) or calendar months/years ("1mo", "3mo", "1y"),
 * which start on the 1st at local midnight (multi-month buckets aligned to January) and have their real length.
 */
export function makeBucketer(every: string | number, timeZone: string): Bucketer {
  const d = parseCalendarDuration(every);
  if (d.months) {
    if (d.ms || d.months < 0) throw new Error(`group.every "${every}": use whole months or years only (1mo, 3mo, 1y)`);
    const n = d.months;
    return {
      start(ts) {
        const first = startOf(ts, "month", timeZone);
        const month = new Date(first + 15 * 86_400_000).getUTCMonth(); // month of the bucket, zone-safe
        return addDuration(first, { months: -(month % n), ms: 0 }, timeZone);
      },
      next: (b) => addDuration(b, { months: n, ms: 0 }, timeZone),
    };
  }
  const ms = d.ms;
  if (ms <= 0) throw new Error(`group.every "${every}" must be positive`);
  const days = ms / 86_400_000;
  if (Number.isInteger(days)) return { start: (ts) => startOfDays(ts, days, timeZone), next: (b) => addDays(b, days, timeZone) };
  // Runs of hours within a day (2h, 3h, 6h…): by the wall clock from midnight, so a DST change makes one run longer
  // or shorter instead of moving all later runs off the hour grid.
  const hours = ms / 3_600_000;
  if (Number.isInteger(hours) && hours > 1 && 24 % hours === 0) {
    return { start: (ts) => startOfHours(ts, hours, timeZone), next: (b) => nextHours(b, hours, timeZone) };
  }
  return { start: (ts) => bucketStart(ts, ms, timeZone), next: (b) => bucketStart(b + ms + 1, ms, timeZone) };
}

/** Start of the bucket containing `ts`; buckets of an hour or more align to local midnight. */
export function bucketStart(ts: number, every: number, timeZone: string): number {
  if (every < 3_600_000) return Math.floor(ts / every) * every;
  const off = tzOffset(ts, timeZone);
  return Math.floor((ts + off) / every) * every - off;
}

/** A value held for `ms` milliseconds within a bucket (state data). */
type Segment = [value: number, ms: number];

/** Duration-weighted aggregates for state history, where a value holds until the next change. */
const WEIGHTED: Record<Exclude<ValueFunc, "sum">, (segs: Segment[], prevLast: number | null) => number | null> = {
  avg: (s) => {
    const total = s.reduce((a, [, d]) => a + d, 0);
    return total ? s.reduce((a, [v, d]) => a + v * d, 0) / total : s[s.length - 1][0];
  },
  min: (s) => minOf(s.map(([v]) => v)),
  max: (s) => maxOf(s.map(([v]) => v)),
  first: (s) => s[0][0],
  last: (s) => s[s.length - 1][0],
  median: (s) => {
    const sorted = [...s].sort((a, b) => a[0] - b[0]);
    const half = sorted.reduce((a, [, d]) => a + d, 0) / 2;
    let acc = 0;
    for (const [v, d] of sorted) {
      acc += d;
      if (acc >= half) return v;
    }
    return sorted[sorted.length - 1][0];
  },
  delta: (s) => s[s.length - 1][0] - s[0][0],
  increase: (s) => increase(s.map(([v]) => v)),
  diff: (s, prevLast) => (prevLast === null ? null : s[s.length - 1][0] - prevLast),
};

/**
 * Groups `data` into buckets of `every` ms within [start, end).
 * Every point sits in the middle of its bucket, so columns are evenly spaced and cover their interval. The
 * partial buckets at the edges (the first one that started before the span, the running one that ends after
 * now) are kept at their middle too; the plot edge cuts them, like the span cuts the interval.
 *
 * State history (`stepData`): a value holds until the next change, so aggregates are weighted by how long each
 * value was in effect within the bucket (including the value carried in from before it). A 3-minute defrost in a
 * 5-minute bucket is the median, not one of two change events. `sum` adds up the recorded values (events).
 * Statistics are not step data: plain aggregates over the values in the bucket; empty buckets stay empty.
 */
export function group(data: Point[], func: GroupFunc, every: number | string | Bucketer, start: number, end: number, timeZone: string, stepData = true): Point[] {
  if (func === "raw") return data;
  if ((SHAPE_FUNCS as readonly string[]).includes(func)) throw new Error(`group.func ${func} produces shapes: use groupShaped`);
  const valueFunc = func as ValueFunc;
  const buckets = typeof every === "object" ? every : makeBucketer(every, timeZone);
  const out: Point[] = [];
  let i = 0;
  let carry: number | null | undefined;
  // Computed once: for buckets of an hour or more each call formats a date in the zone, and while zoomed in most
  // of the data lies before the range.
  const first = buckets.start(start);
  // Value in effect at the start of the range.
  while (i < data.length && data[i][0] < first) {
    carry = data[i][1];
    i++;
  }
  let prevLast: number | null = null;
  for (let b = first, next = 0; b < end; b = next) {
    next = buckets.next(b);
    const bucketEnd = Math.min(next, end);
    const values: number[] = [];
    const segments: Segment[] = [];
    let held = carry;
    let since = b;
    while (i < data.length && data[i][0] < next) {
      const [t, v] = data[i];
      const ms = Math.min(t, bucketEnd) - since;
      if (held !== null && held !== undefined && ms > 0) segments.push([held, ms]);
      if (v !== null) values.push(v);
      held = v;
      since = Math.max(t, b);
      i++;
    }
    if (held !== null && held !== undefined && bucketEnd - since > 0) segments.push([held, bucketEnd - since]);
    carry = held;

    let value: number | null;
    if (func === "sum") value = values.length ? values.reduce((a, c) => a + c, 0) : null;
    else if (stepData) value = segments.length ? WEIGHTED[valueFunc as Exclude<ValueFunc, "sum">](segments, prevLast) : null;
    else value = values.length ? AGGREGATES[valueFunc](values, prevLast) : null;

    // Buckets that overlap the span are kept, at their own middle even if that lies just outside it.
    if (Math.min(next, end) > Math.max(b, start)) out.push([b + (next - b) / 2, value]);
    const lastKnown = stepData ? segments[segments.length - 1]?.[0] : values[values.length - 1];
    if (lastKnown !== undefined) prevLast = lastKnown;
  }
  return out;
}

/** Quantile (0…1) of sorted values, linear between neighbors. */
function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const SHAPES: Record<ShapeFunc, (values: number[]) => number[]> = {
  range: (v) => [minOf(v), maxOf(v)],
  ohlc: (v) => [v[0], maxOf(v), minOf(v), v[v.length - 1]],
  box: (v) => {
    const s = [...v].sort((a, b) => a - b);
    return [s[0], quantile(s, 0.25), quantile(s, 0.5), quantile(s, 0.75), s[s.length - 1]];
  },
};

/**
 * Groups `data` into one shape per bucket for rangeArea/rangeBar (range: [min, max]), candlestick (ohlc:
 * [open, high, low, close]) and boxPlot (box: [min, q1, median, q3, max]). The values are the recorded ones in
 * the bucket; for state history the value in effect at the bucket start comes first (it is the open, and it
 * counts for min/max). Points sit in the middle of their bucket like `group`; empty buckets are null.
 */
export function groupShaped(data: Point[], func: ShapeFunc, every: number | string | Bucketer, start: number, end: number, timeZone: string, stepData = true): ShapedPoint[] {
  const buckets = typeof every === "object" ? every : makeBucketer(every, timeZone);
  const out: ShapedPoint[] = [];
  let i = 0;
  let carry: number | null = null;
  const first = buckets.start(start);
  while (i < data.length && data[i][0] < first) carry = data[i++][1];
  for (let b = first, next = 0; b < end; b = next) {
    next = buckets.next(b);
    const values: number[] = [];
    if (stepData && carry !== null && (i >= data.length || data[i][0] > b)) values.push(carry);
    while (i < data.length && data[i][0] < next) {
      const v = data[i++][1];
      if (v !== null) values.push(v);
      carry = v;
    }
    if (Math.min(next, end) > Math.max(b, start)) out.push({ x: b + (next - b) / 2, y: values.length ? SHAPES[func](values) : null });
  }
  return out;
}
