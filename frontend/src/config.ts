// Validation and normalization of our own keys. The `echarts` block is never validated.

import { makeBucketer } from "./pipeline/group";
import { parseCalendarDuration, parseDuration, SPAN_UNITS, type SpanConfig } from "./time";

export const HA_KEYS = ["type", "grid_options", "visibility", "view_layout", "card_mod", "layout_options"];
export const CARD_KEYS = ["span", "refresh", "time_zone", "height", "defaults", "tap_action", "hold_action", "echarts_url", "echarts"];

/**
 * Lowest refresh of the card and of service sources: each refresh loads the data again (and calls the service) in
 * every open dashboard, so a typo like 0s or 1s must not flood Home Assistant.
 */
export const MIN_REFRESH = 60_000;
/**
 * Longest refresh: browsers run longer intervals (over 2^31 - 1 ms, about 24.8 days) at once, so the card would
 * reload in a loop.
 */
export const MAX_REFRESH = 24 * 86_400_000;

export const REF_KEY = "ha_entity";
export const REF_KEYS = [
  "ha_entity",
  "combine",
  "attribute",
  "source",
  "period",
  "stat",
  "service",
  "service_data",
  "map",
  "group",
  "transform",
  "offset",
  "refresh",
  "fill",
  "pivot",
  "reduce",
  "x",
];

export const SOURCES = ["auto", "history", "statistics", "state", "service"] as const;
export const PERIODS = ["5minute", "hour", "day", "week", "month"] as const;
export const STATS = ["mean", "min", "max", "sum", "state", "change"] as const;
export const GROUP_FUNCS = ["raw", "avg", "min", "max", "first", "last", "sum", "median", "delta", "increase", "diff", "range", "ohlc", "box"] as const;
/** Group functions that produce a shape per bucket instead of one number. */
export const SHAPE_FUNCS = ["range", "ohlc", "box"] as const;
export type ShapeFunc = (typeof SHAPE_FUNCS)[number];
export const FILLS = ["null", "last", "zero"] as const;
export const REDUCERS = ["last", "sum", "avg", "min", "max"] as const;
export const COMBINERS = ["sum", "avg", "min", "max", "diff"] as const;
export const PIVOTS = ["day", "week"] as const;

export type Source = (typeof SOURCES)[number];
export type Period = (typeof PERIODS)[number];
export type Stat = (typeof STATS)[number];
export type GroupFunc = (typeof GROUP_FUNCS)[number];
export type Fill = (typeof FILLS)[number];
export type Reducer = (typeof REDUCERS)[number];
export type Combiner = (typeof COMBINERS)[number];
export type Pivot = (typeof PIVOTS)[number];

export interface GroupConfig {
  every?: string;
  func: GroupFunc;
}

export interface DataRef {
  /** The (first) entity: names, units, more-info. */
  ha_entity: string;
  /** All entities; more than one are combined with `combine`. */
  entities: string[];
  combine: Combiner;
  attribute?: string;
  source: Source;
  period: Period;
  stat?: Stat;
  group?: GroupConfig;
  transform?: string;
  offset?: string;
  refresh?: string;
  fill: Fill;
  reduce: Reducer;
  service?: string;
  service_data?: Record<string, unknown>;
  map?: string;
  pivot?: Pivot;
}

export interface ActionConfig {
  action: string;
  [key: string]: unknown;
}

export interface CardConfig {
  type: string;
  span: SpanConfig;
  refresh: string;
  time_zone: string;
  defaults: Partial<DataRef>;
  tap_action?: ActionConfig;
  hold_action?: ActionConfig;
  /** Chart height in px outside the sections grid (masonry); the sections grid sizes the card itself. */
  height?: number;
  echarts_url?: string;
  echarts: Record<string, any>;
}

export class ConfigError extends Error {
  constructor(
    public path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
  }
}

const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

function oneOf<T extends string>(path: string, value: unknown, allowed: readonly T[]): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ConfigError(path, `must be one of ${allowed.join(", ")} (got ${JSON.stringify(value)})`);
  }
  return value as T;
}

function duration(path: string, value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") throw new ConfigError(path, "must be a duration like 10m or 24h");
  try {
    parseDuration(value);
  } catch (e) {
    throw new ConfigError(path, (e as Error).message);
  }
  // A plain number is milliseconds; as text it would not parse again later.
  return typeof value === "number" ? `${value}ms` : value;
}

/** A duration that may also use calendar months (mo) and years (y): span and group.every. */
function calendarDuration(path: string, value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") throw new ConfigError(path, "must be a duration like 24h, 7d, 1mo or 1y");
  try {
    parseCalendarDuration(value);
  } catch (e) {
    throw new ConfigError(path, (e as Error).message);
  }
  return typeof value === "number" ? `${value}ms` : value;
}

function evalString(path: string, value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("EVAL:")) throw new ConfigError(path, 'must be a string starting with "EVAL:"');
  return value;
}

function validateSpan(value: unknown): SpanConfig {
  if (value === undefined) return "24h";
  if (typeof value === "string" || typeof value === "number") {
    // A plain number is milliseconds, like every other duration.
    const span = calendarDuration("span", value);
    const d = parseCalendarDuration(span);
    if (d.months < 0 || d.ms < 0 || (d.months === 0 && d.ms === 0)) throw new ConfigError("span", "must be positive");
    return span;
  }
  if (!isObject(value)) throw new ConfigError("span", "must be a duration (24h) or {start, offset, duration}");
  for (const key of Object.keys(value)) {
    if (!["start", "offset", "duration"].includes(key)) throw new ConfigError(`span.${key}`, "unknown key");
  }
  const span = { start: oneOf("span.start", value.start, SPAN_UNITS) } as SpanConfig & object;
  if (value.offset !== undefined) span.offset = calendarDuration("span.offset", value.offset);
  if (value.duration !== undefined) {
    span.duration = calendarDuration("span.duration", value.duration);
    const d = parseCalendarDuration(span.duration);
    if (d.months < 0 || d.ms < 0 || (d.months === 0 && d.ms === 0)) throw new ConfigError("span.duration", "must be positive");
  }
  return span;
}

function validateRefresh(path: string, value: unknown): string {
  if (value === "live" || value === "manual") return value;
  return duration(path, value);
}

/** The card's refresh: live, manual or a duration from MIN_REFRESH to MAX_REFRESH. */
function validateCardRefresh(value: unknown): string {
  const refresh = validateRefresh("refresh", value);
  const ms = refresh === "live" || refresh === "manual" ? undefined : parseDuration(refresh);
  if (ms !== undefined && !(ms >= MIN_REFRESH && ms <= MAX_REFRESH)) {
    throw new ConfigError("refresh", "must be live, manual or at least 1m and at most 24d (each refresh loads all data again)");
  }
  return refresh;
}

/** Validates the keys of a data reference one by one (partial for `defaults`: no ha_entity needed); see checkRef. */
export function validateRefFields(path: string, value: Record<string, any>, partial: boolean): Partial<DataRef> {
  const out: Partial<DataRef> = {};
  for (const key of Object.keys(value)) {
    if (!REF_KEYS.includes(key)) throw new ConfigError(`${path}.${key}`, `unknown key (allowed: ${REF_KEYS.join(", ")})`);
  }
  if (!partial || value.ha_entity !== undefined) {
    const list = Array.isArray(value.ha_entity) ? value.ha_entity : [value.ha_entity];
    if (!list.length || list.some((e: unknown) => typeof e !== "string" || !e.includes("."))) {
      throw new ConfigError(`${path}.ha_entity`, "must be an entity ID like sensor.temperature, or a list of them");
    }
    out.ha_entity = list[0];
    out.entities = list;
  }
  if (value.combine !== undefined) {
    out.combine = oneOf(`${path}.combine`, value.combine, COMBINERS);
    if (out.entities && out.entities.length < 2) throw new ConfigError(`${path}.combine`, "needs a list of entities in ha_entity");
    if (out.combine === "diff" && out.entities && out.entities.length !== 2) throw new ConfigError(`${path}.combine`, "diff needs exactly two entities (first minus second)");
  }
  if (value.attribute !== undefined) {
    if (typeof value.attribute !== "string") throw new ConfigError(`${path}.attribute`, "must be a string");
    out.attribute = value.attribute;
  }
  if (value.source !== undefined) out.source = oneOf(`${path}.source`, value.source, SOURCES);
  if (value.period !== undefined) out.period = oneOf(`${path}.period`, value.period, PERIODS);
  if (value.stat !== undefined) out.stat = oneOf(`${path}.stat`, value.stat, STATS);
  if (value.group !== undefined) {
    const g = value.group;
    if (!isObject(g)) throw new ConfigError(`${path}.group`, "must be {every, func}");
    for (const key of Object.keys(g)) {
      if (!["every", "func"].includes(key)) throw new ConfigError(`${path}.group.${key}`, "unknown key");
    }
    const func = g.func === undefined ? "avg" : oneOf(`${path}.group.func`, g.func, GROUP_FUNCS);
    if (func !== "raw" && g.every === undefined) throw new ConfigError(`${path}.group.every`, "is required unless func is raw");
    if (g.every !== undefined) {
      const every = calendarDuration(`${path}.group.every`, g.every);
      try {
        makeBucketer(every, "UTC");
      } catch (e) {
        throw new ConfigError(`${path}.group.every`, (e as Error).message);
      }
    }
    out.group = { func, ...(g.every !== undefined ? { every: calendarDuration(`${path}.group.every`, g.every) } : {}) };
  }
  if (value.transform !== undefined) out.transform = evalString(`${path}.transform`, value.transform);
  if (value.offset !== undefined) out.offset = duration(`${path}.offset`, value.offset);
  if (value.refresh !== undefined) out.refresh = validateRefresh(`${path}.refresh`, value.refresh);
  if (value.fill !== undefined) out.fill = oneOf(`${path}.fill`, String(value.fill), FILLS);
  if (value.reduce !== undefined) out.reduce = oneOf(`${path}.reduce`, value.reduce, REDUCERS);
  if (value.service !== undefined) {
    if (typeof value.service !== "string" || !/^\w+\.\w+$/.test(value.service)) throw new ConfigError(`${path}.service`, "must be a service like weather.get_forecasts");
    out.service = value.service;
  }
  if (value.service_data !== undefined) {
    if (!isObject(value.service_data)) throw new ConfigError(`${path}.service_data`, "must be an object");
    out.service_data = value.service_data;
  }
  if (value.map !== undefined) out.map = evalString(`${path}.map`, value.map);
  if (value.pivot !== undefined) out.pivot = oneOf(`${path}.pivot`, value.pivot, PIVOTS);
  // The x values of a series: a reference of its own, found and checked by findRefs (see refs.ts).
  if (value.x !== undefined) {
    if (partial) throw new ConfigError(`${path}.x`, "only applies to a series' data, not to defaults");
    if (!isObject(value.x) || !(REF_KEY in value.x)) throw new ConfigError(`${path}.x`, "must be a reference like {ha_entity: sensor.outdoor_temperature}");
    if (value.x.x !== undefined) throw new ConfigError(`${path}.x.x`, "an x reference has no x of its own");
  }
  return out;
}

/**
 * Checks the keys of a reference that depend on each other, with the card's `defaults` merged in: a reference may
 * take its source or group from there. A key only counts as misplaced when the reference sets it itself, so a default
 * meant for some references (the refresh of the service ones) does not break the others.
 */
export function checkRef(path: string, own: Partial<DataRef>, defaults: Partial<DataRef>): void {
  const merged = { ...defaults, ...own };
  const source = merged.source;
  if (source === "service" && merged.service === undefined) throw new ConfigError(`${path}.service`, "is required for source: service");
  if ((source === "service" || source === "state") && merged.map === undefined) {
    throw new ConfigError(`${path}.map`, `is required for source: ${source} ("EVAL:(x) => [[t, y], …]")`);
  }
  if (own.service !== undefined && source !== "service") throw new ConfigError(`${path}.service`, "only applies to source: service");
  if (own.map !== undefined && source !== "service" && source !== "state") throw new ConfigError(`${path}.map`, "only applies to source: state or service");
  if (own.refresh !== undefined && source !== "service") {
    throw new ConfigError(`${path}.refresh`, "only applies to source: service (the card's refresh covers the other sources)");
  }
  // Every open dashboard calls the service; a lower limit keeps a typo like 1s from flooding Home Assistant.
  const refresh = source === "service" ? merged.refresh : undefined;
  const ms = refresh === undefined || refresh === "live" || refresh === "manual" ? undefined : parseDuration(refresh);
  if (ms !== undefined && !(ms >= MIN_REFRESH && ms <= MAX_REFRESH)) {
    throw new ConfigError(`${path}.refresh`, "must be at least 1m and at most 24d for source: service");
  }
  if (merged.pivot && !merged.group?.every) {
    throw new ConfigError(`${path}.group`, `pivot: ${merged.pivot} needs group: {every: …} (the columns, e.g. 1h for day, 1d for week)`);
  }
  if (source === "history" && merged.attribute === undefined && own.stat !== undefined) {
    throw new ConfigError(`${path}.stat`, "only applies to source: statistics or auto");
  }
}

/** The source a reference ends up with: an attribute is only in the history; without a source, auto. */
export function resolveSource(source: string | undefined, attribute: string | undefined): Source {
  if (source === "state" || source === "service") return source;
  return attribute !== undefined ? "history" : ((source as Source | undefined) ?? "auto");
}

/**
 * Recorded states hold until the next one, so a state that was unavailable for a moment (a restart, a dropped
 * connection) keeps the last value rather than breaking the line: fill last for history (and auto). Statistics and
 * mapped data (state, service) stay as they are: a map may return null on purpose, to break a line.
 */
export function defaultFill(source: Source): Fill {
  return source === "history" || source === "auto" ? "last" : "null";
}

export function completeRef(fields: Partial<DataRef>, defaults: Partial<DataRef>): DataRef {
  const merged = { ...defaults, ...fields };
  const source = resolveSource(merged.source, merged.attribute);
  return {
    ha_entity: merged.ha_entity!,
    entities: merged.entities ?? [merged.ha_entity!],
    combine: merged.combine ?? "sum",
    attribute: merged.attribute,
    source,
    period: merged.period ?? "hour",
    stat: merged.stat,
    group: merged.group,
    transform: merged.transform,
    offset: merged.offset,
    refresh: merged.refresh,
    fill: merged.fill ?? defaultFill(source),
    reduce: merged.reduce ?? "last",
    service: merged.service,
    service_data: merged.service_data,
    map: merged.map,
    pivot: merged.pivot,
  };
}

export function validateConfig(raw: unknown): CardConfig {
  if (!isObject(raw)) throw new ConfigError("config", "must be an object");
  for (const key of Object.keys(raw)) {
    if (!HA_KEYS.includes(key) && !CARD_KEYS.includes(key)) {
      throw new ConfigError(key, `unknown key – ECharts options belong under "echarts:" (card keys: ${CARD_KEYS.join(", ")})`);
    }
  }
  if (raw.echarts === undefined) throw new ConfigError("echarts", 'is required, e.g. echarts: {series: [{type: line, data: {ha_entity: sensor.x}}]}');
  if (!isObject(raw.echarts)) throw new ConfigError("echarts", "must be an object of ECharts options");
  if (raw.time_zone !== undefined && typeof raw.time_zone !== "string") throw new ConfigError("time_zone", "must be auto, local, server or an IANA zone");
  if (raw.time_zone && !["auto", "local", "server"].includes(raw.time_zone)) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: raw.time_zone });
    } catch {
      throw new ConfigError("time_zone", `unknown time zone "${raw.time_zone}"`);
    }
  }
  for (const key of ["tap_action", "hold_action"] as const) {
    if (raw[key] !== undefined && (!isObject(raw[key]) || typeof raw[key].action !== "string")) {
      throw new ConfigError(key, "must be an action like {action: more-info}");
    }
  }
  if (raw.echarts_url !== undefined && typeof raw.echarts_url !== "string") throw new ConfigError("echarts_url", "must be a URL");
  if (raw.height !== undefined && (typeof raw.height !== "number" || !(raw.height >= 50))) throw new ConfigError("height", "must be a number of pixels (at least 50)");
  if (raw.defaults !== undefined && !isObject(raw.defaults)) throw new ConfigError("defaults", "must be an object");

  return {
    type: raw.type,
    span: validateSpan(raw.span),
    refresh: raw.refresh === undefined ? "live" : validateCardRefresh(raw.refresh),
    time_zone: raw.time_zone ?? "auto",
    defaults: raw.defaults ? validateRefFields("defaults", raw.defaults, true) : {},
    tap_action: raw.tap_action,
    hold_action: raw.hold_action,
    height: raw.height,
    echarts_url: raw.echarts_url,
    echarts: raw.echarts,
  };
}
