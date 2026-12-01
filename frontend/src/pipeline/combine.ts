// Several entities → one series (`ha_entity: [a, b]` with `combine`).

import type { Combiner } from "../config";
import type { Sample } from "../types";
import { toNumber } from "./process";

const COMBINE: Record<Combiner, (values: (number | null)[]) => number | null> = {
  // sum and diff need every value: a missing meter would make the total jump.
  sum: (v) => (v.some((x) => x === null) ? null : (v as number[]).reduce((a, b) => a + b, 0)),
  diff: (v) => (v[0] === null || v[1] === null ? null : v[0] - v[1]),
  avg: (v) => {
    const n = v.filter((x): x is number => x !== null);
    return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null;
  },
  min: (v) => {
    const n = v.filter((x): x is number => x !== null);
    return n.length ? Math.min(...n) : null;
  },
  max: (v) => {
    const n = v.filter((x): x is number => x !== null);
    return n.length ? Math.max(...n) : null;
  },
};

/** Combines current values (live references). */
export function combineValues(values: (number | null)[], func: Combiner): number | null {
  return COMBINE[func](values);
}

/**
 * Aligns the series on the union of their timestamps, each holding its last value (a state holds until the next
 * change; statistics of the same period share their timestamps anyway), and combines them per timestamp.
 * Before a series' first sample its value is missing (null).
 */
export function combineSamples(lists: Sample[][], func: Combiner): Sample[] {
  if (lists.length === 1) return lists[0];
  const times = [...new Set(lists.flatMap((l) => l.map((s) => s[0])))].sort((a, b) => a - b);
  const idx = lists.map(() => -1);
  const out: Sample[] = [];
  for (const t of times) {
    const values = lists.map((l, i) => {
      while (idx[i] + 1 < l.length && l[idx[i] + 1][0] <= t) idx[i]++;
      return idx[i] >= 0 ? toNumber(l[idx[i]][1]) : null;
    });
    out.push([t, COMBINE[func](values)]);
  }
  return out;
}
