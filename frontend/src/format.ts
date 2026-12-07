// Number, state and time formatting the way HA shows them.

import { zonedParts } from "./time";
import type { HassEntity, HomeAssistant } from "./types";

const numberFormats = new Map<string, Intl.NumberFormat>();

export function numberLocale(hass: HomeAssistant): string | undefined {
  const nf = hass.locale?.number_format;
  if (nf === "system") return undefined;
  if (nf === "comma_decimal") return "en-US";
  if (nf === "decimal_comma") return "de-DE";
  if (nf === "space_comma") return "fr-FR";
  if (nf === "quote_decimal") return "de-CH";
  if (nf === "none") return "en-US-u-nu-latn";
  return hass.locale?.language ?? hass.language;
}

/**
 * Decimals of a value without a display precision (an average, a sum, an attribute): fewer the bigger it is, so it
 * reads like a sensor would show it: 1,731 W, 20.5 °C, 0.19 €/kWh, 0.0012.
 */
function autoDigits(value: number): Intl.NumberFormatOptions {
  const a = Math.abs(value);
  if (a >= 100) return { maximumFractionDigits: 0 };
  if (a >= 10) return { maximumFractionDigits: 1 };
  if (a >= 1 || a === 0 || !Number.isFinite(a)) return { maximumFractionDigits: 2 };
  return { maximumSignificantDigits: 2 };
}

/**
 * `axis`: a label of a value axis. Without a display precision its ticks (1013.2, 1013.4 …) keep up to two decimals,
 * or neighbouring labels of large values would read the same ("1,013").
 */
export function formatNumber(hass: HomeAssistant, value: number, precision?: number, axis = false): string {
  const locale = numberLocale(hass);
  const digits =
    precision !== undefined
      ? { minimumFractionDigits: precision, maximumFractionDigits: precision }
      : axis
        ? { maximumFractionDigits: 2 }
        : autoDigits(value);
  const key = `${locale}|${JSON.stringify(digits)}`;
  let fmt = numberFormats.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { ...digits, useGrouping: hass.locale?.number_format !== "none" });
    numberFormats.set(key, fmt);
  }
  // No "-0" for minus zero or a small negative that rounds to zero (e.g. -0.04 with one decimal).
  const scale = 10 ** (fmt.resolvedOptions().maximumFractionDigits ?? 20);
  if (value <= 0 && Math.round(-value * scale) === 0) return fmt.format(0);
  return fmt.format(value);
}

export const precisionOf = (hass: HomeAssistant, entityId: string): number | undefined => hass.entities?.[entityId]?.display_precision;

export const unitOf = (stateObj: HassEntity | undefined, attribute?: string): string | undefined =>
  attribute === undefined ? stateObj?.attributes?.unit_of_measurement : undefined;

/** A value with unit, e.g. "21.5 °C". */
export function formatValue(hass: HomeAssistant, value: number | null | undefined, entityId: string, attribute?: string, axis = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  const unit = unitOf(hass.states[entityId], attribute);
  const text = formatNumber(hass, value, precisionOf(hass, entityId), axis);
  return unit ? `${text} ${unit}` : text;
}

/** The current state formatted like HA does it (translated, unit, precision). */
export function formatState(hass: HomeAssistant, entityId: string, attribute?: string): string {
  const stateObj = hass.states[entityId];
  if (!stateObj) return "–";
  if (attribute !== undefined) {
    const v = stateObj.attributes[attribute];
    return typeof v === "number" ? formatNumber(hass, v) : String(v ?? "–");
  }
  if (hass.formatEntityState) return hass.formatEntityState(stateObj);
  const unit = stateObj.attributes.unit_of_measurement;
  return unit ? `${stateObj.state} ${unit}` : stateObj.state;
}

const timeFormats = new Map<string, Intl.DateTimeFormat>();
function timeFormat(locale: string, timeZone: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(opts)}`;
  let fmt = timeFormats.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { timeZone, ...opts });
    timeFormats.set(key, fmt);
  }
  return fmt;
}

/** HA profile "time format": 12, 24, or the language's convention. */
export function uses12Hour(hass: HomeAssistant): boolean {
  const setting = hass.locale?.time_format;
  if (setting === "12") return true;
  if (setting === "24") return false;
  const cycle = new Intl.DateTimeFormat(hass.locale?.language ?? hass.language, { hour: "numeric" }).resolvedOptions().hourCycle;
  return cycle === "h11" || cycle === "h12";
}

/**
 * Axis label for a timestamp; like HA: the time on spans up to two days (12/24 h from the HA profile), the date at
 * midnight and on spans up to 90 days, month and year beyond.
 */
export function formatAxisTime(locale: string, timeZone: string, ts: number, rangeMs: number, hour12 = false): string {
  // Numerically: many languages write midnight as "0" or with their own digits. The first instant of a day, also where
  // DST skips midnight and the day starts at 01:00.
  const midnight = zonedParts(ts, timeZone).day !== zonedParts(ts - 1000, timeZone).day;
  if (rangeMs <= 2 * 86_400_000 && !midnight) return timeFormat(locale, timeZone, { hour: "2-digit", minute: "2-digit", hour12 }).format(ts);
  if (rangeMs <= 90 * 86_400_000) return timeFormat(locale, timeZone, { day: "numeric", month: "short" }).format(ts);
  return timeFormat(locale, timeZone, { month: "short", year: "numeric" }).format(ts);
}

export function formatTooltipTime(locale: string, timeZone: string, ts: number, hour12 = false): string {
  return timeFormat(locale, timeZone, { dateStyle: "medium", timeStyle: "short", hour12 }).format(ts);
}

/** An ECharts locale: month and day names from Intl, toolbox texts from the card (see localize.ts). */
export function echartsLocale(locale: string, toolbox?: Record<string, unknown>): Record<string, any> {
  const names = (opts: Intl.DateTimeFormatOptions, dates: Date[]) => dates.map((d) => new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(d));
  const months = Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2026, m, 15)));
  // 2026-11-01 is a Sunday; ECharts expects Sunday first.
  const days = Array.from({ length: 7 }, (_, d) => new Date(Date.UTC(2026, 10, 1 + d)));
  return {
    time: {
      month: names({ month: "long" }, months),
      monthAbbr: names({ month: "short" }, months),
      dayOfWeek: names({ weekday: "long" }, days),
      dayOfWeekAbbr: names({ weekday: "short" }, days),
    },
    ...(toolbox ? { toolbox } : {}),
  };
}
