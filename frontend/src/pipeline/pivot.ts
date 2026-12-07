// Grouped points → heatmap rows (`pivot: day | week`): a row per day or week, columns from the group (heatmap cells in options.ts).

import type { Pivot } from "../config";
import { parseCalendarDuration, startOf } from "../time";
import { makeBucketer } from "./group";
import type { Point } from "../types";

export interface HeatmapRow {
  name: string;
  data: { x: string; y: number | null }[];
}

/**
 * `pivot: day`: a row per day, a column per group bucket within the day (e.g. every 1h → "00:00" … "23:00").
 * `pivot: week`: a row per week, a column per bucket within the week (every 1d → "Mon" … "Sun").
 * Rows run oldest first: a category y-axis starts at the bottom, so the newest row is on top. Every row has
 * every column (missing ones are null) up to its last value; the running row stops there.
 */
export function pivotRows(points: Point[], pivot: Pivot, every: string, timeZone: string, locale: string, hour12: boolean): HeatmapRow[] {
  const bucket = parseCalendarDuration(every).ms;
  const colLabel = columnLabel(pivot, bucket, timeZone, locale, hour12);
  const rowLabel = new Intl.DateTimeFormat(locale, pivot === "day" ? { weekday: "short", day: "numeric", month: "short", timeZone } : { day: "numeric", month: "short", timeZone });

  const rows = new Map<number, Map<string, number | null>>();
  const columns = new Map<string, number>();
  // The bucket a point is the middle of: half a bucket back would be the day before for a 23-hour day.
  const buckets = makeBucketer(every, timeZone);
  for (const [middle, y] of points) {
    const start = buckets.start(middle);
    const row = startOf(start, pivot, timeZone);
    const label = colLabel(start);
    if (!columns.has(label)) columns.set(label, start - row);
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row)!.set(label, y);
  }
  const order = [...columns.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label);
  return [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([row, values]) => {
      const data = order.map((x) => ({ x, y: values.get(x) ?? null }));
      // The running day/week ends at now: no cells for the hours still to come (they would show as empty cells).
      while (data.length && data[data.length - 1].y === null) data.pop();
      return { name: rowLabel.format(row), data };
    });
}

/**
 * Short column labels: whole hours as "00" … "23" (24 h) or "12 AM" (12 h), other buckets with minutes; weekdays
 * for week rows ("Mon", with the hour when the buckets are shorter than a day).
 */
function columnLabel(pivot: Pivot, bucket: number, timeZone: string, locale: string, hour12: boolean): (t: number) => string {
  if (pivot === "week") {
    const fmt = new Intl.DateTimeFormat(locale, bucket >= 86_400_000 ? { weekday: "short", timeZone } : { weekday: "short", hour: "2-digit", hour12, timeZone });
    return (t) => fmt.format(t);
  }
  if (bucket % 3_600_000 === 0) {
    if (hour12) {
      const fmt = new Intl.DateTimeFormat(locale, { hour: "numeric", hour12: true, timeZone });
      return (t) => fmt.format(t);
    }
    const fmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone });
    return (t) => fmt.format(t);
  }
  const fmt = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12, timeZone });
  return (t) => fmt.format(t);
}
