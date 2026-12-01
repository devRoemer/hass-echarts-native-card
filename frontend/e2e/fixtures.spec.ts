// One test per fixture in dev/fixtures.ts: chart types, ranges, data cases, layouts, config errors.

import { expect, test } from "@playwright/test";
import { FIXTURES } from "../dev/fixtures";
import { expectNoErrors, inspect, mount, openHarness, settle } from "./helpers";

for (const f of FIXTURES) {
  test(`${f.group}: ${f.name}`, async ({ page }) => {
    const errors = await openHarness(page);
    const { index, error } = await mount(page, f.config, f.mount);
    const e = f.expect;

    if (e.configError) {
      expect(error).toContain(e.configError);
      return;
    }
    expect(error).toBeUndefined();
    await settle(page, index);
    const info = await inspect(page, index);

    expect(info.fatal).toBeFalsy();
    if (e.warning) expect(info.warnings.join("\n")).toContain(e.warning);
    else expect(info.warnings).toEqual([]);
    expect(info.text).not.toContain("NaN");
    expect(info.text).not.toContain("undefined");

    if (e.series !== undefined) expect(info.series).toHaveLength(e.series);
    if (e.legend) expect(info.legend).toEqual(e.legend);
    for (const [i, min] of Object.entries(e.drawn ?? {})) expect(info.drawn[Number(i)], `series ${i} drawn`).toBeGreaterThanOrEqual(min);
    if (e.axes?.x !== undefined) expect(info.axes.x).toBe(e.axes.x);
    if (e.axes?.y !== undefined) expect(info.axes.y).toBe(e.axes.y);
    for (const t of e.text ?? []) expect(info.text).toContain(t);
    if (e.height !== undefined) {
      expect(info.height).toBe(e.height);
      expect(Math.abs(info.svgHeight - e.height)).toBeLessThanOrEqual(2);
    }
    for (const [axis, range] of Object.entries(e.yRange ?? {})) {
      const extent = await page.evaluate(
        ({ i, axis }) => (window as any).__mounted[i].el.chart.getModel().getComponent("yAxis", axis).axis.scale.getExtent(),
        { i: index, axis: Number(axis) },
      );
      expect(extent, `y-axis ${axis}`).toEqual(range);
    }
    for (const [i, step] of Object.entries(e.step ?? {})) {
      const points = info.series[Number(i)] as [number, number | null][];
      // Evenly spaced, including the partial buckets at the edges.
      for (let k = 1; k < points.length; k++) expect(points[k][0] - points[k - 1][0]).toBe(step);
    }
    for (const [i, d] of Object.entries(e.shapes ?? {})) {
      const points = info.series[Number(i)] as (number | null)[][];
      expect(points.length, `series ${i} points`).toBeGreaterThanOrEqual(d.minPoints);
      if (d.maxPoints !== undefined) expect(points.length, `series ${i} points`).toBeLessThanOrEqual(d.maxPoints);
      if (d.length !== undefined) for (const p of points) expect(p.length).toBe(d.length);
    }
    for (const [i, d] of Object.entries(e.data ?? {})) {
      const points = info.series[Number(i)] as [number, number | null][];
      expect(Array.isArray(points), `series ${i} is a time series`).toBe(true);
      if (d.minPoints !== undefined) expect(points.length, `series ${i} points`).toBeGreaterThanOrEqual(d.minPoints);
      if (d.maxPoints !== undefined) expect(points.length, `series ${i} points`).toBeLessThanOrEqual(d.maxPoints);
      if (d.hasNull) expect(points.some((p) => p[1] === null)).toBe(true);
      if (d.noNull) expect(points.every((p) => p[1] !== null)).toBe(true);
      if (d.firstBefore) expect(points[0][0]).toBeLessThanOrEqual(Date.parse(d.firstBefore));
      for (const v of d.contains ?? []) expect(points.map((p) => p[1]), `series ${i} contains ${v}`).toContain(v);
      if (d.nonNull !== undefined) expect(points.filter((p) => p[1] !== null).length, `series ${i} non-null points`).toBe(d.nonNull);
      if (d.lastAfter) expect(points[points.length - 1][0]).toBeGreaterThanOrEqual(Date.parse(d.lastAfter));
      // Timestamps are sorted and unique.
      for (let k = 1; k < points.length; k++) expect(points[k][0]).toBeGreaterThan(points[k - 1][0]);
    }
    expectNoErrors(errors);
  });
}
