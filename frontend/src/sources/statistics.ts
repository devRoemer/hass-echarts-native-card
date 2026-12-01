// Long-term statistics via `recorder/statistics_during_period`.

import type { Period, Stat } from "../config";
import type { HassEntity, HomeAssistant, Point } from "../types";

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
  const result = await hass.callWS<Record<string, StatRow[]>>({
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: [entityId],
    period,
    types: [stat],
  });
  const ms = (v: number | string) => (typeof v === "number" ? v : Date.parse(v));
  // Like grouped data, a statistics value sits in the middle of its period.
  return (result[entityId] ?? []).map((row) => {
    const v = row[stat];
    return [(ms(row.start) + ms(row.end)) / 2, typeof v === "number" ? v : null];
  });
}
