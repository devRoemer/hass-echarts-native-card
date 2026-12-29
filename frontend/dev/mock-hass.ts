// A fake `hass` that speaks the same WebSocket message formats as Home Assistant:
// - `history/stream` with compressed states ({s, a?, lu}), initial batch + live updates
// - `recorder/statistics_during_period` with ms timestamps, only for entities with a state_class
// - the recorder only keeps 10 days of states
// - a new `hass` object on every state change, like the HA frontend does
// Data is a pure function of time, so tests with a fixed clock are deterministic.

import type { HassEntity, HomeAssistant } from "../src/types";

const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;

export interface MockEntity {
  /** Value at time t; null = unavailable. Strings are used as-is (e.g. "on"). */
  gen: (t: number) => number | string | null;
  /** A new state is recorded every `every` ms. */
  every: number;
  attrs: Record<string, unknown>;
  precision?: number;
  /** Attributes over time (for attribute series). */
  attrGen?: (t: number) => Record<string, unknown>;
}

const wave = (t: number, period: number, phase = 0) => Math.sin(((t + phase) / period) * 2 * Math.PI);
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
/** UTC hour of day (0 … 24). */
const hourOf = (t: number) => (((t % D) + D) % D) / H;
const EPOCH = Date.UTC(2026, 0, 1);

const dailyCop = (day: number) => round(2.4 + 1.6 * Math.abs(Math.sin(day * 1.7)), 2);

function heatPump(t: number): { flow: number; ret: number } {
  const hour = ((t % D) + D) % D / H; // UTC hour
  if (hour >= 5 && hour < 6.2) {
    const k = (hour - 5) / 1.2;
    return { flow: round(33 + 23 * k, 1), ret: round(31 + 23 * k, 1) };
  }
  return { flow: round(34 + 0.5 * wave(t, 8 * H), 1), ret: round(31.5 + 0.5 * wave(t, 8 * H), 1) };
}

const priceAt = (t: number) => round(0.28 + 0.08 * wave(t, D, -14 * H) + 0.03 * wave(t, 5 * H), 3);

export const ENTITIES: Record<string, MockEntity> = {
  "sensor.temp_living": {
    gen: (t) => round(21 + 1.5 * wave(t, D, -8 * H) + 0.3 * wave(t, 40 * MIN)),
    every: 2 * MIN,
    attrs: { friendly_name: "Living room", unit_of_measurement: "°C", state_class: "measurement", device_class: "temperature" },
    precision: 1,
  },
  "sensor.temp_outdoor": {
    gen: (t) => round(4 + 5 * wave(t, D, -9 * H) + 3 * wave(t, 365 * D, -100 * D)),
    every: 5 * MIN,
    attrs: { friendly_name: "Outdoor", unit_of_measurement: "°C", state_class: "measurement", device_class: "temperature" },
    precision: 1,
  },
  "sensor.humidity": {
    gen: (t) => Math.round(50 + 10 * wave(t, 6 * H)),
    every: 10 * MIN,
    attrs: { friendly_name: "Humidity", unit_of_measurement: "%", state_class: "measurement" },
  },
  "sensor.power": {
    gen: (t) => Math.round(800 + 600 * Math.abs(wave(t, 3 * H)) + 50 * wave(t, 37_000)),
    every: 10_000,
    attrs: { friendly_name: "Power", unit_of_measurement: "W", state_class: "measurement", device_class: "power" },
    precision: 0,
  },
  "sensor.energy_grid": {
    gen: (t) => round(((t - EPOCH) / H) * 0.45, 3),
    every: 10 * MIN,
    attrs: { friendly_name: "Grid energy", unit_of_measurement: "kWh", state_class: "total_increasing", device_class: "energy" },
    precision: 2,
  },
  "sensor.energy_pv_today": {
    gen: () => 12.4,
    every: D,
    attrs: { friendly_name: "PV today", unit_of_measurement: "kWh", state_class: "total_increasing" },
  },
  "sensor.energy_grid_today": {
    gen: () => 5.1,
    every: D,
    attrs: { friendly_name: "Grid today", unit_of_measurement: "kWh", state_class: "total_increasing" },
  },
  "binary_sensor.window": {
    gen: (t) => (Math.floor(t / (3 * H)) % 4 === 0 ? "on" : "off"),
    every: 3 * H,
    attrs: { friendly_name: "Window", device_class: "window" },
  },
  "sensor.flaky": {
    gen: (t) => (Math.floor(t / (30 * MIN)) % 8 === 3 ? null : Math.round(10 + 5 * wave(t, 2 * H))),
    every: 10 * MIN,
    attrs: { friendly_name: "Flaky", unit_of_measurement: "V", state_class: "measurement" },
  },
  "sensor.no_statistics": {
    gen: (t) => Math.round(100 + 20 * wave(t, D)),
    every: 15 * MIN,
    attrs: { friendly_name: "No statistics", unit_of_measurement: "ppm" },
  },
  "climate.living": {
    gen: () => "heat",
    every: 10 * MIN,
    attrs: { friendly_name: "Thermostat" },
    attrGen: (t) => ({ friendly_name: "Thermostat", current_temperature: round(20.5 + wave(t, 4 * H), 1), temperature: 21 }),
  },
  "input_number.setpoint": {
    gen: () => 21,
    every: D,
    attrs: { friendly_name: "Setpoint", unit_of_measurement: "°C" },
  },
  // Heat pump with a daily hot-water peak around 06:00 (UTC 05:00–06:12).
  "sensor.heat_pump_flow_temperature": {
    gen: (t) => heatPump(t).flow,
    every: 5 * MIN,
    attrs: { friendly_name: "Heat pump flow temperature", unit_of_measurement: "°C", state_class: "measurement" },
    precision: 1,
  },
  "sensor.heat_pump_return_temperature": {
    gen: (t) => heatPump(t).ret,
    every: 5 * MIN,
    attrs: { friendly_name: "Heat pump return temperature", unit_of_measurement: "°C", state_class: "measurement" },
    precision: 1,
  },
  "sensor.heat_pump_spread": {
    gen: (t) => round(heatPump(t).flow - heatPump(t).ret, 1),
    every: 5 * MIN,
    attrs: { friendly_name: "Heat pump spread", unit_of_measurement: "°C", state_class: "measurement" },
    precision: 1,
  },
  // Enum states as a heat pump reports them (mapped to numbers with transform in the tests).
  "sensor.operating_mode": {
    gen: (t) => (((t % D) + D) % D) % (6 * H) < 15 * MIN ? "system_operationmode_defrost" : "system_operationmode_heating",
    every: 5 * MIN,
    attrs: { friendly_name: "Operating mode" },
  },
  "sensor.heater_stage_1": {
    gen: (t) => ((((t % D) + D) % D) / H >= 5 && (((t % D) + D) % D) / H < 5.5 ? "w2_status_ein" : "w2_status_aus"),
    every: 5 * MIN,
    attrs: { friendly_name: "Heater stage 1" },
  },
  // Stage 2 runs together with stage 1 (05:00–05:15 UTC) and alone (14:00–14:20 UTC).
  "sensor.heater_stage_2": {
    gen: (t) => {
      const h = (((t % D) + D) % D) / H;
      return (h >= 5 && h < 5.25) || (h >= 14 && h < 14 + 1 / 3) ? "w2_status_ein" : "w2_status_aus";
    },
    every: 5 * MIN,
    attrs: { friendly_name: "Heater stage 2" },
  },
  "sensor.power_demand": {
    gen: (t) => Math.round(30 + 25 * wave(t, 8 * H)),
    every: 5 * MIN,
    attrs: { friendly_name: "Power demand", unit_of_measurement: "%", state_class: "measurement" },
  },
  // Daily coefficient of performance: "yesterday" holds the previous day's value all day, "today" runs up.
  "sensor.cop_yesterday": {
    gen: (t) => dailyCop(Math.floor(t / D) - 1),
    every: H,
    attrs: { friendly_name: "COP yesterday", unit_of_measurement: "", state_class: "measurement" },
  },
  "sensor.cop_today": {
    gen: (t) => round(dailyCop(Math.floor(t / D)) * Math.min(1, 0.5 + (((t % D) + D) % D) / D), 2),
    every: H,
    attrs: { friendly_name: "COP today", unit_of_measurement: "", state_class: "measurement" },
  },
  // Monthly coefficient of performance: runs up within each month (local calendar) and starts over on the 1st.
  "sensor.cop_month": {
    gen: (t) => {
      const d = new Date(t);
      const month = d.getFullYear() * 12 + d.getMonth();
      return round(2.6 + 1.4 * Math.abs(Math.sin(month * 0.9)) - 0.3 / d.getDate(), 2);
    },
    every: H,
    attrs: { friendly_name: "COP this month", unit_of_measurement: "", state_class: "measurement" },
  },
  // Two PV strings (for combine); 0 at night.
  ...Object.fromEntries(
    (["east", "west"] as const).map((side, k) => [
      `sensor.pv_${side}`,
      {
        gen: (t: number) => {
          const hour = (((t % D) + D) % D) / H + 1; // local-ish (UTC+1)
          const sun = Math.sin(((hour - 7 - k * 1.5) / 10) * Math.PI);
          return hour > 7 + k * 1.5 && hour < 17 + k * 1.5 ? Math.round(2400 * sun * (0.8 + 0.2 * wave(t, 50 * MIN))) : 0;
        },
        every: MIN,
        attrs: { friendly_name: `PV ${side}`, unit_of_measurement: "W", state_class: "measurement", device_class: "power" },
      } satisfies MockEntity,
    ]),
  ),
  // Electricity price with today's and tomorrow's hourly prices in an attribute (source: state + map).
  "sensor.electricity_price": {
    gen: (t) => priceAt(t),
    every: H,
    attrs: { friendly_name: "Electricity price", unit_of_measurement: "€/kWh" },
    attrGen: (t) => {
      const day = Math.floor(t / D) * D;
      return {
        friendly_name: "Electricity price",
        unit_of_measurement: "€/kWh",
        prices: Array.from({ length: 48 }, (_, h) => ({ start: new Date(day + h * H).toISOString(), price: priceAt(day + h * H) })),
      };
    },
  },
  // Answers weather.get_forecasts (source: service + map).
  "weather.home": {
    gen: () => "sunny",
    every: H,
    attrs: { friendly_name: "Home", temperature: 4, temperature_unit: "°C", wind_speed_unit: "km/h" },
  },
  // Power of single devices (treemap and sankey examples), by the UTC hour of day.
  ...Object.fromEntries(
    (
      [
        ["heat_pump", "Heat pump", (t: number) => Math.round(500 + 500 * Math.max(0, wave(t, D, -2 * H)))],
        ["fridge", "Fridge", (t: number) => (Math.floor(t / (40 * MIN)) % 2 ? 110 : 4)],
        ["washer", "Washing machine", (t: number) => (hourOf(t) >= 8 && hourOf(t) < 10 ? 850 : 0)],
        ["lights", "Lights", (t: number) => (hourOf(t) >= 15 && hourOf(t) < 22 ? 180 : hourOf(t) >= 5 && hourOf(t) < 7 ? 120 : 8)],
        ["tv", "TV", (t: number) => (hourOf(t) >= 17 && hourOf(t) < 21 ? 110 : 1)],
        ["office", "Office", (t: number) => (hourOf(t) >= 7 && hourOf(t) < 16 ? 240 : 25)],
      ] as const
    ).map(([id, name, gen]) => [
      `sensor.power_${id}`,
      {
        gen,
        every: MIN,
        attrs: { friendly_name: name, unit_of_measurement: "W", state_class: "measurement", device_class: "power" },
        precision: 0,
      } satisfies MockEntity,
    ]),
  ),
  // Room temperatures (radar example): each room a little warmer or cooler, following the day.
  ...Object.fromEntries(
    (
      [
        ["kitchen", "Kitchen", 21.5, 0],
        ["bedroom", "Bedroom", 18.5, 2],
        ["bathroom", "Bathroom", 23, 4],
        ["office", "Office", 21, 6],
        ["kids_room", "Kids room", 20.5, 8],
      ] as const
    ).map(([id, name, base, phase]) => [
      `sensor.temperature_${id}`,
      {
        gen: (t: number) => round(base + 1.2 * wave(t, D, -phase * H) + 0.2 * wave(t, 50 * MIN), 1),
        every: 5 * MIN,
        attrs: { friendly_name: name, unit_of_measurement: "°C", state_class: "measurement", device_class: "temperature" },
        precision: 1,
      } satisfies MockEntity,
    ]),
  ),
  ...Object.fromEntries(
    [1, 2, 3, 4, 5].map((n) => [
      `sensor.cpu_${n}`,
      {
        gen: (t: number) => Math.round(30 + 10 * n + 15 * wave(t, (2 + n) * H, n * H)),
        every: MIN,
        attrs: { friendly_name: `CPU ${n}`, unit_of_measurement: "%", state_class: "measurement" },
      } satisfies MockEntity,
    ]),
  ),
};

// The IDs used in README.md and examples/ behave like their mock counterparts, so the docs are rendered by the tests.
// Two get calmer, more realistic data of their own for the README pictures (npm run docs:screenshot).
ENTITIES["sensor.living_room_temperature"] = {
  ...ENTITIES["sensor.temp_living"],
  gen: (t) => round(21 + 1.2 * wave(t, D, -8 * H) + 0.15 * wave(t, 5 * H)),
  every: 5 * MIN,
};
// Use per hour: 0.45 kWh on average, more in the evening, a bit different every day; the reading is its integral.
ENTITIES["sensor.grid_energy"] = {
  ...ENTITIES["sensor.energy_grid"],
  gen: (t) => {
    const h = (t - EPOCH) / H;
    return round(0.45 * h - ((0.25 * 24) / (2 * Math.PI)) * Math.cos((2 * Math.PI * (t - 12 * H)) / D) - ((0.12 * 6) / (2 * Math.PI)) * Math.cos((2 * Math.PI * t) / (6 * H)) - ((0.06 * 37) / (2 * Math.PI)) * Math.cos((2 * Math.PI * t) / (37 * H)), 3);
  },
};
// A heat pump's own outdoor sensor with day-to-day weather on top, and its daily COP, which rises with the day's
// average temperature (for the COP over outdoor temperature example: points that spread and correlate).
const weatherOf = (day: number) => 4 + 3 * wave(day * D, 365 * D, -100 * D) + 5 * Math.sin(day * 2.3) * Math.cos(day * 0.7);
ENTITIES["sensor.heat_pump_outdoor_temperature"] = {
  ...ENTITIES["sensor.temp_outdoor"],
  gen: (t) => round(weatherOf(Math.floor(t / D)) + 4 * wave(t, D, -9 * H), 1),
  attrs: { ...ENTITIES["sensor.temp_outdoor"].attrs, friendly_name: "Heat pump outdoor temperature" },
};
ENTITIES["sensor.heat_pump_cop"] = {
  gen: (t) => {
    const day = Math.floor(t / D);
    return round(3.2 + 0.1 * weatherOf(day) + 0.25 * Math.sin(day * 5.1), 2);
  },
  every: H,
  attrs: { friendly_name: "Heat pump COP", unit_of_measurement: "", state_class: "measurement" },
};
// The heat pump's energy meters (total_increasing kWh): the colder the day, the more electricity it uses; the heat is
// that times the day's COP. Each meter is the running sum of the days before plus the part of today so far.
function dailyMeter(perDay: (day: number) => number): (t: number) => number {
  const start = Math.floor(EPOCH / D);
  const sums = [0];
  const before = (day: number) => {
    for (let d = start + sums.length - 1; d < day; d++) sums.push(sums[sums.length - 1] + perDay(d));
    return day <= start ? 0 : sums[day - start];
  };
  return (t) => {
    const day = Math.floor(t / D);
    return round(before(day) + (perDay(day) * (((t % D) + D) % D)) / D, 3);
  };
}
const electricityOf = (day: number) => Math.max(5, 15 - 1.1 * weatherOf(day));
const heatOf = (day: number) => electricityOf(day) * (3.2 + 0.1 * weatherOf(day) + 0.25 * Math.sin(day * 5.1));
ENTITIES["sensor.heat_pump_electricity"] = {
  gen: dailyMeter(electricityOf),
  every: H,
  attrs: { friendly_name: "Heat pump electricity", unit_of_measurement: "kWh", state_class: "total_increasing", device_class: "energy" },
  precision: 1,
};
ENTITIES["sensor.heat_pump_heat"] = {
  gen: dailyMeter(heatOf),
  every: H,
  attrs: { friendly_name: "Heat pump heat", unit_of_measurement: "kWh", state_class: "total_increasing", device_class: "energy" },
  precision: 1,
};
// The heat pump's power: more on cold days and in the cold early hours, a hot-water peak around 06:00, pauses when
// it is mild (for the heatmap example: a pattern that differs from day to day).
ENTITIES["sensor.heat_pump_power"] = {
  gen: (t) => {
    const day = Math.floor(t / D);
    const h = hourOf(t);
    const need = Math.max(0, 9 - weatherOf(day) - 3 * wave(t, D, -9 * H)) / 12;
    const water = h >= 5 && h < 6 ? 2300 : 0;
    const cycling = wave(t, (70 + 20 * Math.sin(day)) * MIN) > -0.3 ? 1 : 0.15;
    return Math.round(water || 1400 * need * cycling);
  },
  every: 5 * MIN,
  attrs: { friendly_name: "Heat pump power", unit_of_measurement: "W", state_class: "measurement", device_class: "power" },
  precision: 0,
};
// A waste collection calendar (answers calendar.get_events): residual waste every other Monday, recycling every
// other Thursday, paper every fourth Tuesday.
ENTITIES["calendar.waste_collection"] = {
  gen: () => "off",
  every: D,
  attrs: { friendly_name: "Waste collection" },
};
function wasteEvents(from: number, to: number): { start: string; end: string; summary: string }[] {
  const day = (d: number) => new Date(d * D).toISOString().slice(0, 10);
  const out = [];
  for (let d = Math.floor(from / D); d * D < to; d++) {
    const week = Math.floor((d + 3) / 7); // days since 1970-01-01 (a Thursday) + 3 → weeks starting on Monday
    const weekday = (d + 3) % 7; // 0 = Monday
    const summary = weekday === 0 && week % 2 === 0 ? "Residual waste" : weekday === 3 && week % 2 === 1 ? "Recycling" : weekday === 1 && week % 4 === 1 ? "Paper" : "";
    if (summary && d * D >= from - D) out.push({ start: day(d), end: day(d + 1), summary });
  }
  return out;
}
const ALIASES: Record<string, string> = {
  "sensor.outdoor_temperature": "sensor.temp_outdoor",
  "sensor.grid_energy_today": "sensor.energy_grid_today",
  "sensor.pv_energy_today": "sensor.energy_pv_today",
  "sensor.cop_this_month": "sensor.cop_month",
  "sensor.house_power": "sensor.power",
  "sensor.pv_east_power": "sensor.pv_east",
  "sensor.pv_west_power": "sensor.pv_west",
};
for (const [alias, id] of Object.entries(ALIASES)) ENTITIES[alias] = ENTITIES[id];

/** The recorder keeps 10 days of states; older data only exists as statistics. */
export const PURGE_KEEP = 10 * D;

const asState = (v: number | string | null) => (v === null ? "unavailable" : String(v));

function stateAt(id: string, t: number): HassEntity {
  const e = ENTITIES[id];
  const sampled = Math.floor(t / e.every) * e.every;
  const iso = new Date(sampled).toISOString();
  return {
    entity_id: id,
    state: asState(e.gen(sampled)),
    attributes: e.attrGen ? e.attrGen(sampled) : e.attrs,
    last_changed: iso,
    last_updated: iso,
  };
}

/** States recorded from a real HA instance (see dev/recordings/README.md). */
export interface Recording {
  recorded_at: number;
  states: Record<string, { state: string; attributes: Record<string, unknown>; precision?: number }>;
  history: { states: Record<string, [string, number][]> };
}

export interface MockOptions {
  darkMode?: boolean;
  language?: string;
  recording?: Recording;
  timeZoneMode?: "local" | "server";
  serverTimeZone?: string;
  /** Entities that do not exist (yet). */
  hidden?: string[];
}

export interface MockStats {
  /** Open live subscriptions. */
  subscriptions: number;
  subscribeCalls: number;
  statisticsCalls: number;
  serviceCalls: number;
  hassUpdates: number;
}

export class MockHass {
  hass!: HomeAssistant;
  stats: MockStats = { subscriptions: 0, subscribeCalls: 0, statisticsCalls: 0, serviceCalls: 0, hassUpdates: 0 };
  private listeners: ((h: HomeAssistant) => void)[] = [];
  private streams = new Set<{ ids: string[]; cb: (m: unknown) => void; attrs: boolean }>();
  private lastTick: number;

  constructor(public options: MockOptions = {}) {
    this.rebuild();
    this.lastTick = Date.now();
    setInterval(() => this.tick(), 1000);
  }

  onUpdate(cb: (h: HomeAssistant) => void): void {
    this.listeners.push(cb);
  }

  set(options: Partial<MockOptions>): void {
    Object.assign(this.options, options);
    this.rebuild();
    this.publish();
  }

  /** Sends the full history again on every open subscription, like after a WebSocket reconnect. */
  replayHistory(): void {
    for (const sub of this.streams) sub.cb(this.historyMessage(sub.ids, Date.now() - 2 * H, Date.now(), sub.attrs));
  }

  private rebuild(): void {
    const now = Date.now();
    const o = this.options;
    const states: Record<string, HassEntity> = {};
    for (const id of Object.keys(ENTITIES)) if (!o.hidden?.includes(id)) states[id] = stateAt(id, now);
    const entities: NonNullable<HomeAssistant["entities"]> = {};
    for (const [id, e] of Object.entries(ENTITIES)) if (e.precision !== undefined) entities[id] = { entity_id: id, display_precision: e.precision };
    const precisions: Record<string, number | undefined> = Object.fromEntries(Object.entries(ENTITIES).map(([id, e]) => [id, e.precision]));
    for (const [id, r] of Object.entries(o.recording?.states ?? {})) {
      const iso = new Date(o.recording!.recorded_at).toISOString();
      states[id] = { entity_id: id, state: r.state, attributes: r.attributes, last_changed: iso, last_updated: iso };
      if (r.precision !== undefined) entities[id] = { entity_id: id, display_precision: r.precision };
      precisions[id] = r.precision;
    }
    const language = o.language ?? "en";
    // Like HA: a new hass object, but the objects that did not change stay the same (states of entities without a
    // new state, theme, locale, registry).
    const prev = this.hass as HomeAssistant | undefined;
    const keep = <T>(old: T | undefined, value: T): T => (old !== undefined && JSON.stringify(old) === JSON.stringify(value) ? old : value);
    for (const id of Object.keys(states)) states[id] = keep(prev?.states[id], states[id]);
    this.hass = {
      states,
      entities: keep(prev?.entities, entities),
      config: keep(prev?.config, { time_zone: o.serverTimeZone ?? "Europe/Berlin" }),
      locale: keep(prev?.locale, { language, time_zone: o.timeZoneMode ?? "local", number_format: "language" }),
      language,
      themes: keep(prev?.themes, { darkMode: !!o.darkMode, theme: "default" }),
      formatEntityState(s: HassEntity) {
        const n = Number(s.state);
        if (!Number.isFinite(n)) return s.state;
        const p = precisions[s.entity_id];
        const text = new Intl.NumberFormat(language, p === undefined ? {} : { minimumFractionDigits: p, maximumFractionDigits: p }).format(n);
        return s.attributes.unit_of_measurement ? `${text} ${s.attributes.unit_of_measurement}` : text;
      },
      connection: {
        subscribeMessage: <T>(cb: (m: T) => void, msg: Record<string, any>) => this.subscribe(cb as (m: unknown) => void, msg),
      },
      callWS: <T>(msg: Record<string, any>) => this.callWS(msg) as Promise<T>,
    };
  }

  private publish(): void {
    this.stats.hassUpdates++;
    for (const l of this.listeners) l(this.hass);
  }

  private row(id: string, t: number, withAttrs: boolean): Record<string, unknown> {
    const e = ENTITIES[id];
    const row: Record<string, unknown> = { s: asState(e.gen(t)), lu: t / 1000 };
    if (withAttrs) row.a = e.attrGen ? e.attrGen(t) : e.attrs;
    return row;
  }

  private historyMessage(ids: string[], start: number, end: number, withAttrs: boolean) {
    const now = Date.now();
    const states: Record<string, unknown[]> = {};
    for (const id of ids) {
      const recorded = this.options.recording?.history.states[id];
      if (recorded) {
        // Like HA: the state in effect at the start first (time clamped to the start), then the changes.
        let before: [string, number] | undefined;
        const rows: Record<string, unknown>[] = [];
        for (const [s, t] of recorded) {
          if (t <= start) before = [s, t];
          else if (t <= end) rows.push({ s, lu: t / 1000 });
        }
        if (before) rows.unshift({ s: before[0], lu: start / 1000 });
        states[id] = rows;
        continue;
      }
      const e = ENTITIES[id];
      if (!e || this.options.hidden?.includes(id)) continue;
      const kept = Math.max(start, now - PURGE_KEEP);
      const rows: Record<string, unknown>[] = [];
      const first = Math.floor(kept / e.every) * e.every;
      // Like HA: the state in effect at the start comes first, its time clamped to the start.
      if (start >= now - PURGE_KEEP) rows.push({ ...this.row(id, first, withAttrs), lu: Math.max(first, start) / 1000 });
      for (let t = first + e.every; t <= end; t += e.every) rows.push(this.row(id, t, withAttrs));
      states[id] = rows;
    }
    return { states, start_time: start / 1000, end_time: end / 1000 };
  }

  private async subscribe(cb: (m: unknown) => void, msg: Record<string, any>): Promise<() => Promise<void>> {
    if (msg.type !== "history/stream") throw new Error(`unsupported subscription ${msg.type}`);
    this.stats.subscribeCalls++;
    const now = Date.now();
    const start = Date.parse(msg.start_time);
    const end = msg.end_time ? Math.min(Date.parse(msg.end_time), now) : now;
    const withAttrs = msg.no_attributes === false;
    const sub = { ids: msg.entity_ids as string[], cb, attrs: withAttrs };
    const initial = this.historyMessage(sub.ids, start, end, withAttrs);
    setTimeout(() => cb(initial), 50);
    if (!msg.end_time) {
      this.streams.add(sub);
      this.stats.subscriptions++;
    }
    return async () => {
      if (this.streams.delete(sub)) this.stats.subscriptions--;
    };
  }

  private async callWS(msg: Record<string, any>): Promise<unknown> {
    if (msg.type === "call_service") return this.callService(msg);
    if (msg.type !== "recorder/statistics_during_period") throw new Error(`unsupported command ${msg.type}`);
    this.stats.statisticsCalls++;
    const step = ({ "5minute": 5 * MIN, hour: H, day: D, week: 7 * D, month: 30 * D } as Record<string, number>)[msg.period];
    const start = Math.floor(Date.parse(msg.start_time) / step) * step;
    const end = Math.min(Date.parse(msg.end_time), Date.now());
    const types: string[] = msg.types;
    const result: Record<string, unknown[]> = {};
    for (const id of msg.statistic_ids as string[]) {
      const e = ENTITIES[id];
      if (!e || !e.attrs.state_class || this.options.hidden?.includes(id)) continue;
      const rows = [];
      // Only finished periods have statistics.
      for (let t = start; t + step <= end; t += step) {
        const samples: number[] = [];
        for (let s = t; s < t + step; s += Math.max(e.every, step / 12)) {
          const v = e.gen(s);
          if (typeof v === "number") samples.push(v);
        }
        if (!samples.length) continue;
        const a = Number(e.gen(t)) || 0;
        const b = Number(e.gen(t + step)) || 0;
        const row: Record<string, number> = { start: t, end: t + step };
        if (types.includes("mean")) row.mean = samples.reduce((x, y) => x + y, 0) / samples.length;
        if (types.includes("min")) row.min = Math.min(...samples);
        if (types.includes("max")) row.max = Math.max(...samples);
        if (types.includes("state")) row.state = b;
        if (types.includes("sum")) row.sum = b;
        if (types.includes("change")) row.change = round(b - a, 3);
        rows.push(row);
      }
      result[id] = rows;
    }
    await new Promise((r) => setTimeout(r, 30));
    return result;
  }

  /** `weather.get_forecasts` with return_response, like HA: {context, response: {entity_id: {forecast: […]}}}. */
  private async callService(msg: Record<string, any>): Promise<unknown> {
    this.stats.serviceCalls++;
    if (`${msg.domain}.${msg.service}` === "calendar.get_events" && msg.return_response) {
      const days = msg.service_data?.duration?.days ?? 1;
      const from = new Date().setHours(0, 0, 0, 0);
      const response = Object.fromEntries([msg.target?.entity_id].flat().map((id) => [id, { events: wasteEvents(from, from + days * D) }]));
      await new Promise((r) => setTimeout(r, 30));
      return { context: { id: "mock" }, response };
    }
    if (`${msg.domain}.${msg.service}` !== "weather.get_forecasts" || !msg.return_response) throw new Error(`unsupported service ${msg.domain}.${msg.service}`);
    const hourly = msg.service_data?.type !== "daily";
    const step = hourly ? H : D;
    const first = Math.ceil(Date.now() / step) * step;
    const response: Record<string, unknown> = {};
    for (const id of [msg.target?.entity_id].flat()) {
      response[id] = {
        forecast: Array.from({ length: hourly ? 48 : 7 }, (_, i) => {
          const t = first + i * step;
          // Wind: a front passes through, the wind picks up and turns from south to west and north-west.
          const wind = 14 + 10 * wave(t, 30 * H, -6 * H);
          return {
            datetime: new Date(t).toISOString(),
            temperature: round(4 + 5 * wave(t, D, -9 * H), 1),
            precipitation: round(Math.max(0, wave(t, 11 * H)) * 1.2, 1),
            wind_speed: round(wind, 1),
            wind_gust_speed: round(wind * 1.5 + 3 * Math.max(0, wave(t, 5 * H)), 1),
            wind_bearing: Math.round((200 + 110 * (0.5 + 0.5 * wave(t, 60 * H, 12 * H))) % 360),
          };
        }),
      };
    }
    await new Promise((r) => setTimeout(r, 30));
    return { context: { id: "mock" }, response };
  }

  /** Emits states recorded since the last tick, like HA's live stream, and publishes a new hass object. */
  private tick(): void {
    const now = Date.now();
    for (const sub of this.streams) {
      const states: Record<string, unknown[]> = {};
      for (const id of sub.ids) {
        const e = ENTITIES[id];
        if (!e || this.options.hidden?.includes(id)) continue;
        const rows = [];
        for (let t = Math.floor(this.lastTick / e.every) * e.every + e.every; t <= now; t += e.every) rows.push(this.row(id, t, sub.attrs));
        if (rows.length) states[id] = rows;
      }
      if (Object.keys(states).length) sub.cb({ states });
    }
    const changed = Object.values(ENTITIES).some((e) => Math.floor(now / e.every) !== Math.floor(this.lastTick / e.every));
    this.lastTick = now;
    if (changed) {
      this.rebuild();
      this.publish();
    }
  }
}
