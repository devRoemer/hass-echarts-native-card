// Shared in-memory store: identical history requests from several cards share one subscription, identical
// statistics requests one call.

import type { Period, Stat } from "./config";
import { HistoryFeed, type HistoryFeedKey } from "./sources/history";
import { fetchStatistics } from "./sources/statistics";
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
 * `fetchStatistics`, shared between cards: identical requests (entity, period, stat, range to the minute) made
 * within STATISTICS_REUSE get the same answer. Statistics change at most every 5 minutes, so nothing goes stale.
 */
export function fetchStatisticsShared(hass: HomeAssistant, entityId: string, start: number, end: number, period: Period, stat: Stat): Promise<Point[]> {
  const now = Date.now();
  for (const [k, v] of statistics) if (now - v.at > STATISTICS_REUSE) statistics.delete(k);
  const key = JSON.stringify([entityId, period, stat, Math.floor(start / 60_000), Math.floor(end / 60_000)]);
  const hit = statistics.get(key);
  if (hit) return hit.result;
  const result = fetchStatistics(hass, entityId, start, end, period, stat);
  statistics.set(key, { at: now, result });
  // A failed request is not reused.
  result.catch(() => statistics.delete(key));
  return result;
}

/** For tests. */
export const _clearStatistics = () => statistics.clear();
