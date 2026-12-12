// Shared in-memory store: identical history requests from several cards share one subscription, identical
// statistics requests one call, and statistics requests for the same range made together one call for all entities.

import type { Period, Stat } from "./config";
import { HistoryFeed, type HistoryFeedKey } from "./sources/history";
import { fetchStatisticsMany } from "./sources/statistics";
import type { HomeAssistant, Point } from "./types";

const feeds = new Map<string, HistoryFeed>();

/** Rolling spans move, so starts are rounded to the minute to let cards with the same span share a feed. */
const keyOf = (k: HistoryFeedKey) => JSON.stringify([k.entityId, k.attribute ?? null, Math.floor(k.start / 60_000), k.end ?? null]);

export interface FeedHandle {
  feed: HistoryFeed;
  /** This card needs no points before `before` any more (the feed keeps what other cards still need). */
  trim(before: number): void;
  release(): void;
}

export function acquireHistory(hass: HomeAssistant, key: HistoryFeedKey, onChange: () => void): FeedHandle {
  const id = keyOf(key);
  let feed = feeds.get(id);
  if (!feed) {
    feed = new HistoryFeed(hass, { ...key, start: Math.floor(key.start / 60_000) * 60_000 });
    feeds.set(id, feed);
    feed.start();
  }
  // A listener of its own per card: onChange may be shared, the trim limit is not.
  const listener = () => onChange();
  const unlisten = feed.listen(listener);
  if (feed.loaded) queueMicrotask(onChange);
  const f = feed;
  return {
    feed: f,
    trim: (before) => f.trimFor(listener, before),
    release() {
      unlisten();
      if (f.listenerCount === 0) {
        f.stop();
        feeds.delete(id);
      }
    },
  };
}

/** For tests. */
export const _feedCount = () => feeds.size;

/** Same statistics request from several cards within this time → one WebSocket call. */
const STATISTICS_REUSE = 60_000;
const statistics = new Map<string, { at: number; result: Promise<Point[]> }>();

/**
 * Requests for the same range, period and stat made in the same task (the series of a card start together) go out as
 * one WebSocket call with all their statistic ids.
 */
interface Batch {
  hass: HomeAssistant;
  start: number;
  end: number;
  period: Period;
  stat: Stat;
  waiting: Map<string, { resolve: (p: Point[]) => void; reject: (e: unknown) => void }>;
}
const batches = new Map<string, Batch>();

function requestBatched(hass: HomeAssistant, entityId: string, start: number, end: number, period: Period, stat: Stat): Promise<Point[]> {
  const key = JSON.stringify([period, stat, start, end]);
  let batch = batches.get(key);
  if (!batch) {
    const b: Batch = { hass, start, end, period, stat, waiting: new Map() };
    batch = b;
    batches.set(key, b);
    queueMicrotask(() => {
      batches.delete(key);
      const ids = [...b.waiting.keys()];
      fetchStatisticsMany(b.hass, ids, b.start, b.end, b.period, b.stat).then(
        (rows) => b.waiting.forEach((w, id) => w.resolve(rows[id])),
        (e) => b.waiting.forEach((w) => w.reject(e)),
      );
    });
  }
  const waiting = batch.waiting;
  return new Promise((resolve, reject) => waiting.set(entityId, { resolve, reject }));
}

/**
 * Statistics shared between cards: identical requests (entity, period, stat, range to the minute) made within
 * STATISTICS_REUSE get the same answer. Statistics change at most every 5 minutes, so nothing goes stale.
 */
export function fetchStatisticsShared(hass: HomeAssistant, entityId: string, start: number, end: number, period: Period, stat: Stat): Promise<Point[]> {
  const now = Date.now();
  for (const [k, v] of statistics) if (now - v.at > STATISTICS_REUSE) statistics.delete(k);
  const key = JSON.stringify([entityId, period, stat, Math.floor(start / 60_000), Math.floor(end / 60_000)]);
  const hit = statistics.get(key);
  if (hit) return hit.result;
  const result = requestBatched(hass, entityId, start, end, period, stat);
  statistics.set(key, { at: now, result });
  // A failed request is not reused.
  result.catch(() => statistics.delete(key));
  return result;
}

/** For tests. */
export const _clearStatistics = () => {
  statistics.clear();
  batches.clear();
};
