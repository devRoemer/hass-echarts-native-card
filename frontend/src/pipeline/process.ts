// Raw samples → the [t, y] series handed to ECharts.

import { SHAPE_FUNCS, type DataRef, type ShapeFunc } from "../config";
import { parseDuration } from "../time";
import type { Point, Sample, SeriesPoint } from "../types";
import { group, groupShaped } from "./group";
import { lttb } from "./lttb";

const TRUE_STATES = new Set(["on", "open", "home", "true", "detected", "active"]);
const FALSE_STATES = new Set(["off", "closed", "not_home", "false", "clear", "idle"]);

/** HA state or attribute → what `transform` sees: a number if numeric, else the text; null when missing. */
export function parseState(value: unknown): number | string | null {
  if (value === null || value === undefined || value === "unavailable" || value === "unknown") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const n = Number(value);
    return value.trim() !== "" && Number.isFinite(n) ? n : value;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  return null;
}

/** HA state string → number, or null for unavailable/unknown/non-numeric. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value !== "string") return null;
  if (TRUE_STATES.has(value)) return 1;
  if (FALSE_STATES.has(value)) return 0;
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function applyFill(data: Point[], fill: DataRef["fill"]): Point[] {
  if (fill === "null") return data;
  let last: number | null = null;
  return data.map(([t, v]) => {
    if (v !== null) {
      last = v;
      return [t, v];
    }
    return [t, fill === "zero" ? 0 : last];
  });
}

export interface ProcessOptions {
  ref: DataRef;
  start: number;
  end: number;
  now: number;
  timeZone: string;
  /** Target point count for automatic downsampling. */
  maxPoints: number;
  /** True for state history (step data): the last value is extended to `now`. */
  stepData: boolean;
  /**
   * Step data only: add the value in effect at the start and extend the last one to `now` (default: true). Off for
   * a `reduce: sum` of the span, which adds up the recorded values, not these copies.
   */
  pad?: boolean;
  /** Downsample to about `maxPoints` (default: true). Off for values reduced from the span, which need every point. */
  downsample?: boolean;
  /** Receives the number, or the state text for non-numeric states (e.g. "on", "defrost"), and its time as shown (after `offset`). */
  transform?: (x: number | string | null, t: number) => unknown;
}

export function processSeries(samples: Sample[], o: ProcessOptions): SeriesPoint[] {
  const offset = o.ref.offset ? parseDuration(o.ref.offset) : 0;
  // Shift fetched data (start+offset … end+offset) onto the displayed range; transform sees the time it is shown at.
  let data: Point[] = samples.map(([t, v]) => [t - offset, o.transform ? toNumber(o.transform(v, t - offset)) : toNumber(v)]);
  data = applyFill(data, o.ref.fill);
  // Grouped up to now; data beyond now (a forecast) up to its last point, within the range.
  const lastTime = data.length ? data[data.length - 1][0] : -Infinity;
  const groupEnd = Math.min(o.end, Math.max(o.now, lastTime + 1));

  if (o.ref.group && (SHAPE_FUNCS as readonly string[]).includes(o.ref.group.func)) {
    return groupShaped(data, o.ref.group.func as ShapeFunc, o.ref.group.every!, o.start, groupEnd, o.timeZone, o.stepData);
  }
  if (o.ref.group && o.ref.group.func !== "raw") {
    return group(data, o.ref.group.func, o.ref.group.every!, o.start, groupEnd, o.timeZone, o.stepData);
  }

  // Clip to the range, keeping the value in effect at the start.
  const clipped: Point[] = [];
  let before: Point | undefined;
  for (const p of data) {
    if (p[0] < o.start) before = p;
    else if (p[0] <= o.end) clipped.push(p);
  }
  const pad = o.stepData && o.pad !== false;
  if (pad && before && (!clipped.length || clipped[0][0] > o.start)) clipped.unshift([o.start, before[1]]);
  if (pad && clipped.length) {
    const last = clipped[clipped.length - 1];
    const until = Math.min(o.end, o.now);
    if (last[0] < until) clipped.push([until, last[1]]);
  }

  if (o.ref.group?.func === "raw" || o.downsample === false) return clipped;
  return lttb(clipped, o.maxPoints);
}
