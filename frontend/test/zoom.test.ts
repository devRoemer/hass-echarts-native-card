// ZoomWindow: the zoomed window, its settling and the data before the span, without a chart.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataSource } from "../src/data";
import { findRefs, type FoundRef } from "../src/refs";
import { _clearStatistics } from "../src/store";
import type { Range } from "../src/time";
import type { HomeAssistant, Sample } from "../src/types";
import { PAN_PADDING, ZOOM_SETTLE, ZoomWindow, type ZoomHost } from "../src/zoom";

const H = 3_600_000;
const NOW = Date.parse("2026-11-28T12:00:00Z");
const SPAN: Range = { start: NOW - 24 * H, end: NOW };

/** Hourly statistics with the value 1 from `start` to `end`, whatever is asked for. */
function fakeHass(): HomeAssistant & { calls: any[] } {
  const calls: any[] = [];
  return {
    calls,
    states: { "sensor.e": { entity_id: "sensor.e", state: "1", attributes: { state_class: "measurement" }, last_changed: "", last_updated: "" } },
    config: { time_zone: "UTC" },
    connection: { subscribeMessage: async () => async () => undefined },
    callWS: async (msg: any) => {
      calls.push(msg);
      const rows = [];
      for (let t = Date.parse(msg.start_time); t < Date.parse(msg.end_time); t += H) rows.push({ start: t, end: t + H, mean: 1 });
      return { [msg.statistic_ids[0]]: rows };
    },
  } as unknown as HomeAssistant & { calls: any[] };
}

function setup(echarts: Record<string, any>, { zoomable = true, samples = [[SPAN.start + H / 2, 2]] as Sample[] } = {}) {
  const hass = fakeHass();
  const refs = findRefs(echarts, {});
  const sources = new Map<FoundRef, DataSource>(refs.map((r) => [r, { ref: r.ref, samples, stepData: false, loaded: true, missing: false, start() {}, stop() {}, trim() {} }]));
  const changed: boolean[] = [];
  const host: ZoomHost = { hass: () => hass, range: () => SPAN, zoomable: () => zoomable, sources: () => sources, changed: (settled) => changed.push(settled) };
  return { zoom: new ZoomWindow(host), hass, refs, sources, changed };
}

const statistics = { series: [{ data: { ha_entity: "sensor.e", source: "statistics", period: "hour" } }] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  _clearStatistics();
});
afterEach(() => vi.useRealTimers());

describe("ZoomWindow", () => {
  it("shows the span, padded only for charts with dataZoom", () => {
    const plain = setup(statistics, { zoomable: false }).zoom;
    expect(plain.shown()).toEqual(SPAN);
    expect(plain.padding(SPAN)).toBe(0);
    const zoomable = setup(statistics).zoom;
    expect(zoomable.padding(SPAN)).toBe(24 * H * PAN_PADDING);
  });

  it("a zoom shows the window at once and loads the data before the span once it settles", async () => {
    const { zoom, hass, refs, sources, changed } = setup(statistics, { zoomable: false });
    zoom.move({ min: SPAN.start - 6 * H, max: SPAN.start + 6 * H });
    expect(zoom.shown()).toEqual({ start: SPAN.start - 6 * H, end: SPAN.start + 6 * H });
    expect(zoom.busy).toBe(true);
    expect(changed).toEqual([]);

    await vi.advanceTimersByTimeAsync(ZOOM_SETTLE);
    // Settled: redraw at once, then again when the data before the span is there.
    expect(changed).toEqual([true, false]);
    expect(zoom.busy).toBe(false);
    // The window and half a window of padding before the span: 12 h back.
    expect(hass.calls).toHaveLength(1);
    expect(Date.parse(hass.calls[0].start_time)).toBe(SPAN.start - 12 * H);
    expect(Date.parse(hass.calls[0].end_time)).toBe(SPAN.start);

    const r = refs[0];
    const merged = zoom.samples(r, sources.get(r)!, zoom.padding(zoom.shown()!));
    expect(merged).toHaveLength(13);
    expect(merged.at(-1)).toEqual([SPAN.start + H / 2, 2]);
    expect(merged.slice(0, -1).every(([t, v]) => t < SPAN.start && v === 1)).toBe(true);
    // Without padding (no zoom, no dataZoom) only the span.
    expect(zoom.samples(r, sources.get(r)!, 0)).toHaveLength(1);
  });

  it("panning reports every move; only the settled window loads", async () => {
    const { zoom, hass } = setup(statistics);
    for (let i = 1; i <= 5; i++) {
      zoom.move({ min: SPAN.start - i * H, max: SPAN.end - i * H });
      await vi.advanceTimersByTimeAsync(ZOOM_SETTLE / 2);
    }
    await vi.advanceTimersByTimeAsync(ZOOM_SETTLE);
    expect(hass.calls).toHaveLength(1);
  });

  it("a window equal to the span is no zoom, so a rolling span keeps rolling", () => {
    const { zoom } = setup(statistics);
    zoom.move({ min: SPAN.start + 200, max: SPAN.end - 200 });
    expect(zoom.view).toBeUndefined();
  });

  it("a reset drops the data before the span and redraws at once", async () => {
    const { zoom, refs, sources, changed } = setup(statistics, { zoomable: false });
    zoom.move({ min: SPAN.start - 6 * H, max: SPAN.start + 6 * H });
    await vi.advanceTimersByTimeAsync(ZOOM_SETTLE);
    zoom.move(undefined);
    expect(zoom.view).toBeUndefined();
    expect(changed.at(-1)).toBe(true);
    expect(zoom.samples(refs[0], sources.get(refs[0])!, 1)).toHaveLength(1);
  });

  it("state sources and values reduced from the span load nothing before the span", async () => {
    const { zoom, hass } = setup({
      series: [
        { data: { ha_entity: "sensor.e", source: "state", map: "EVAL:(s) => []" } },
        { type: "pie", data: [{ ha_entity: "sensor.e", source: "statistics", period: "hour", reduce: "sum" }] },
      ],
    });
    zoom.move({ min: SPAN.start - 6 * H, max: SPAN.start + 6 * H });
    await vi.advanceTimersByTimeAsync(ZOOM_SETTLE);
    expect(hass.calls).toHaveLength(0);
  });

  it("a new config goes back to the span; stop drops a pending settle", async () => {
    const { zoom, changed } = setup(statistics);
    zoom.move({ min: SPAN.start - 6 * H, max: SPAN.start + 6 * H });
    zoom.reset();
    expect(zoom.view).toBeUndefined();
    expect(zoom.busy).toBe(false);
    zoom.move({ min: SPAN.start - 6 * H, max: SPAN.start + 6 * H });
    zoom.stop();
    await vi.advanceTimersByTimeAsync(ZOOM_SETTLE);
    expect(changed).toEqual([]);
  });

  it("a request for history before the span that never answers stops counting as busy", async () => {
    // The fake connection subscribes but never sends history.
    const { zoom } = setup({ series: [{ data: { ha_entity: "sensor.e", source: "history" } }] });
    zoom.move({ min: SPAN.start - 6 * H, max: SPAN.start + 6 * H });
    await vi.advanceTimersByTimeAsync(ZOOM_SETTLE);
    expect(zoom.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(zoom.busy).toBe(false);
  });

  it("a new span loads the padding before it again", async () => {
    const { zoom, hass } = setup(statistics);
    zoom.restart();
    await vi.advanceTimersByTimeAsync(0);
    expect(hass.calls).toHaveLength(1);
    expect(Date.parse(hass.calls[0].start_time)).toBe(SPAN.start - 12 * H);
  });
});
