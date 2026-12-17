// HistoryFeed (HA message format), the shared store, SeriesSource (auto backfill, statistics, live) and the stats helpers.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completeRef, type DataRef } from "../src/config";
import { createSource, PastData, SeriesSource } from "../src/data";
import { HistoryFeed } from "../src/sources/history";
import { defaultStat, fetchPeriod, fetchStatistics, withFetchPeriod } from "../src/sources/statistics";
import { _clearStatistics, _feedCount, acquireHistory, fetchStatisticsShared } from "../src/store";
import type { HassEntity, HomeAssistant } from "../src/types";

const H = 3_600_000;
const D = 24 * H;
const NOW = Date.parse("2026-11-28T12:00:00Z");

interface FakeHass extends HomeAssistant {
  emit(msg: unknown): void;
  /** A WebSocket reconnect: earlier subscriptions are gone, "ready" fires. */
  reconnect(): void;
  subs: Record<string, any>[];
  subOptions: unknown[];
  unsubs: number;
  ws: Record<string, any>[];
}

function fakeHass(states: Record<string, Partial<HassEntity>> = {}, stats: Record<string, unknown[]> = {}): FakeHass {
  let callbacks: ((m: unknown) => void)[] = [];
  const ready = new Set<() => void>();
  const h: FakeHass = {
    states: Object.fromEntries(
      Object.entries(states).map(([id, s]) => [id, { entity_id: id, state: "1", attributes: {}, last_changed: "", last_updated: "", ...s }]),
    ),
    config: { time_zone: "UTC" },
    locale: { language: "en" },
    language: "en",
    themes: {},
    subs: [],
    subOptions: [],
    unsubs: 0,
    ws: [],
    emit: (m) => callbacks.forEach((cb) => cb(m)),
    reconnect: () => {
      callbacks = [];
      ready.forEach((fn) => fn());
    },
    connection: {
      addEventListener: (_event, fn) => ready.add(fn),
      removeEventListener: (_event, fn) => ready.delete(fn),
      subscribeMessage: async (cb: any, msg, options) => {
        callbacks.push(cb);
        h.subs.push(msg);
        h.subOptions.push(options);
        return async () => {
          h.unsubs++;
        };
      },
    },
    callWS: async (msg: any) => {
      h.ws.push(msg);
      return stats as any;
    },
  };
  return h;
}

const ref = (fields: Partial<DataRef>): DataRef => completeRef({ ha_entity: "sensor.a", ...fields }, {});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  _clearStatistics();
});
afterEach(() => vi.useRealTimers());

describe("HistoryFeed", () => {
  it("subscribes like the HA history panel and parses compressed states", async () => {
    const hass = fakeHass();
    const feed = new HistoryFeed(hass, { entityId: "sensor.a", start: NOW - H });
    feed.start();
    await flush();
    expect(hass.subs[0]).toEqual({
      type: "history/stream",
      entity_ids: ["sensor.a"],
      start_time: new Date(NOW - H).toISOString(),
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    });
    hass.emit({ states: { "sensor.a": [{ s: "1.5", lu: (NOW - H) / 1000 }, { s: "unavailable", lu: (NOW - 30 * 60e3) / 1000 }, { s: "2", lu: (NOW - 60e3) / 1000 }] } });
    expect(feed.points).toEqual([
      [NOW - H, 1.5],
      [NOW - 30 * 60e3, null],
      [NOW - 60e3, 2],
    ]);
    expect(feed.loaded).toBe(true);
  });

  it("reads attributes (carried over when only the first state has them)", async () => {
    const hass = fakeHass();
    const feed = new HistoryFeed(hass, { entityId: "climate.a", attribute: "t", start: 0 });
    feed.start();
    await flush();
    expect(hass.subs[0].no_attributes).toBe(false);
    expect(hass.subs[0].minimal_response).toBe(false);
    hass.emit({ states: { "climate.a": [{ s: "heat", a: { t: 20 }, lu: 1 }, { s: "heat", lu: 2 }, { s: "heat", a: { t: 21 }, lu: 3 }] } });
    expect(feed.points).toEqual([
      [1000, 20],
      [2000, 20],
      [3000, 21],
    ]);
  });

  it("merges overlapping batches (reconnect) without duplicates", async () => {
    const hass = fakeHass();
    const feed = new HistoryFeed(hass, { entityId: "sensor.a", start: 0 });
    feed.start();
    await flush();
    hass.emit({ states: { "sensor.a": [{ s: "1", lu: 1 }, { s: "2", lu: 2 }] } });
    hass.emit({ states: { "sensor.a": [{ s: "3", lu: 3 }] } });
    hass.emit({ states: { "sensor.a": [{ s: "1", lu: 1 }, { s: "2", lu: 2 }, { s: "3", lu: 3 }, { s: "4", lu: 4 }] } });
    expect(feed.points.map((p) => p[0])).toEqual([1000, 2000, 3000, 4000]);
  });

  it("after a reconnect subscribes again from the newest point, not from the start", async () => {
    const hass = fakeHass();
    const feed = new HistoryFeed(hass, { entityId: "sensor.a", start: NOW - 30 * D });
    feed.start();
    await flush();
    // The library's own resubscribe would ask for everything since the start again.
    expect(hass.subOptions[0]).toEqual({ resubscribe: false });
    hass.emit({ states: { "sensor.a": [{ s: "1", lu: (NOW - 30 * D) / 1000 }, { s: "2", lu: (NOW - H) / 1000 }] } });
    hass.reconnect();
    await flush();
    expect(hass.subs).toHaveLength(2);
    expect(hass.subs[1].start_time).toBe(new Date(NOW - H).toISOString());
    expect(hass.unsubs).toBe(0);
    // HA sends the state in effect at the start (clamped to it), then what was missed.
    hass.emit({ states: { "sensor.a": [{ s: "2", lu: (NOW - H) / 1000 }, { s: "3", lu: (NOW - 60e3) / 1000 }] } });
    expect(feed.points).toEqual([
      [NOW - 30 * D, 1],
      [NOW - H, 2],
      [NOW - 60e3, 3],
    ]);
    feed.stop();
    hass.reconnect();
    await flush();
    expect(hass.subs).toHaveLength(2);
  });

  it("a past range is not fetched again after a reconnect once it arrived", async () => {
    const hass = fakeHass();
    const feed = new HistoryFeed(hass, { entityId: "sensor.a", start: NOW - 2 * D, end: NOW - D });
    feed.start();
    await flush();
    hass.reconnect();
    await flush();
    // Not arrived yet: asked again, for the whole range.
    expect(hass.subs).toHaveLength(2);
    expect(hass.subs[1].start_time).toBe(new Date(NOW - 2 * D).toISOString());
    hass.emit({ states: { "sensor.a": [{ s: "1", lu: (NOW - 2 * D) / 1000 }] } });
    hass.reconnect();
    await flush();
    expect(hass.subs).toHaveLength(2);
  });

  it("ignores messages for other entities", async () => {
    const hass = fakeHass();
    const feed = new HistoryFeed(hass, { entityId: "sensor.a", start: 0 });
    feed.start();
    await flush();
    hass.emit({ states: { "sensor.b": [{ s: "1", lu: 1 }] } });
    expect(feed.points).toEqual([]);
  });

  it("trims old points but keeps the value in effect", () => {
    const feed = new HistoryFeed(fakeHass(), { entityId: "sensor.a", start: 0 });
    feed.points = [
      [1, 1],
      [2, 2],
      [3, 3],
      [10, 4],
    ];
    feed.trim(5);
    expect(feed.points).toEqual([
      [3, 3],
      [10, 4],
    ]);
  });

  it("reports subscription errors", async () => {
    const hass = fakeHass();
    hass.connection.subscribeMessage = async () => {
      throw new Error("Unknown command");
    };
    const feed = new HistoryFeed(hass, { entityId: "sensor.a", start: 0 });
    feed.start();
    await flush();
    expect(feed.error).toBe("Unknown command");
    expect(feed.loaded).toBe(true);
  });
});

describe("store", () => {
  it("shares identical feeds and unsubscribes with the last listener", async () => {
    const hass = fakeHass();
    const a = acquireHistory(hass, { entityId: "sensor.a", start: NOW - H }, () => undefined);
    const b = acquireHistory(hass, { entityId: "sensor.a", start: NOW - H + 10_000 }, () => undefined);
    const c = acquireHistory(hass, { entityId: "sensor.a", attribute: "x", start: NOW - H }, () => undefined);
    await flush();
    expect(a.feed).toBe(b.feed);
    expect(c.feed).not.toBe(a.feed);
    expect(hass.subs).toHaveLength(2);
    a.release();
    await flush();
    expect(hass.unsubs).toBe(0);
    b.release();
    c.release();
    await flush();
    expect(hass.unsubs).toBe(2);
    expect(_feedCount()).toBe(0);
  });

  it("a shared feed only drops what no card needs", async () => {
    // A 24h card and a 25h card mounted an hour later start at the same minute and share the feed.
    const hass = fakeHass();
    const day = acquireHistory(hass, { entityId: "sensor.a", start: NOW - D }, () => undefined);
    const longer = acquireHistory(hass, { entityId: "sensor.a", start: NOW - D }, () => undefined);
    expect(longer.feed).toBe(day.feed);
    const feed = day.feed;
    feed.points = [
      [NOW - D, 1],
      [NOW - 20 * H, 2],
      [NOW - 10 * H, 3],
      [NOW, 4],
    ];
    day.trim(NOW - 12 * H);
    // The longer card has not trimmed yet: it may still need everything.
    expect(feed.points).toHaveLength(4);
    longer.trim(NOW - 21 * H);
    expect(feed.points.map((p) => p[1])).toEqual([1, 2, 3, 4]);
    longer.trim(NOW - 15 * H);
    expect(feed.points.map((p) => p[1])).toEqual([2, 3, 4]);
    longer.release();
    day.trim(NOW - 9 * H);
    expect(feed.points.map((p) => p[1])).toEqual([3, 4]);
    day.release();
  });

  it("shares identical statistics requests for a minute", async () => {
    const hass = fakeHass({}, { "sensor.a": [{ start: NOW - H, end: NOW, mean: 5 }] });
    const a = await fetchStatisticsShared(hass, "sensor.a", NOW - 24 * H, NOW, "hour", "mean");
    const b = await fetchStatisticsShared(hass, "sensor.a", NOW - 24 * H + 20_000, NOW + 20_000, "hour", "mean");
    await fetchStatisticsShared(hass, "sensor.a", NOW - 24 * H, NOW, "hour", "max");
    expect(b).toBe(a);
    expect(hass.ws).toHaveLength(2);
    vi.setSystemTime(NOW + 61_000);
    await fetchStatisticsShared(hass, "sensor.a", NOW - 24 * H, NOW, "hour", "mean");
    expect(hass.ws).toHaveLength(3);
  });
});

describe("batched statistics", () => {
  it("sends requests for the same range, period and stat made together as one call", async () => {
    const hass = fakeHass({}, { "sensor.a": [{ start: NOW - H, end: NOW, change: 1 }], "sensor.b": [{ start: NOW - H, end: NOW, change: 2 }] });
    const [a, b, c] = await Promise.all([
      fetchStatisticsShared(hass, "sensor.a", NOW - D, NOW, "day", "change"),
      fetchStatisticsShared(hass, "sensor.b", NOW - D, NOW, "day", "change"),
      fetchStatisticsShared(hass, "sensor.a", NOW - D, NOW, "day", "max"),
    ]);
    expect(hass.ws).toHaveLength(2);
    expect(hass.ws[0]).toMatchObject({ statistic_ids: ["sensor.a", "sensor.b"], types: ["change"] });
    expect(hass.ws[1]).toMatchObject({ statistic_ids: ["sensor.a"], types: ["max"] });
    expect(a).toEqual([[NOW - H / 2, 1]]);
    expect(b).toEqual([[NOW - H / 2, 2]]);
    // An id HA has no statistics for gets no rows.
    expect(c).toEqual([[NOW - H / 2, null]]);
  });

  it("does not batch requests made in different tasks or for other ranges", async () => {
    const hass = fakeHass({}, {});
    await fetchStatisticsShared(hass, "sensor.a", NOW - D, NOW, "hour", "mean");
    await fetchStatisticsShared(hass, "sensor.b", NOW - D, NOW, "hour", "mean");
    await Promise.all([fetchStatisticsShared(hass, "sensor.c", NOW - D, NOW, "hour", "mean"), fetchStatisticsShared(hass, "sensor.d", NOW - 2 * D, NOW, "hour", "mean")]);
    expect(hass.ws.map((m) => m.statistic_ids)).toEqual([["sensor.a"], ["sensor.b"], ["sensor.c"], ["sensor.d"]]);
  });

  it("rejects every request of a failed call and does not reuse it", async () => {
    const hass = fakeHass();
    let fail = true;
    hass.callWS = async (msg: any) => {
      hass.ws.push(msg);
      if (fail) throw new Error("boom");
      return {} as any;
    };
    const results = await Promise.allSettled([
      fetchStatisticsShared(hass, "sensor.a", NOW - D, NOW, "hour", "mean"),
      fetchStatisticsShared(hass, "sensor.b", NOW - D, NOW, "hour", "mean"),
    ]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(hass.ws).toHaveLength(1);
    fail = false;
    await flush();
    await expect(fetchStatisticsShared(hass, "sensor.a", NOW - D, NOW, "hour", "mean")).resolves.toEqual([]);
    expect(hass.ws).toHaveLength(2);
  });
});

describe("fetchPeriod", () => {
  const stats = (fields: Partial<DataRef>, stat: Parameters<typeof fetchPeriod>[1], card = "Europe/Berlin", server = "Europe/Berlin") =>
    fetchPeriod(ref({ source: "statistics", ...fields }), stat, card, server);

  it("asks HA for days or months when the group gives the same values", () => {
    expect(stats({ group: { every: "1mo", func: "avg" } }, "mean")).toBe("month");
    expect(stats({ group: { every: "1d", func: "avg" } }, "mean")).toBe("day");
    expect(stats({ group: { every: "3mo", func: "max" } }, "max")).toBe("month");
    expect(stats({ group: { every: "1y", func: "min" } }, "min")).toBe("month");
    expect(stats({ group: { every: "7d", func: "sum" } }, "change")).toBe("day");
    expect(stats({ group: { every: "1w", func: "sum" } }, "change")).toBe("day");
    expect(stats({ group: { every: "1d", func: "last" } }, "state")).toBe("day");
    expect(stats({ group: { every: "1mo", func: "last" } }, "sum")).toBe("month");
    expect(stats({ period: "5minute", group: { every: "1d", func: "max" } }, "max")).toBe("day");
  });

  it("keeps the period when the values would differ", () => {
    // An average of several days or months is not the average of their hours.
    expect(stats({ group: { every: "3mo", func: "avg" } }, "mean")).toBe("hour");
    expect(stats({ group: { every: "2d", func: "avg" } }, "mean")).toBe("hour");
    // Other function/stat pairs need the finer rows.
    for (const [func, stat] of [["last", "mean"], ["median", "mean"], ["max", "mean"], ["first", "state"], ["sum", "mean"], ["avg", "max"]] as const) {
      expect(stats({ group: { every: "1d", func } }, stat)).toBe("hour");
    }
    // Buckets that are not whole days or months, or no buckets.
    expect(stats({ group: { every: "12h", func: "max" } }, "max")).toBe("hour");
    expect(stats({ group: { every: "36h", func: "max" } }, "max")).toBe("hour");
    expect(stats({ group: { func: "raw" } }, "max")).toBe("hour");
    expect(stats({}, "max")).toBe("hour");
    // Never finer than configured.
    expect(stats({ period: "month", group: { every: "1d", func: "max" } }, "max")).toBe("month");
    expect(stats({ period: "day", group: { every: "1mo", func: "max" } }, "max")).toBe("month");
  });

  it("keeps the period with a transform, an offset, another time zone or combined entities", () => {
    const g = { every: "1d", func: "max" as const };
    expect(stats({ group: g, transform: "EVAL:(x) => x * 2" }, "max")).toBe("hour");
    expect(stats({ group: g, offset: "-1d" }, "max")).toBe("hour");
    expect(stats({ group: g }, "max", "Europe/Berlin", "UTC")).toBe("hour");
    expect(stats({ group: g, entities: ["sensor.a", "sensor.b"], combine: "max" }, "max")).toBe("hour");
    // A sum of changes adds up the same per hour or per day, combined or not.
    expect(stats({ group: { every: "1d", func: "sum" }, entities: ["sensor.a", "sensor.b"], combine: "diff" }, "change")).toBe("day");
    expect(stats({ group: { every: "1d", func: "sum" }, entities: ["sensor.a", "sensor.b"], combine: "avg" }, "change")).toBe("hour");
  });

  it("withFetchPeriod: only for statistics sources, with each entity's default stat", () => {
    const hass = fakeHass({
      "sensor.t": { attributes: { state_class: "measurement" } },
      "sensor.m": { attributes: { state_class: "total_increasing" } },
    });
    hass.config.time_zone = "Europe/Berlin";
    const monthly = ref({ ha_entity: "sensor.t", entities: ["sensor.t"], source: "statistics", group: { every: "1mo", func: "avg" } });
    expect(withFetchPeriod(monthly, hass, "Europe/Berlin")).toEqual({ ...monthly, period: "month" });
    expect(withFetchPeriod(monthly, hass, "UTC")).toBe(monthly);
    const auto = { ...monthly, source: "auto" as const };
    expect(withFetchPeriod(auto, hass, "Europe/Berlin")).toBe(auto);
    // A meter's default stat is state: an average of states is not reduced.
    const meter = ref({ ha_entity: "sensor.m", entities: ["sensor.m"], source: "statistics", group: { every: "1d", func: "last" } });
    expect(withFetchPeriod(meter, hass, "Europe/Berlin").period).toBe("day");
    // Entities whose default stats differ keep the period.
    const mixed = ref({ ha_entity: "sensor.t", entities: ["sensor.t", "sensor.m"], combine: "sum", source: "statistics", group: { every: "1d", func: "sum" } });
    expect(withFetchPeriod(mixed, hass, "Europe/Berlin")).toBe(mixed);
  });
});

describe("statistics", () => {
  it("picks mean for measurements and state for meters", () => {
    expect(defaultStat({ attributes: { state_class: "measurement" } } as any)).toBe("mean");
    expect(defaultStat({ attributes: { state_class: "total_increasing" } } as any)).toBe("state");
    expect(defaultStat({ attributes: { state_class: "total" } } as any)).toBe("state");
    expect(defaultStat(undefined)).toBe("mean");
  });

  it("sends the HA command and maps ms and ISO timestamps", async () => {
    const hass = fakeHass({}, { "sensor.a": [{ start: 1000, end: 2000, mean: 5 }, { start: "1970-01-01T00:00:02Z", end: 3000, mean: null }] });
    const points = await fetchStatistics(hass, "sensor.a", 0, 5000, "hour", "mean");
    expect(hass.ws[0]).toEqual({
      type: "recorder/statistics_during_period",
      start_time: new Date(0).toISOString(),
      end_time: new Date(5000).toISOString(),
      statistic_ids: ["sensor.a"],
      period: "hour",
      types: ["mean"],
    });
    // Values sit in the middle of their period.
    expect(points).toEqual([
      [1500, 5],
      [2500, null],
    ]);
  });
});

describe("SeriesSource", () => {
  const range = { start: NOW - 30 * 24 * H, end: NOW };

  it("auto: backfills from statistics when history starts after the range start", async () => {
    const hass = fakeHass({ "sensor.a": { attributes: { state_class: "measurement" } } }, { "sensor.a": [{ start: range.start, end: range.start + H, mean: 7 }] });
    const changes = vi.fn();
    const src = new SeriesSource(() => hass, ref({}), range, true, changes);
    src.start();
    await flush();
    hass.emit({ states: { "sensor.a": [{ s: "9", lu: (NOW - 10 * 24 * H) / 1000 }] } });
    // History is there, but the source is not loaded until the backfill arrives (no half-filled first chart).
    expect(src.loaded).toBe(false);
    await flush();
    await flush();
    expect(src.loaded).toBe(true);
    expect(hass.ws[0].types).toEqual(["mean"]);
    expect(hass.ws[0].end_time).toBe(new Date(NOW - 10 * 24 * H).toISOString());
    expect(src.samples).toEqual([
      [range.start + H / 2, 7],
      [NOW - 10 * 24 * H, 9],
    ]);
    src.stop();
  });

  it("auto: trimming the history to the moving span backfills nothing again", async () => {
    const hass = fakeHass({ "sensor.a": { attributes: { state_class: "measurement" } } }, { "sensor.a": [{ start: range.start, end: range.start + H, mean: 7 }] });
    const src = new SeriesSource(() => hass, ref({}), range, true, () => undefined);
    src.start();
    await flush();
    hass.emit({ states: { "sensor.a": [{ s: "9", lu: (NOW - 10 * 24 * H) / 1000 }, { s: "8", lu: (NOW - 5 * 24 * H) / 1000 }] } });
    await flush();
    await flush();
    expect(hass.ws).toHaveLength(1);
    // The span moved on: the feed forgets the first state, so the history now starts later.
    src.trim(NOW - 4 * 24 * H);
    hass.emit({ states: { "sensor.a": [{ s: "10", lu: NOW / 1000 }] } });
    await flush();
    await flush();
    expect(hass.ws).toHaveLength(1);
    expect(src.loaded).toBe(true);
    src.stop();
  });

  it("auto: no backfill without state_class or when history covers the range", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    const src = new SeriesSource(() => hass, ref({}), range, true, () => undefined);
    src.start();
    await flush();
    hass.emit({ states: { "sensor.a": [{ s: "9", lu: (NOW - 10 * 24 * H) / 1000 }] } });
    await flush();
    expect(hass.ws).toHaveLength(0);
    src.stop();
  });

  it("rolling spans stay live although 'now' is already in the past (regression)", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    const src = new SeriesSource(() => hass, ref({}), { start: NOW - H, end: NOW - 5 }, true, () => undefined);
    src.start();
    await flush();
    expect(hass.subs[0].end_time).toBeUndefined();
    src.stop();
  });

  it("without live refresh the history ends now: no stream of changes nothing draws", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    const src = new SeriesSource(() => hass, ref({}), { start: NOW - H, end: NOW + H }, false, () => undefined);
    src.start();
    await flush();
    expect(hass.subs[0].end_time).toBe(new Date(Math.ceil(NOW / 60_000) * 60_000).toISOString());
    src.stop();
  });

  it("without live refresh a rolling span ends at the next full minute, so cards share the request", async () => {
    vi.setSystemTime(NOW + 1234);
    const hass = fakeHass({ "sensor.a": {} });
    const src = new SeriesSource(() => hass, ref({}), { start: NOW - H, end: NOW + 1230 }, false, () => undefined);
    src.start();
    await flush();
    expect(hass.subs[0].end_time).toBe(new Date(NOW + 60_000).toISOString());
    src.stop();
  });

  it("a series shifted back on a span ending later (today vs. yesterday) ends where its window ends", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    const today = { start: NOW - 12 * H, end: NOW + 12 * H };
    const src = new SeriesSource(() => hass, ref({ offset: "-1d" }), today, true, () => undefined);
    src.start();
    await flush();
    // Yesterday's window is over: no stream of today's changes that would only be shifted into tomorrow.
    expect(hass.subs[0].end_time).toBe(new Date(NOW - 12 * H).toISOString());
    src.stop();
  });

  it("past ranges request an end time", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    const src = new SeriesSource(() => hass, ref({}), { start: NOW - 48 * H, end: NOW - 24 * H }, true, () => undefined);
    src.start();
    await flush();
    expect(hass.subs[0].end_time).toBe(new Date(NOW - 24 * H).toISOString());
    src.stop();
  });

  it("offset shifts the requested range", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    const src = new SeriesSource(() => hass, ref({ offset: "-1d" }), { start: NOW - H, end: NOW }, true, () => undefined);
    src.start();
    await flush();
    expect(hass.subs[0].start_time).toBe(new Date(NOW - 25 * H).toISOString());
    // A rolling span: yesterday's line moves along with it, so the subscription stays open.
    expect(hass.subs[0].end_time).toBeUndefined();
    src.stop();
    // A past range shifted back ends where it ends.
    const past = new SeriesSource(() => hass, ref({ offset: "-1d" }), { start: NOW - 48 * H, end: NOW - 24 * H }, true, () => undefined);
    past.start();
    await flush();
    expect(hass.subs[1].end_time).toBe(new Date(NOW - 48 * H).toISOString());
    past.stop();
  });

  it("statistics: polls at the period pace, uses state for meters", async () => {
    const hass = fakeHass({ "sensor.a": { attributes: { state_class: "total_increasing" } } }, { "sensor.a": [] });
    const src = new SeriesSource(() => hass, ref({ source: "statistics", period: "5minute" }), range, true, () => undefined);
    src.start();
    await flush();
    expect(hass.ws[0].types).toEqual(["state"]);
    expect(src.stepData).toBe(false);
    vi.advanceTimersByTime(300_000);
    await flush();
    expect(hass.ws).toHaveLength(2);
    src.stop();
    vi.advanceTimersByTime(600_000);
    expect(hass.ws).toHaveLength(2);
  });

  it("statistics without live refresh load once", async () => {
    const hass = fakeHass({ "sensor.a": {} }, { "sensor.a": [] });
    const src = new SeriesSource(() => hass, ref({ source: "statistics" }), range, false, () => undefined);
    src.start();
    vi.advanceTimersByTime(10 * H);
    await flush();
    expect(hass.ws).toHaveLength(1);
    src.stop();
  });

  it("statistics of a rolling span: each poll moves the window to now", async () => {
    const hass = fakeHass({ "sensor.a": {} }, { "sensor.a": [] });
    const src = new SeriesSource(() => hass, ref({ source: "statistics", period: "hour" }), range, true, () => undefined);
    src.start();
    await flush();
    expect(hass.ws[0]).toMatchObject({ start_time: new Date(NOW - 30 * D).toISOString(), end_time: new Date(NOW).toISOString() });
    vi.advanceTimersByTime(2 * H);
    await flush();
    // The recorder only returns periods starting before end_time: a window fixed at page load never shows new ones.
    expect(hass.ws.at(-1)).toMatchObject({ start_time: new Date(NOW + 2 * H - 30 * D).toISOString(), end_time: new Date(NOW + 2 * H).toISOString() });
    src.stop();
  });

  it("statistics of a rolling span with offset: the shifted window moves too", async () => {
    const hass = fakeHass({ "sensor.a": {} }, { "sensor.a": [] });
    const src = new SeriesSource(() => hass, ref({ source: "statistics", period: "hour", offset: "-1d" }), range, true, () => undefined);
    src.start();
    vi.advanceTimersByTime(H);
    await flush();
    expect(hass.ws.at(-1)).toMatchObject({ end_time: new Date(NOW + H - D).toISOString() });
    src.stop();
  });

  it("statistics of a fixed span reaching into the future keep their window", async () => {
    const hass = fakeHass({ "sensor.a": {} }, { "sensor.a": [] });
    // E.g. span {start: day}: today from midnight to midnight; new periods fall inside it anyway.
    const today = { start: NOW - 12 * H, end: NOW + 12 * H };
    const src = new SeriesSource(() => hass, ref({ source: "statistics", period: "hour" }), today, true, () => undefined);
    src.start();
    vi.advanceTimersByTime(2 * H);
    await flush();
    expect(hass.ws.at(-1)).toMatchObject({ start_time: new Date(NOW - 12 * H).toISOString(), end_time: new Date(NOW + 12 * H).toISOString() });
    src.stop();
  });

  it("missing entity: error, no subscription", () => {
    const hass = fakeHass();
    const changes = vi.fn();
    const src = new SeriesSource(() => hass, ref({}), range, true, changes);
    src.start();
    expect(src.missing).toBe(true);
    expect(src.error).toContain("not found");
    expect(hass.subs).toHaveLength(0);
    expect(changes).toHaveBeenCalled();
  });
});

describe("MappedSource and CombinedSource", () => {
  it("source state maps the state object and follows the entity", () => {
    const hass = fakeHass({ "sensor.p": { attributes: { prices: [{ t: NOW + H, v: 2 }, { t: NOW, v: 1 }] } } });
    let changes = 0;
    const src = createSource(() => hass, ref({ ha_entity: "sensor.p", source: "state", map: "EVAL:x" }), { start: NOW, end: NOW + D }, true, () => changes++, (s: any) =>
      s.attributes.prices.map((p: any) => [p.t, p.v]),
    );
    src.start();
    expect(src.samples).toEqual([[NOW, 1], [NOW + H, 2]]);
    src.hassChanged!(hass);
    expect(changes).toBe(1);
    hass.states["sensor.p"] = { ...hass.states["sensor.p"], attributes: { prices: [{ t: NOW, v: 5 }] } };
    src.hassChanged!(hass);
    expect(src.samples).toEqual([[NOW, 5]]);
    expect(changes).toBe(2);
  });

  it("source service calls the service with return_response and polls", async () => {
    const hass = fakeHass({ "weather.home": {} }, { response: { "weather.home": { forecast: [{ datetime: "2026-11-28T13:00:00Z", temperature: 3 }] } } } as any);
    const r = ref({ ha_entity: "weather.home", source: "service", service: "weather.get_forecasts", service_data: { type: "hourly" }, map: "EVAL:x", refresh: "30m" });
    const src = createSource(() => hass, r, { start: NOW, end: NOW + D }, true, () => undefined, (res: any) =>
      res["weather.home"].forecast.map((f: any) => [f.datetime, f.temperature]),
    );
    src.start();
    await flush();
    expect(hass.ws[0]).toEqual({
      type: "call_service",
      domain: "weather",
      service: "get_forecasts",
      service_data: { type: "hourly" },
      target: { entity_id: ["weather.home"] },
      return_response: true,
    });
    expect(src.samples).toEqual([[Date.parse("2026-11-28T13:00:00Z"), 3]]);
    vi.advanceTimersByTime(30 * 60_000);
    await flush();
    expect(hass.ws).toHaveLength(2);
    src.stop();
  });

  it("identical service calls of several series share one call; each map gets its own copy", async () => {
    const hass = fakeHass({ "calendar.waste": {} }, { response: { "calendar.waste": { events: [{ start: "2026-11-29T00:00:00Z", summary: "Paper" }] } } } as any);
    const r = ref({ ha_entity: "calendar.waste", source: "service", service: "calendar.get_events", service_data: { duration: { days: 28 } }, map: "EVAL:x" });
    const maps: unknown[] = [];
    const sources = [0, 1, 2].map(() =>
      createSource(() => hass, r, { start: NOW, end: NOW + D }, true, () => undefined, (res: any) => {
        maps.push(res);
        const events = res["calendar.waste"].events;
        events.push({ start: "2026-11-30T00:00:00Z", summary: "changed" });
        return events.map((e: any) => [e.start, 1]);
      }),
    );
    sources.forEach((src) => src.start());
    await flush();
    expect(hass.ws).toHaveLength(1);
    // Every map saw the response as the service sent it, not what another map changed in it.
    expect(sources.map((src) => src.samples.length)).toEqual([2, 2, 2]);
    expect(new Set(maps).size).toBe(3);
    // Other data, another call; after the reuse time, the same call again.
    const other = createSource(() => hass, { ...r, service_data: { duration: { days: 1 } } }, { start: NOW, end: NOW + D }, true, () => undefined, () => []);
    other.start();
    await flush();
    expect(hass.ws).toHaveLength(2);
    vi.advanceTimersByTime(60_000);
    const later = createSource(() => hass, r, { start: NOW, end: NOW + D }, false, () => undefined, () => []);
    later.start();
    await flush();
    expect(hass.ws).toHaveLength(3);
    [...sources, other, later].forEach((src) => src.stop());
  });

  it("a failed service call is not reused", async () => {
    const hass = fakeHass({ "weather.home": {} });
    let fail = true;
    hass.callWS = async (msg: any) => {
      hass.ws.push(msg);
      if (fail) throw new Error("busy");
      return { response: {} } as any;
    };
    const r = ref({ ha_entity: "weather.home", source: "service", service: "weather.get_forecasts", map: "EVAL:x", refresh: "manual" });
    const first = createSource(() => hass, r, { start: NOW, end: NOW + D }, true, () => undefined, () => []);
    first.start();
    await flush();
    expect(first.error).toBe("weather.get_forecasts: busy");
    fail = false;
    const second = createSource(() => hass, r, { start: NOW, end: NOW + D }, true, () => undefined, () => []);
    second.start();
    await flush();
    expect(hass.ws).toHaveLength(2);
    expect(second.error).toBeUndefined();
  });

  it("source service sends computed service_data", async () => {
    const hass = fakeHass({ "weather.home": {} }, { response: { "weather.home": { forecast: [] } } } as any);
    const r = ref({ ha_entity: "weather.home", source: "service", service: "weather.get_forecasts", map: "EVAL:x" });
    const src = createSource(() => hass, r, { start: NOW, end: NOW + D }, false, () => undefined, () => [], (h: any) => ({ type: h.language === "en" ? "daily" : "hourly" }));
    src.start();
    await flush();
    expect(hass.ws[0].service_data).toEqual({ type: "daily" });
  });

  it("combines several entities into one source", () => {
    const hass = fakeHass({ "sensor.a": {}, "sensor.b": {} });
    const src = createSource(() => hass, ref({ ha_entity: "sensor.a", entities: ["sensor.a", "sensor.b"], combine: "sum" }), { start: NOW - H, end: NOW }, true, () => undefined);
    src.start();
    expect(hass.subs.map((s) => s.entity_ids)).toEqual([["sensor.a"], ["sensor.b"]]);
    hass.emit({ states: { "sensor.a": [{ s: "1", lu: (NOW - H) / 1000 }], "sensor.b": [{ s: "2", lu: (NOW - H) / 1000 }] } });
    expect(src.samples).toEqual([[NOW - H, 3]]);
    src.stop();
  });
});

describe("PastData", () => {
  const onChange = () => undefined;
  it("loads history before the span once, then refetches when the window needs more or other detail", async () => {
    const hass = fakeHass({ "sensor.a": { attributes: { state_class: "measurement" } } }, { "sensor.a": [{ start: NOW - 30 * D, end: NOW - 30 * D + H, mean: 4 }] });
    const past = new PastData(() => hass, ref({}), NOW - D, onChange);
    const loading = past.load(NOW - 2 * D, NOW, D);
    await flush();
    expect(past.loading).toBe(true);
    expect(hass.subs[0]).toMatchObject({ entity_ids: ["sensor.a"], end_time: new Date(NOW - D).toISOString() });
    hass.emit({ states: { "sensor.a": [{ s: "7", lu: (NOW - 2 * D) / 1000 }] } });
    await loading;
    expect(past.loading).toBe(false);
    expect(past.samples).toEqual([[NOW - 2 * D, 7]]);
    expect(hass.unsubs).toBe(1);
    // Inside what is loaded: nothing to do.
    await past.load(NOW - 1.5 * D, NOW, D);
    expect(hass.subs).toHaveLength(1);
    // A window over 7 days: hourly statistics instead of history.
    await past.load(NOW - 30 * D, NOW, 20 * D);
    expect(hass.ws.at(-1)).toMatchObject({ type: "recorder/statistics_during_period", period: "hour", types: ["mean"] });
    expect(past.samples).toEqual([[NOW - 30 * D + H / 2, 4]]);
    await past.load(NOW - 300 * D, NOW, 200 * D);
    expect(hass.ws.at(-1)).toMatchObject({ period: "day" });
  });

  it("fills purged history from statistics and keeps the source of statistics references", async () => {
    const hass = fakeHass({ "sensor.a": { attributes: { state_class: "measurement" } } }, { "sensor.a": [{ start: NOW - 20 * D, end: NOW - 20 * D + H, mean: 1 }] });
    const past = new PastData(() => hass, ref({}), NOW - D, onChange);
    const loading = past.load(NOW - 20 * D, NOW, 6 * D);
    await flush();
    hass.emit({ states: { "sensor.a": [{ s: "5", lu: (NOW - 10 * D) / 1000 }] } });
    await loading;
    expect(past.samples).toEqual([[NOW - 20 * D + H / 2, 1], [NOW - 10 * D, 5]]);

    const stats = new PastData(() => hass, ref({ source: "statistics", period: "day", stat: "max" }), NOW - D, onChange);
    await stats.load(NOW - 3 * D, NOW, D);
    expect(hass.ws.at(-1)).toMatchObject({ period: "day", types: ["max"] });
    // Nothing before the span: no request.
    const n = hass.ws.length;
    await stats.load(NOW, NOW + D, D);
    expect(hass.ws).toHaveLength(n);
  });

  it("forgets a failed load so the next window tries again", async () => {
    const hass = fakeHass({ "sensor.a": {} });
    hass.callWS = async () => {
      throw new Error("offline");
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const past = new PastData(() => hass, ref({ source: "statistics" }), NOW - D, onChange);
    await past.load(NOW - 2 * D, NOW, D);
    await past.load(NOW - 2 * D, NOW, D);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("source error paths", () => {
  it("mapped sources report missing entities, service errors and map errors", async () => {
    const hass = fakeHass({ "weather.home": {} });
    const missing = createSource(() => hass, ref({ ha_entity: "weather.gone", source: "state", map: "EVAL:x" }), { start: NOW, end: NOW + D }, true, () => undefined, () => []);
    missing.start();
    expect(missing).toMatchObject({ missing: true, loaded: true, error: "entity weather.gone not found" });

    hass.callWS = async () => {
      throw new Error("not allowed");
    };
    const svc = createSource(() => hass, ref({ ha_entity: "weather.home", source: "service", service: "weather.get_forecasts", map: "EVAL:x", refresh: "manual" }), { start: NOW, end: NOW + D }, true, () => undefined, () => []);
    svc.start();
    await flush();
    expect(svc.error).toBe("weather.get_forecasts: not allowed");
    svc.stop();

    const bad = createSource(() => hass, ref({ ha_entity: "weather.home", source: "state", map: "EVAL:x" }), { start: NOW, end: NOW + D }, false, () => undefined, () => {
      throw new Error("oops");
    });
    bad.start();
    expect(bad.error).toBe("map: oops");
    // Not live: later states are ignored.
    hass.states["weather.home"] = { ...hass.states["weather.home"], state: "rainy" };
    bad.hassChanged!(hass);
    expect(bad.error).toBe("map: oops");
    bad.trim(0);
  });

  it("combined sources report the state of their parts", () => {
    const hass = fakeHass({ "sensor.a": {} });
    const src = createSource(() => hass, ref({ ha_entity: "sensor.a", entities: ["sensor.a", "sensor.b"], combine: "avg" }), { start: NOW - H, end: NOW }, true, () => undefined);
    src.start();
    expect(src).toMatchObject({ missing: true, error: "entity sensor.b not found", stepData: true, loaded: false });
    hass.emit({ states: { "sensor.a": [{ s: "4", lu: (NOW - H) / 1000 }] } });
    expect(src.loaded).toBe(true);
    expect(src.samples).toEqual([[NOW - H, 4]]);
    src.trim(NOW);
    src.stop();
  });
});
