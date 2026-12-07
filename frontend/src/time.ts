// Durations, spans and time-zone helpers.

const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/** Parses "24h", "-1d", "1h30m", "500ms". Throws on invalid input. */
export function parseDuration(input: string | number): number {
  if (typeof input === "number") return input;
  const text = input.trim();
  const match = /^([+-])?((?:\d+(?:\.\d+)?(?:ms|s|m|h|d|w))+)$/.exec(text);
  if (!match) {
    if (/\d(mo|y)\b/.test(text)) throw new Error(`invalid duration "${input}": months (mo) and years (y) only work in span and group.every`);
    if (/^[+-]?\d+(\.\d+)?$/.test(text)) throw new Error(`invalid duration "${input}": add a unit, e.g. ${text}m or ${text}s`);
    throw new Error(`invalid duration "${input}" (use e.g. 30s, 10m, 24h, 7d, 1w)`);
  }
  let total = 0;
  for (const part of match[2].matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d|w)/g)) {
    total += parseFloat(part[1]) * UNIT_MS[part[2]];
  }
  return match[1] === "-" ? -total : total;
}

/** Milliseconds as a duration in the largest unit that fits exactly: 300000 → "5m", 1500 → "1500ms". */
export function formatDuration(ms: number): string {
  for (const unit of ["w", "d", "h", "m", "s"]) {
    const size = UNIT_MS[unit];
    if (ms !== 0 && ms % size === 0) return `${ms / size}${unit}`;
  }
  return `${ms}ms`;
}

/** A duration that may contain calendar months ("mo") and years ("y", = 12 months) besides fixed units. */
export interface CalendarDuration {
  months: number;
  ms: number;
}

/** Parses "13mo", "-1y", "-10d", "1mo2d". Months and years must be whole numbers. Throws on invalid input. */
export function parseCalendarDuration(input: string | number): CalendarDuration {
  if (typeof input === "number") return { months: 0, ms: input };
  const text = input.trim();
  const match = /^([+-])?((?:\d+(?:\.\d+)?(?:ms|mo|s|m|h|d|w|y))+)$/.exec(text);
  if (!match) {
    if (/^[+-]?\d+(\.\d+)?$/.test(text)) throw new Error(`invalid duration "${input}": add a unit, e.g. ${text}h or ${text}d`);
    throw new Error(`invalid duration "${input}" (use e.g. 24h, 7d, 1mo, 1y)`);
  }
  let months = 0;
  let ms = 0;
  for (const part of match[2].matchAll(/(\d+(?:\.\d+)?)(ms|mo|s|m|h|d|w|y)/g)) {
    const n = parseFloat(part[1]);
    if (part[2] === "mo" || part[2] === "y") {
      if (!Number.isInteger(n)) throw new Error(`invalid duration "${input}": months and years must be whole numbers`);
      months += part[2] === "y" ? n * 12 : n;
    } else ms += n * UNIT_MS[part[2]];
  }
  const sign = match[1] === "-" ? -1 : 1;
  return { months: sign * months || 0, ms: sign * ms || 0 };
}

/** Adds a calendar duration in the zone: months keep the wall-clock time and clamp the day (31 Jan + 1mo = 28/29 Feb). */
export function addDuration(ts: number, d: CalendarDuration, timeZone: string): number {
  let t = ts;
  if (d.months) {
    const p = dayParts(ts, timeZone);
    const target = p.year * 12 + (p.month - 1) + d.months;
    const year = Math.floor(target / 12);
    const month = (target % 12) + 1;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    t = zonedToInstant(year, month, Math.min(p.day, lastDay), p.hour, p.minute, timeZone) + p.second * 1000 + (ts % 1000);
  }
  return t + d.ms;
}

export const negate = (d: CalendarDuration): CalendarDuration => ({ months: -d.months, ms: -d.ms });

export type SpanUnit = "minute" | "hour" | "day" | "week" | "month" | "year";
export const SPAN_UNITS: SpanUnit[] = ["minute", "hour", "day", "week", "month", "year"];

export interface SpanObject {
  start: SpanUnit;
  offset?: string;
  duration?: string;
}
export type SpanConfig = string | SpanObject;

export interface Range {
  start: number;
  end: number;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Monday
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function zonedParts(ts: number, timeZone: string): ZonedParts {
  let fmt = partsFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short",
    });
    partsFormatters.set(timeZone, fmt);
  }
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ts))) p[part.type] = part.value;
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    hour: +p.hour,
    minute: +p.minute,
    second: +p.second,
    weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday),
  };
}

/** Offset of the time zone from UTC at the given instant, in ms. */
export function tzOffset(ts: number, timeZone: string): number {
  const p = zonedParts(ts, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/**
 * Converts a wall-clock time in the zone to an instant. A time skipped by DST (02:00 on the change to summer time, or
 * midnight in zones that change then) is the instant the clock jumps over it, whichever way the zone resolves it.
 */
function zonedToInstant(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - tzOffset(guess, timeZone);
  // Second pass corrects for an offset change between guess and result (DST).
  const at = guess - tzOffset(first, timeZone);
  const p = zonedParts(at, timeZone);
  // Resolved to an earlier wall time (zones west of UTC): forward by what is missing, to the jump.
  const missing = guess - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return missing > 0 ? at + missing : at;
}

/**
 * The wall-clock parts of `ts` to count days, months and years from. The first instant of a day counts as its midnight,
 * also where DST skips midnight (the day starts at 01:00): the next day starts at midnight again, not at 01:00.
 */
function dayParts(ts: number, timeZone: string): ZonedParts {
  const p = zonedParts(ts, timeZone);
  if ((p.hour || p.minute) && zonedParts(ts - 1000, timeZone).day !== p.day) return { ...p, hour: 0, minute: 0, second: 0 };
  return p;
}

/** Monday 1970-01-05: runs of days count from it, so runs of 7 days are calendar weeks. */
const FIRST_MONDAY = Date.UTC(1970, 0, 5);

/** Local midnight that starts the run of `n` days containing `ts` (runs count from Monday 1970-01-05). */
export function startOfDays(ts: number, n: number, timeZone: string): number {
  const p = zonedParts(ts, timeZone);
  const day = Math.round((Date.UTC(p.year, p.month - 1, p.day) - FIRST_MONDAY) / 86_400_000);
  return zonedToInstant(1970, 1, 5 + Math.floor(day / n) * n, 0, 0, timeZone);
}

/**
 * Runs of `n` wall-clock hours from local midnight (n divides 24: 00–03, 03–06, …). Over a DST change a run has one
 * hour more or less, like a day; the next run always starts later than this one.
 */
export function startOfHours(ts: number, n: number, timeZone: string): number {
  const p = zonedParts(ts, timeZone);
  const start = wallHour(p.year, p.month, p.day, Math.floor(p.hour / n) * n, timeZone);
  return start <= ts ? start : wallHour(p.year, p.month, p.day, Math.floor(p.hour / n) * n - n, timeZone);
}

export function nextHours(b: number, n: number, timeZone: string): number {
  const p = zonedParts(b, timeZone);
  const next = wallHour(p.year, p.month, p.day, Math.floor(p.hour / n) * n + n, timeZone);
  // The repeated hour of the change back to winter time names two instants: never step back or stand still.
  return next > b ? next : b + n * 3_600_000;
}

/**
 * The instant a wall-clock hour starts. An hour skipped by DST (02:00 on the change to summer time, or midnight in
 * zones that change then) starts when the clock jumps over it, whichever way the zone resolves the missing time.
 */
function wallHour(y: number, mo: number, d: number, h: number, timeZone: string): number {
  return zonedToInstant(y, mo, d, h, 0, timeZone);
}

/** The same wall-clock time `n` days later: 23 or 25 hours per day over a DST change. */
export function addDays(ts: number, n: number, timeZone: string): number {
  const p = dayParts(ts, timeZone);
  return zonedToInstant(p.year, p.month, p.day + n, p.hour, p.minute, timeZone);
}

export function startOf(ts: number, unit: SpanUnit, timeZone: string): number {
  const p = zonedParts(ts, timeZone);
  switch (unit) {
    case "minute":
      return zonedToInstant(p.year, p.month, p.day, p.hour, p.minute, timeZone);
    case "hour":
      return zonedToInstant(p.year, p.month, p.day, p.hour, 0, timeZone);
    case "day":
      return zonedToInstant(p.year, p.month, p.day, 0, 0, timeZone);
    case "week":
      return zonedToInstant(p.year, p.month, p.day - p.weekday, 0, 0, timeZone);
    case "month":
      return zonedToInstant(p.year, p.month, 1, 0, 0, timeZone);
    case "year":
      return zonedToInstant(p.year, 1, 1, 0, 0, timeZone);
  }
}

function addUnit(ts: number, unit: SpanUnit, timeZone: string): number {
  const p = dayParts(ts, timeZone);
  switch (unit) {
    case "minute":
      return ts + UNIT_MS.m;
    case "hour":
      return ts + UNIT_MS.h;
    case "day":
      return zonedToInstant(p.year, p.month, p.day + 1, p.hour, p.minute, timeZone);
    case "week":
      return zonedToInstant(p.year, p.month, p.day + 7, p.hour, p.minute, timeZone);
    case "month":
      return zonedToInstant(p.year, p.month + 1, p.day, p.hour, p.minute, timeZone);
    case "year":
      return zonedToInstant(p.year + 1, p.month, p.day, p.hour, p.minute, timeZone);
  }
}

/** Resolves a span config to an absolute range at `now`. */
export function resolveSpan(span: SpanConfig, now: number, timeZone: string): Range {
  if (typeof span === "string") return { start: addDuration(now, negate(parseCalendarDuration(span)), timeZone), end: now };
  const anchor = startOf(now, span.start, timeZone);
  const start = span.offset ? addAligned(anchor, parseCalendarDuration(span.offset), timeZone) : anchor;
  const end = span.duration ? addAligned(start, parseCalendarDuration(span.duration), timeZone) : addUnit(start, span.start, timeZone);
  return { start, end };
}

/**
 * A duration added to an aligned time (a midnight): whole days as calendar days, so a span that starts at midnight
 * still starts at midnight across a DST change ({start: day, offset: -1d} is yesterday, not 23:00 the day before).
 */
function addAligned(ts: number, d: CalendarDuration, timeZone: string): number {
  const months = addDuration(ts, { months: d.months, ms: 0 }, timeZone);
  const days = Math.trunc(d.ms / 86_400_000);
  return (days ? addDays(months, days, timeZone) : months) + (d.ms - days * 86_400_000);
}

/** When an aligned span moves on (e.g. midnight for {start: day}), independent of offset and duration. */
export function nextSpanChange(span: SpanObject, now: number, timeZone: string): number {
  return addUnit(startOf(now, span.start, timeZone), span.start, timeZone);
}

/** The IANA zone to display times in, following the HA profile setting. */
export function effectiveTimeZone(setting: string | undefined, hassLocaleTz: string | undefined, serverTz: string): string {
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const mode = !setting || setting === "auto" ? hassLocaleTz ?? "local" : setting;
  if (mode === "local") return browserTz;
  if (mode === "server") return serverTz;
  return mode;
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
