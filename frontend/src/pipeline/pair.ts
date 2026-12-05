// A series and its x values (`data.x`) → [x, y, time] points, e.g. a daily COP over the daily outdoor temperature.

import type { SeriesPoint } from "../types";

/** A point of a series with x values: the x value, the series value and the time they belong to. */
export type PairPoint = [number, number, number];

/**
 * Pairs each point of `ys` with the x value in effect at its time: the last point of `xs` at or before it. With the
 * same group.every on both, the buckets share their times, so each bucket pairs with its own. Points without a value
 * on either side are left out (shaped points have no single value and are refused by checkShapes).
 */
export function pairPoints(ys: SeriesPoint[], xs: SeriesPoint[]): PairPoint[] {
  const out: PairPoint[] = [];
  let i = -1;
  for (const p of ys) {
    if (!Array.isArray(p)) continue;
    const [t, y] = p;
    while (i + 1 < xs.length && Array.isArray(xs[i + 1]) && (xs[i + 1] as [number, number | null])[0] <= t) i++;
    const x = i >= 0 ? (xs[i] as [number, number | null])[1] : null;
    if (x === null || y === null) continue;
    out.push([x, y, t]);
  }
  return out;
}
