// Long-term statistics via `recorder/statistics_during_period`.

import type { DataRef, Period, Stat } from "../config";
import { parseCalendarDuration } from "../time";
import type { HassEntity, HomeAssistant, Point } from "../types";

const DAY_MS = 86_400_000;

interface StatRow {
  start: number | string;
  end: number | string;
  [stat: string]: number | string | null | undefined;
}

export const PERIOD_MS: Record<Period, number> = {
  "5minute": 300_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
};

/** How often statistics of a period can change: HA compiles 5-minute stats every 5 minutes, the rest hourly. */
export const refreshInterval = (period: Period): number => (period === "5minute" ? 300_000 : 3_600_000);

/** `mean` for measurements, `state` for meters (total / total_increasing). */
export function defaultStat(stateObj: HassEntity | undefined): Stat {
  const sc = stateObj?.attributes?.state_class;
  return sc === "total" || sc === "total_increasing" ? "state" : "mean";
}

export const hasStatistics = (stateObj: HassEntity | undefined): boolean => !!stateObj?.attributes?.state_class;

export async function fetchStatistics(
  hass: HomeAssistant,
  entityId: string,
  start: number,
  end: number,
  period: Period,
  stat: Stat,
): Promise<Point[]> {
  return (await fetchStatisticsMany(hass, [entityId], start, end, period, stat))[entityId];
}

/** One `recorder/statistics_during_period` call for several statistics with the same range, period and type. */
export async function fetchStatisticsMany(
  hass: HomeAssistant,
  entityIds: string[],
  start: number,
  end: number,
  period: Period,
  stat: Stat,
): Promise<Record<string, Point[]>> {
  const result = await hass.callWS<Record<string, StatRow[]>>({
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: entityIds,
    period,
    types: [stat],
  });
  const ms = (v: number | string) => (typeof v === "number" ? v : Date.parse(v));
  const out: Record<string, Point[]> = {};
  for (const id of entityIds) {
    // Like grouped data, a statistics value sits in the middle of its period.
    out[id] = (result[id] ?? []).map((row) => {
      const v = row[stat];
      return [(ms(row.start) + ms(row.end)) / 2, typeof v === "number" ? v : null];
    });
  }
  return out;
}

const PERIOD_RANK: Record<Period, number> = { "5minute": 0, hour: 1, day: 2, week: 3, month: 4 };

/**
 * The statistics period to request for a reference: a coarser one when its group gives exactly the same values from
 * far fewer rows. HA builds day and month statistics on the server from the hourly ones (in its own time zone, over
 * the requested range), so e.g. monthly averages of 15 months are 15 rows instead of about 11,000.
 * Only where the result is the same:
 * - `avg` of `mean` over buckets of exactly one day or one month (an average of daily means is not the average of a
 *   month's hours: days and months differ in length);
 * - `min` of `min`, `max` of `max`, `sum` of `change` and `last` of `state` or `sum` over whole days or months.
 * Not with a transform or an offset (they apply to each row before grouping), several entities (combined row by row;
 * except a sum of changes, which adds up the same either way), or when the card groups in another time zone than
 * HA's (buckets would not match the server's days).
 */
export function fetchPeriod(ref: DataRef, stat: Stat, cardTimeZone: string, serverTimeZone: string): Period {
  const group = ref.group;
  if (!group?.every || ref.transform || ref.offset || cardTimeZone !== serverTimeZone) return ref.period;
  // group.every was validated with the config.
  const d = parseCalendarDuration(group.every);
  let unit: Period;
  let count: number;
  if (d.months > 0 && d.ms === 0) [unit, count] = ["month", d.months];
  else if (d.months === 0 && d.ms > 0 && d.ms % DAY_MS === 0) [unit, count] = ["day", d.ms / DAY_MS];
  else return ref.period;
  const same =
    (group.func === "avg" && stat === "mean" && count === 1) ||
    (group.func === "min" && stat === "min") ||
    (group.func === "max" && stat === "max") ||
    (group.func === "sum" && stat === "change") ||
    (group.func === "last" && (stat === "state" || stat === "sum"));
  if (!same) return ref.period;
  if (ref.entities.length > 1 && !(group.func === "sum" && (ref.combine === "sum" || ref.combine === "diff"))) return ref.period;
  return PERIOD_RANK[unit] > PERIOD_RANK[ref.period] ? unit : ref.period;
}

/**
 * The reference as the card fetches it: with the coarser statistics period of `fetchPeriod` (statistics source only).
 * The same object when nothing changes. Each entity's default stat must agree, else the period stays.
 */
export function withFetchPeriod(ref: DataRef, hass: HomeAssistant, cardTimeZone: string): DataRef {
  if (ref.source !== "statistics") return ref;
  const stats = new Set(ref.entities.map((e) => ref.stat ?? defaultStat(hass.states[e])));
  if (stats.size !== 1) return ref;
  const period = fetchPeriod(ref, [...stats][0], cardTimeZone, hass.config.time_zone);
  return period === ref.period ? ref : { ...ref, period };
}
