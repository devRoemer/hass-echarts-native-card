// Minimal subset of the Home Assistant frontend types we rely on.

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
}

export interface HassEntityRegistryDisplayEntry {
  entity_id: string;
  display_precision?: number;
}

export interface HassConnection {
  subscribeMessage<T>(callback: (msg: T) => void, msg: Record<string, unknown>, options?: { resubscribe?: boolean }): Promise<() => Promise<void>>;
  /** "ready" fires after every reconnect (home-assistant-js-websocket). */
  addEventListener?(event: "ready", listener: () => void): void;
  removeEventListener?(event: "ready", listener: () => void): void;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities?: Record<string, HassEntityRegistryDisplayEntry>;
  config: { time_zone: string; unit_system?: Record<string, string> };
  locale: { language: string; time_zone?: "local" | "server"; number_format?: string; time_format?: string };
  language: string;
  themes: { darkMode?: boolean; theme?: string };
  connection: HassConnection;
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
  formatEntityState?(stateObj: HassEntity, state?: string): string;
  /** HA 2026.5+: entity name with context, e.g. [{type: "area"}, {type: "device"}, {type: "entity"}]. */
  formatEntityName?(stateObj: HassEntity, parts?: unknown): string;
}

/** A numeric time series: [timestamp ms, value | null]. */
export type Point = [number, number | null];

/** A point of a shaped series (group.func range/ohlc/box): y is [lo, hi], [o, h, l, c] or [min, q1, med, q3, max]. */
export interface ShapedPoint {
  x: number;
  y: number[] | null;
}

/** What a time-series reference hands to ECharts (shaped points are reordered per series type in options.ts). */
export type SeriesPoint = Point | ShapedPoint;

/** A recorded state: a number if it is numeric, otherwise the state text; null for unavailable/unknown. */
export type Sample = [number, number | string | null];
