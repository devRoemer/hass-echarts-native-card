// Keeps the data of one time-series reference current: history (live), statistics (polled), auto (history +
// statistics backfill), several entities combined, or a state/service response turned into a series by `map`.

import type { DataRef } from "./config";
import { combineSamples } from "./pipeline/combine";
import { acquireHistory, fetchStatisticsShared, type FeedHandle } from "./store";
import { defaultStat, hasStatistics, refreshInterval } from "./sources/statistics";
import { parseDuration, type Range } from "./time";
import { HistoryFeed } from "./sources/history";
import type { HomeAssistant, Point, Sample } from "./types";

/** History older than this after the range start counts as "purged" and is backfilled from statistics. */
const BACKFILL_TOLERANCE = 5 * 60_000;
const OPEN_END_TOLERANCE = 60_000;

/** What the card needs from the data behind one reference. */
export interface DataSource {
  readonly ref: DataRef;
  /** Raw samples in fetch time (before offset shift). */
  readonly samples: Sample[];
  /** True for state history: a value holds until the next one. */
  readonly stepData: boolean;
  readonly loaded: boolean;
  readonly error?: string;
  /** An entity did not exist when the source started. */
  readonly missing: boolean;
  start(): void;
  stop(): void;
  trim(rangeStart: number): void;
  /** Called with every new hass object (state sources follow their entity). */
  hassChanged?(hass: HomeAssistant): void;
}

/** A reference for one of the entities of a combined reference. */
export const refFor = (ref: DataRef, entity: string): DataRef => ({ ...ref, ha_entity: entity, entities: [entity] });

/** The source for a reference: mapped state/service, several entities combined, or one entity. */
export function createSource(
  hass: () => HomeAssistant,
  ref: DataRef,
  range: Range,
  live: boolean,
  onChange: () => void,
  map?: (x: unknown, hass: unknown) => unknown,
  serviceData?: (hass: unknown) => Record<string, unknown>,
): DataSource {
  if (ref.source === "state" || ref.source === "service") return new MappedSource(hass, ref, live, onChange, map!, serviceData);
  if (ref.entities.length > 1) return new CombinedSource(hass, ref, range, live, onChange);
  return new SeriesSource(hass, ref, range, live, onChange);
}

export class SeriesSource implements DataSource {
  /** Raw samples in fetch time (before offset shift). */
  samples: Sample[] = [];
  /** True while the samples come from state history (step data). */
  stepData = true;
  loaded = false;
  error?: string;
  /** The entity did not exist when the source started. */
  missing = false;

  private feed?: FeedHandle;
  private stats: Point[] = [];
  private backfillFor?: number;
  private backfilling = false;
  /** Counts statistics requests: the answer of an older one that comes late is dropped. */
  private statisticsRequest = 0;
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;

  constructor(
    private hass: () => HomeAssistant,
    readonly ref: DataRef,
    private range: Range,
    private live: boolean,
    private onChange: () => void,
  ) {}

  private get offset(): number {
    return this.ref.offset ? parseDuration(this.ref.offset) : 0;
  }

  start(): void {
    const hass = this.hass();
    if (!hass.states[this.ref.ha_entity]) {
      this.missing = true;
      this.error = `entity ${this.ref.ha_entity} not found`;
      this.loaded = true;
      this.onChange();
      return;
    }
    const start = this.range.start + this.offset;
    const end = this.range.end + this.offset;
    if (this.ref.source === "statistics") {
      this.stepData = false;
      void this.loadStatistics(start, end);
      if (this.live) {
        // A rolling span ends "now": each poll moves the window along, since the recorder only returns periods that
        // start before end_time. A span ending in the future (e.g. today) already covers the new periods.
        const rolling = Math.abs(this.range.end - Date.now()) <= OPEN_END_TOLERANCE;
        const startedAt = Date.now();
        this.timer = setInterval(() => {
          const moved = rolling ? Date.now() - startedAt : 0;
          void this.loadStatistics(start + moved, end + moved);
        }, refreshInterval(this.ref.period));
      }
      return;
    }
    // Rolling spans end "now", which is already a few ms in the past here; such ranges must stay live. Without live
    // refresh (manual, every 10m) the history up to now is enough: a subscription would stream every change into a
    // feed that nothing draws or trims until the next refresh. Up to the next full minute, so cards share the request.
    // A series shifted back (offset -1d) of a rolling span moves along too, its fetch end in the past or not; shifted
    // back on a fixed span (today vs. yesterday) its window ends in the past and never changes.
    const rolling = Math.abs(this.range.end - Date.now()) <= OPEN_END_TOLERANCE;
    const openEnded = rolling || end >= Date.now() - OPEN_END_TOLERANCE;
    const until = !openEnded ? end : this.live ? undefined : Math.ceil(Math.min(end, Date.now()) / 60_000) * 60_000;
    this.feed = acquireHistory(hass, { entityId: this.ref.ha_entity, attribute: this.ref.attribute, start, end: until }, () => this.onFeed(start));
  }

  private onFeed(start: number): void {
    if (!this.feed) return;
    const feed = this.feed.feed;
    this.error = feed.error;
    if (this.ref.source === "auto" && this.ref.attribute === undefined) this.maybeBackfill(start, feed.points);
    this.samples = this.stats.length ? [...this.stats.filter((p) => p[0] < (feed.points[0]?.[0] ?? Infinity)), ...feed.points] : feed.points;
    // Not loaded while the older part is still coming from statistics, so the first chart shows the whole span.
    this.loaded = feed.loaded && !this.backfilling;
    this.onChange();
  }

  private maybeBackfill(start: number, points: Sample[]): void {
    const first = points[0]?.[0] ?? Date.now();
    // Again only when the history starts earlier than before (its first answer may be incomplete). Trimming the feed
    // to the moving span starts it later; that is no gap, and a new request would reach further back with every trim.
    if (first <= start + BACKFILL_TOLERANCE || (this.backfillFor !== undefined && first >= this.backfillFor)) return;
    const stateObj = this.hass().states[this.ref.ha_entity];
    if (!hasStatistics(stateObj)) return;
    this.backfillFor = first;
    this.backfilling = true;
    fetchStatisticsShared(this.hass(), this.ref.ha_entity, start, first, this.ref.period, this.ref.stat ?? defaultStat(stateObj))
      .then((stats) => {
        this.stats = stats;
      })
      .catch((e) => console.warn("hass-echarts-native-card: statistics backfill failed", e))
      .finally(() => {
        this.backfilling = false;
        if (!this.stopped) this.onFeed(start);
      });
  }

  private async loadStatistics(start: number, end: number): Promise<void> {
    // Polls can overlap on a slow server: only the newest request's answer counts, an older one must not replace it.
    const request = ++this.statisticsRequest;
    let samples: Sample[] | undefined;
    let error: string | undefined;
    try {
      const stateObj = this.hass().states[this.ref.ha_entity];
      samples = await fetchStatisticsShared(this.hass(), this.ref.ha_entity, start, end, this.ref.period, this.ref.stat ?? defaultStat(stateObj));
    } catch (e: any) {
      error = e?.message ?? String(e);
    }
    if (this.stopped || request !== this.statisticsRequest) return;
    if (samples) this.samples = samples;
    this.error = error;
    this.loaded = true;
    this.onChange();
  }

  /** Lets the shared feed forget samples the displayed range no longer needs. */
  trim(rangeStart: number): void {
    this.feed?.trim(rangeStart + this.offset);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
    this.feed?.release();
    this.feed = undefined;
  }
}

/** Several entities, each with its own source, combined into one series (`combine`). */
export class CombinedSource implements DataSource {
  private parts: SeriesSource[];
  private cache?: Sample[];

  constructor(
    hass: () => HomeAssistant,
    readonly ref: DataRef,
    range: Range,
    live: boolean,
    onChange: () => void,
  ) {
    this.parts = ref.entities.map(
      (e) =>
        new SeriesSource(hass, refFor(ref, e), range, live, () => {
          this.cache = undefined;
          onChange();
        }),
    );
  }

  get samples(): Sample[] {
    this.cache ??= combineSamples(
      this.parts.map((p) => p.samples),
      this.ref.combine,
    );
    return this.cache;
  }
  get stepData(): boolean {
    return this.parts.every((p) => p.stepData);
  }
  get loaded(): boolean {
    return this.parts.every((p) => p.loaded);
  }
  get error(): string | undefined {
    return this.parts.find((p) => p.error)?.error;
  }
  get missing(): boolean {
    return this.parts.some((p) => p.missing);
  }
  start(): void {
    this.parts.forEach((p) => p.start());
  }
  stop(): void {
    this.parts.forEach((p) => p.stop());
  }
  trim(rangeStart: number): void {
    // Combining is redone only when a part dropped points (trim runs on every render; combining sorts all times).
    const before = this.parts.map((p) => [p.samples, p.samples.length] as const);
    this.parts.forEach((p) => p.trim(rangeStart));
    if (this.parts.some((p, i) => p.samples !== before[i][0] || p.samples.length !== before[i][1])) this.cache = undefined;
  }
}

/** Default polling of `source: service`. */
const SERVICE_REFRESH = 15 * 60_000;

/** `[t, y]` pairs (t: ms, ISO string or Date) or `{x, y}` objects from `map` → samples, sorted by time. */
export function toSamples(value: unknown): Sample[] {
  if (!Array.isArray(value)) throw new Error("map must return an array of [time, value] pairs");
  const time = (t: unknown) => (typeof t === "number" ? t : t instanceof Date ? t.getTime() : typeof t === "string" ? Date.parse(t) : NaN);
  const out: Sample[] = [];
  for (const item of value) {
    const [t, y] = Array.isArray(item) ? item : item && typeof item === "object" ? [(item as any).x, (item as any).y] : [NaN, null];
    const ms = time(t);
    if (!Number.isFinite(ms)) continue;
    out.push([ms, typeof y === "number" || typeof y === "string" ? y : y === null || y === undefined ? null : Number(y)]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * A series computed by `map` from the entity's state object (`source: state`, e.g. a forecast in an attribute;
 * follows the entity) or from a service response (`source: service`, e.g. weather.get_forecasts; polled every
 * `refresh`, default 15 minutes).
 */
export class MappedSource implements DataSource {
  samples: Sample[] = [];
  readonly stepData = false;
  loaded = false;
  error?: string;
  missing = false;
  private lastState?: unknown;
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;

  constructor(
    private hass: () => HomeAssistant,
    readonly ref: DataRef,
    private live: boolean,
    private onChange: () => void,
    private map: (x: unknown, hass: unknown) => unknown,
    private serviceData: (hass: unknown) => Record<string, unknown> = () => this.ref.service_data ?? {},
  ) {}

  start(): void {
    const hass = this.hass();
    if (this.ref.entities.some((e) => !hass.states[e])) {
      this.missing = true;
      this.error = `entity ${this.ref.entities.find((e) => !hass.states[e])} not found`;
      this.loaded = true;
      this.onChange();
      return;
    }
    if (this.ref.source === "state") {
      this.hassChanged(hass);
      return;
    }
    void this.callService();
    const every = this.ref.refresh && this.ref.refresh !== "live" && this.ref.refresh !== "manual" ? parseDuration(this.ref.refresh) : SERVICE_REFRESH;
    if (this.live && this.ref.refresh !== "manual") this.timer = setInterval(() => void this.callService(), every);
  }

  hassChanged(hass: HomeAssistant): void {
    if (this.ref.source !== "state" || this.missing || this.stopped) return;
    const stateObj = hass.states[this.ref.ha_entity];
    if (stateObj === this.lastState) return;
    if (this.loaded && !this.live) return;
    this.lastState = stateObj;
    this.apply(() => this.map(stateObj, hass));
  }

  private async callService(): Promise<void> {
    const [domain, service] = this.ref.service!.split(".");
    let response: unknown;
    try {
      const result = await this.hass().callWS<{ response?: unknown }>({
        type: "call_service",
        domain,
        service,
        service_data: this.serviceData(this.hass()),
        target: { entity_id: this.ref.entities },
        return_response: true,
      });
      response = result?.response;
    } catch (e: any) {
      if (this.stopped) return;
      this.error = `${this.ref.service}: ${e?.message ?? String(e)}`;
      this.loaded = true;
      this.onChange();
      return;
    }
    if (!this.stopped) this.apply(() => this.map(response, this.hass()));
  }

  private apply(compute: () => unknown): void {
    try {
      this.samples = toSamples(compute());
      this.error = undefined;
    } catch (e: any) {
      this.error = `map: ${e?.message ?? String(e)}`;
    }
    this.loaded = true;
    this.onChange();
  }

  trim(): void {}

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }
}

/** Zoomed out further than this, `source: auto` shows the part before the span from statistics, not state history. */
const PAST_HISTORY_LIMIT = 7 * 86_400_000;

/** A past range that does not arrive within this time counts as failed (the zoom stops waiting for it). */
const PAST_TIMEOUT = 60_000;

/** State history of a past range, fetched once (not live). */
function fetchHistoryOnce(hass: HomeAssistant, entityId: string, attribute: string | undefined, start: number, end: number): Promise<Sample[]> {
  return new Promise((resolve, reject) => {
    const feed = new HistoryFeed(hass, { entityId, attribute, start, end });
    const done = () => {
      clearTimeout(timer);
      unlisten();
      feed.stop();
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error("history request timed out"));
    }, PAST_TIMEOUT);
    const unlisten = feed.listen(() => {
      done();
      if (feed.error) reject(new Error(feed.error));
      else resolve(feed.points);
    });
    feed.start();
  });
}

/**
 * Data before the span, loaded when the chart is zoomed or panned out of it. Not live: the past does not change.
 * Statistics refs load statistics; history refs load history; auto loads history (statistics where it is purged)
 * up to PAST_HISTORY_LIMIT of view, statistics beyond that (hourly, daily past 120 days).
 */
export class PastData {
  /** Raw samples in fetch time (before offset shift). */
  samples: Sample[] = [];
  /** What is loaded or loading (fetch time), and whether it came from statistics. */
  private loaded?: { from: number; to: number; statistics: boolean };
  private request = 0;
  /** A request is on its way. */
  loading = false;

  constructor(
    private hass: () => HomeAssistant,
    readonly ref: DataRef,
    /** End of the past range (display time): the start of the span when zooming began. */
    private end: number,
    private onChange: () => void,
  ) {}

  private get offset(): number {
    return this.ref.offset ? parseDuration(this.ref.offset) : 0;
  }

  /** Makes sure [start, end) (display time, clipped to the span start) is loaded at the detail the window length calls for. */
  async load(start: number, end: number, viewLength: number): Promise<void> {
    const from = start + this.offset;
    const to = Math.min(end, this.end) + this.offset;
    if (from >= to) return;
    const statistics = this.useStatistics(viewLength);
    const l = this.loaded;
    if (l && l.statistics === statistics && l.from <= from && l.to >= to) return;
    this.loaded = { from, to, statistics };
    const request = ++this.request;
    this.loading = true;
    try {
      const samples = await this.fetch(from, to, viewLength, statistics);
      if (request !== this.request) return;
      this.samples = samples;
      this.onChange();
    } catch (e) {
      if (request === this.request) this.loaded = undefined;
      console.warn("hass-echarts-native-card: loading data before the span failed", e);
    } finally {
      if (request === this.request) this.loading = false;
    }
  }

  private useStatistics(viewLength: number): boolean {
    const { source, attribute, ha_entity } = this.ref;
    if (source === "statistics") return true;
    return source === "auto" && attribute === undefined && viewLength > PAST_HISTORY_LIMIT && hasStatistics(this.hass().states[ha_entity]);
  }

  private async fetch(from: number, to: number, viewLength: number, statistics: boolean): Promise<Sample[]> {
    const hass = this.hass();
    const { ha_entity, attribute, source } = this.ref;
    const stateObj = hass.states[ha_entity];
    const stat = this.ref.stat ?? defaultStat(stateObj);
    if (source === "statistics") return fetchStatisticsShared(hass, ha_entity, from, to, this.ref.period, stat);
    if (statistics) return fetchStatisticsShared(hass, ha_entity, from, to, viewLength > 120 * 86_400_000 ? "day" : this.ref.period, stat);
    const history = await fetchHistoryOnce(hass, ha_entity, attribute, from, to);
    const first = history[0]?.[0] ?? to;
    if (source !== "auto" || attribute !== undefined || !hasStatistics(stateObj) || first <= from + BACKFILL_TOLERANCE) return history;
    // Older than the recorder keeps: statistics up to the first state.
    const stats = await fetchStatisticsShared(hass, ha_entity, from, first, this.ref.period, stat);
    return [...stats, ...history];
  }
}
