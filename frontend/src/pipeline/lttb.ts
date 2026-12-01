// Largest-Triangle-Three-Buckets downsampling. Gaps (null) are kept as gaps.

import type { Point } from "../types";

function lttbRun(data: Point[], threshold: number): Point[] {
  const n = data.length;
  if (threshold >= n || threshold < 3) return data;
  const out: Point[] = [data[0]];
  const every = (n - 2) / (threshold - 2);
  let a = 0;
  for (let i = 0; i < threshold - 2; i++) {
    const nextStart = Math.floor((i + 1) * every) + 1;
    const nextEnd = Math.min(Math.floor((i + 2) * every) + 1, n);
    let avgX = 0;
    let avgY = 0;
    for (let j = nextStart; j < nextEnd; j++) {
      avgX += data[j][0];
      avgY += data[j][1] as number;
    }
    const len = nextEnd - nextStart || 1;
    avgX /= len;
    avgY /= len;

    const start = Math.floor(i * every) + 1;
    const end = Math.floor((i + 1) * every) + 1;
    const [ax, ay] = data[a] as [number, number];
    let maxArea = -1;
    let chosen = start;
    for (let j = start; j < end; j++) {
      const area = Math.abs((ax - avgX) * ((data[j][1] as number) - ay) - (ax - data[j][0]) * (avgY - ay));
      if (area > maxArea) {
        maxArea = area;
        chosen = j;
      }
    }
    out.push(data[chosen]);
    a = chosen;
  }
  out.push(data[n - 1]);
  return out;
}

/** Downsamples to about `threshold` points, splitting at gaps so nulls survive. */
export function lttb(data: Point[], threshold: number): Point[] {
  if (data.length <= threshold) return data;
  const runs: Point[][] = [];
  let current: Point[] = [];
  const gaps: Point[] = [];
  for (const p of data) {
    if (p[1] === null) {
      if (current.length) runs.push(current);
      current = [];
      runs.push([p]);
      gaps.push(p);
    } else current.push(p);
  }
  if (current.length) runs.push(current);
  const numeric = data.length - gaps.length;
  const budget = Math.max(threshold - gaps.length, 3);
  const out: Point[] = [];
  for (const run of runs) {
    if (run.length === 1 && run[0][1] === null) {
      out.push(run[0]);
      continue;
    }
    const share = Math.max(3, Math.round((run.length / numeric) * budget));
    out.push(...lttbRun(run, share));
  }
  return out;
}
