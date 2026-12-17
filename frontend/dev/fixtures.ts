// Card configurations rendered by the dev pages and checked by the Playwright tests (e2e/fixtures.spec.ts).
// Every supported chart type, range and data case has an entry. New features add an entry here.

import type { MountOptions } from "./ha-env";

export interface FixtureExpect {
  /** Minimum number of drawn data items per series index (ECharts' list data, after dataZoom filtering). */
  drawn?: Record<number, number>;
  /** Number of x and y axes. */
  axes?: { x?: number; y?: number };
  /** Legend entries, in order. */
  legend?: string[];
  /** Number of ECharts series. */
  series?: number;
  /** Substrings that must appear in the chart's text (axis labels, titles, data labels). */
  text?: string[];
  /** A warning containing this text is shown. */
  warning?: string;
  /** setConfig throws an error containing this text (HA shows an error card). */
  configError?: string;
  /** Data checks on series index → expectation. */
  data?: Record<
    number,
    { minPoints?: number; maxPoints?: number; hasNull?: boolean; noNull?: boolean; firstBefore?: string; lastAfter?: string; contains?: number[]; nonNull?: number }
  >;
  /** Chart height in px (layout checks). */
  height?: number;
  /** The extent ECharts ended up with per y-axis index. */
  yRange?: Record<number, [number, number]>;
  /** Shaped series (range [t, lo, hi], candlestick [t, o, c, l, h], boxplot [t, …5], heatmap [x, y, v]): index → item length and count. */
  shapes?: Record<number, { length?: number; minPoints: number; maxPoints?: number }>;
  /** Data series index → time step between consecutive points (ignoring the running last one). */
  step?: Record<number, number>;
}

export interface Fixture {
  name: string;
  group: "type" | "range" | "data" | "layout" | "error";
  config: Record<string, unknown>;
  mount?: MountOptions;
  expect: FixtureExpect;
}

const s = (ha_entity: string | string[], extra: Record<string, unknown> = {}) => ({ ha_entity, ...extra });
const NOW = "2026-11-28T12:00:00Z";
export const FIXED_NOW = Date.parse(NOW);

export const FIXTURES: Fixture[] = [
  // ── Chart types with time series ────────────────────────────────────────────
  {
    name: "line",
    group: "type",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }] } },
    expect: { series: 1, legend: [], drawn: { 0: 300 }, text: ["°C"], data: { 0: { minPoints: 300 } } },
  },
  {
    name: "area two series",
    group: "type",
    config: { echarts: { series: [{ type: "line", areaStyle: {}, data: s("sensor.temp_living") }, { type: "line", areaStyle: {}, data: s("sensor.temp_outdoor") }] } },
    expect: { series: 2, legend: ["Living room", "Outdoor"], drawn: { 0: 250, 1: 250 } },
  },
  {
    name: "bars grouped hourly",
    group: "type",
    config: { echarts: { series: [{ type: "bar", data: s("sensor.power", { group: { every: "1h", func: "avg" } }) }] } },
    expect: { series: 1, drawn: { 0: 24 }, data: { 0: { minPoints: 24, maxPoints: 25 } } },
  },
  {
    name: "scatter",
    group: "type",
    config: { echarts: { series: [{ type: "scatter", data: s("sensor.humidity") }] } },
    expect: { series: 1, drawn: { 0: 50 } },
  },
  {
    name: "step line binary sensor",
    group: "type",
    config: { echarts: { series: [{ type: "line", step: "end", data: s("binary_sensor.window") }] } },
    expect: { series: 1, data: { 0: { minPoints: 8, noNull: true } } },
  },
  {
    name: "mixed line and bars, two y-axes",
    group: "type",
    config: {
      echarts: {
        series: [
          { type: "bar", name: "Energy", data: s("sensor.energy_grid", { source: "statistics", stat: "change" }) },
          { type: "line", name: "Outdoor", yAxisIndex: 1, data: s("sensor.temp_outdoor") },
        ],
        yAxis: [{}, {}],
      },
    },
    expect: { series: 2, legend: ["Energy", "Outdoor"], drawn: { 0: 20, 1: 250 }, axes: { y: 2 }, text: ["kWh", "°C"] },
  },
  {
    name: "stacked area five entities",
    group: "type",
    config: { echarts: { series: [1, 2, 3, 4, 5].map((n) => ({ type: "line", stack: "cpu", areaStyle: {}, data: s(`sensor.cpu_${n}`) })) } },
    expect: { series: 5, legend: ["CPU 1", "CPU 2", "CPU 3", "CPU 4", "CPU 5"] },
  },
  {
    name: "stacked bars from statistics",
    group: "type",
    config: {
      echarts: {
        series: [
          { type: "bar", stack: "grid", name: "Grid", data: s("sensor.energy_grid", { source: "statistics", stat: "change" }) },
          { type: "bar", stack: "grid", name: "Grid again", data: s("sensor.energy_grid", { source: "statistics", stat: "change" }) },
        ],
      },
    },
    expect: { series: 2, drawn: { 0: 20, 1: 20 } },
  },
  {
    name: "two y-axes",
    group: "type",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }, { yAxisIndex: 1, data: s("sensor.humidity") }], yAxis: [{}, { position: "right" }] } },
    expect: { series: 2, text: ["°C", "%"], axes: { y: 2 } },
  },
  {
    name: "slider zoom",
    group: "type",
    config: { echarts: { dataZoom: [{ type: "slider" }], series: [{ data: s("sensor.temp_living") }] } },
    expect: { series: 1, drawn: { 0: 300 } },
  },
  {
    name: "areas + bars, two y-axes, legend with current values",
    group: "type",
    // A typical heat pump card: flow/return as areas, the spread as 2-hour median bars on a hidden second axis.
    config: {
      span: "24h",
      height: 180,
      echarts: {
        title: { text: "Flow / return temperature" },
        series: [
          { name: "Flow", type: "line", smooth: true, areaStyle: { opacity: 0.4 }, lineStyle: { width: 1 }, itemStyle: { color: "red" }, data: s("sensor.heat_pump_flow_temperature", { fill: "last" }) },
          { name: "Return", type: "line", smooth: true, areaStyle: { opacity: 0.4 }, lineStyle: { width: 1 }, itemStyle: { color: "orange" }, data: s("sensor.heat_pump_return_temperature", { fill: "last" }) },
          { name: "Spread", type: "bar", yAxisIndex: 1, barWidth: 20, itemStyle: { color: "green" }, data: s("sensor.heat_pump_spread", { fill: "last", group: { every: "2h", func: "median" } }) },
        ],
        yAxis: [
          { min: 10, max: 60 },
          { show: false, min: 0, max: 10 },
        ],
        legend: {
          top: 32,
          formatter:
            "EVAL:(name) => name + ': ' + hass.formatEntityState(hass.states[{ Flow: 'sensor.heat_pump_flow_temperature', Return: 'sensor.heat_pump_return_temperature', Spread: 'sensor.heat_pump_spread' }[name]])",
        },
        grid: { top: 64, left: 8, right: 8, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      },
    },
    expect: {
      series: 3,
      height: 180,
      legend: ["Flow", "Return", "Spread"],
      text: ["Flow / return temperature", "Flow: 34.0 °C", "Return: 31.5 °C", "Spread: 2.5 °C"],
      drawn: { 2: 12 },
      yRange: { 0: [10, 60], 1: [0, 10] },
      // Bars sit in the middle of their 2-hour bucket, so no time shift is needed.
      step: { 2: 2 * 3600_000 },
      data: { 0: { minPoints: 280, firstBefore: "2026-11-27T12:05:00Z" }, 2: { minPoints: 12, maxPoints: 13, firstBefore: "2026-11-27T14:00:00Z" } },
    },
  },
  {
    name: "line + stacked bars from text states (transform)",
    group: "type",
    // Power demand as a step line; defrost and heater stage are enum sensors mapped to numbers.
    config: {
      span: "24h",
      height: 200,
      echarts: {
        title: { text: "Power" },
        series: [
          { name: "Demand", type: "line", step: "end", lineStyle: { width: 1 }, data: s("sensor.power_demand", { fill: "last", group: { every: "5m", func: "median" } }) },
          {
            name: "Defrost",
            type: "bar",
            stack: "stages",
            yAxisIndex: 1,
            data: s("sensor.operating_mode", { fill: "last", group: { every: "5m", func: "min" }, transform: "EVAL:(x) => String(x).toLowerCase() === 'system_operationmode_defrost' ? -0.05 : 0" }),
          },
          {
            name: "Heater 1",
            type: "bar",
            stack: "stages",
            yAxisIndex: 1,
            data: s("sensor.heater_stage_1", { fill: "last", group: { every: "5m", func: "max" }, transform: "EVAL:(x) => x === 'w2_status_ein' ? 1 : 0" }),
          },
        ],
        yAxis: [
          { min: 0, max: 100 },
          { show: false, min: -0.05, max: 2 },
        ],
      },
    },
    expect: {
      series: 3,
      height: 200,
      data: { 0: { minPoints: 280, noNull: true }, 1: { minPoints: 280, contains: [-0.05, 0] }, 2: { minPoints: 280, contains: [1, 0] } },
    },
  },
  {
    name: "power with defrost and two heater stages (both on, each alone)",
    group: "type",
    // The "Leistung" card: demand line, defrost as a small negative bar, heater stages stacked as bars.
    config: {
      span: "24h",
      height: 231,
      echarts: {
        title: { text: "Leistung", left: 4, textStyle: { fontSize: 16, fontWeight: 400, color: "var(--secondary-text-color)" } },
        series: [
          { name: "Leistung", type: "line", step: "end", lineStyle: { width: 1 }, itemStyle: { color: "Dodgerblue" }, data: s("sensor.power_demand", { fill: "last", group: { every: "5m", func: "median" } }) },
          {
            name: "Abtauen",
            type: "bar",
            stack: "stages",
            yAxisIndex: 1,
            barWidth: 7,
            itemStyle: { color: "#FFFFFF" },
            data: s("sensor.operating_mode", { fill: "last", group: { every: "5m", func: "min" }, transform: "EVAL:(x) => String(x).toLowerCase() === 'system_operationmode_defrost' ? -0.05 : 0" }),
          },
          {
            name: "1. Heizstab",
            type: "bar",
            stack: "stages",
            yAxisIndex: 1,
            barWidth: 7,
            itemStyle: { color: "#F7941D" },
            data: s("sensor.heater_stage_1", { fill: "last", group: { every: "5m", func: "max" }, transform: "EVAL:(x) => String(x).toLowerCase() === 'w2_status_ein' ? 1 : 0" }),
          },
          {
            name: "2. Heizstab",
            type: "bar",
            stack: "stages",
            yAxisIndex: 1,
            barWidth: 7,
            itemStyle: { color: "#ED1B24" },
            data: s("sensor.heater_stage_2", { fill: "last", group: { every: "5m", func: "max" }, transform: "EVAL:(x) => String(x).toLowerCase() === 'w2_status_ein' ? 1 : 0" }),
          },
        ],
        yAxis: [
          { min: 0, max: 100, splitNumber: 2, splitLine: { show: false } },
          { show: false, min: -0.05, max: 2 },
        ],
        legend: { top: 0, right: 0 },
      },
    },
    expect: {
      series: 4,
      height: 231,
      legend: ["Leistung", "Abtauen", "1. Heizstab", "2. Heizstab"],
      data: { 1: { contains: [-0.05, 0] }, 2: { contains: [1, 0] }, 3: { contains: [1, 0] } },
    },
  },
  {
    name: "daily bars from hourly statistics, today from history, colors by value",
    group: "type",
    // Day D's value is what the "yesterday" sensor shows on day D+1: statistics shifted back one day, one median per day.
    config: {
      span: { start: "day", offset: "-10d", duration: "11d" },
      height: 160,
      echarts: {
        tooltip: { show: false },
        legend: { show: false },
        series: [
          {
            name: "COP",
            type: "bar",
            stack: "cop",
            label: { show: true, position: "top" },
            itemStyle: { color: "EVAL:({ value }) => value[1] >= 3.5 ? '#43a047' : value[1] >= 2.9 ? '#cddc39' : '#e65100'" },
            data: s("sensor.cop_yesterday", { source: "statistics", period: "hour", stat: "mean", offset: "+1d", group: { every: "1d", func: "median" }, transform: "EVAL:(x) => Math.round(x * 100) / 100" }),
          },
          {
            name: "Today",
            type: "bar",
            stack: "cop",
            itemStyle: { color: "#9e9e9e" },
            data: s("sensor.cop_today", { source: "history", group: { every: "1d", func: "last" }, transform: "EVAL:(x, t) => t >= new Date().setHours(0, 0, 0, 0) ? x : null" }),
          },
        ],
        yAxis: { min: 0, show: false },
      },
    },
    expect: {
      series: 2,
      height: 160,
      drawn: { 0: 11 },
      // A date under each bar, thinned out where they would touch.
      text: ["Nov 2"],
      data: { 0: { minPoints: 11, maxPoints: 11, nonNull: 10 }, 1: { minPoints: 11, maxPoints: 11, nonNull: 1 } },
    },
  },
  {
    name: "monthly bars over 13 calendar months",
    group: "range",
    // One bar per calendar month: the month's last hourly mean of a sensor that starts over on the 1st.
    config: {
      span: { start: "month", offset: "-12mo", duration: "13mo" },
      height: 200,
      echarts: {
        series: [
          {
            name: "COP",
            type: "bar",
            barWidth: "70%",
            itemStyle: { borderRadius: [3, 3, 0, 0] },
            label: { show: true, position: "top", formatter: "EVAL:(p) => p.value[1] == null ? '' : p.value[1].toFixed(2)" },
            data: s("sensor.cop_month", { source: "statistics", period: "hour", stat: "mean", group: { every: "1mo", func: "last" } }),
          },
        ],
        yAxis: { min: 0 },
      },
    },
    expect: {
      series: 1,
      drawn: { 0: 13 },
      text: ["2026"],
      data: { 0: { minPoints: 13, maxPoints: 13, nonNull: 13 } },
    },
  },

  // ── Chart types with current values ─────────────────────────────────────────
  {
    name: "bars of current values (categories)",
    group: "type",
    config: {
      echarts: {
        xAxis: { type: "category", data: ["CPU 1", "CPU 2", "CPU 3"] },
        yAxis: {},
        series: [{ type: "bar", name: "Load", data: [s("sensor.cpu_1"), s("sensor.cpu_2"), s("sensor.cpu_3")] }],
      },
    },
    expect: { series: 1, drawn: { 0: 3 }, text: ["CPU 2"] },
  },
  {
    name: "horizontal bars of current values",
    group: "type",
    config: {
      echarts: {
        xAxis: { type: "value" },
        yAxis: { type: "category", data: ["Living", "Outdoor"] },
        series: [{ type: "bar", name: "Temperature", data: [s("sensor.temp_living"), s("sensor.temp_outdoor")] }],
      },
    },
    expect: { series: 1, drawn: { 0: 2 }, text: ["Living"] },
  },
  {
    name: "radar",
    group: "type",
    config: {
      echarts: {
        radar: { indicator: [1, 2, 3, 4, 5].map((n) => ({ name: `CPU ${n}`, max: 100 })) },
        series: [{ type: "radar", data: [{ name: "Load", value: [1, 2, 3, 4, 5].map((n) => s(`sensor.cpu_${n}`)) }] }],
      },
    },
    expect: { series: 1, drawn: { 0: 1 }, text: ["CPU 3"] },
  },
  {
    name: "treemap",
    group: "type",
    config: { echarts: { series: [{ type: "treemap", data: [1, 2, 3].map((n) => ({ name: `CPU ${n}`, value: s(`sensor.cpu_${n}`) })) }] } },
    expect: { series: 1, text: ["CPU 1"] },
  },
  {
    name: "heatmap of current values",
    group: "type",
    config: {
      echarts: {
        xAxis: { type: "category", data: ["Living", "Outdoor"] },
        yAxis: { type: "category", data: ["Temperature", "CPU"] },
        visualMap: { min: 0, max: 50, show: false },
        series: [
          {
            type: "heatmap",
            data: [
              [0, 0, s("sensor.temp_living")],
              [1, 0, s("sensor.temp_outdoor")],
              [0, 1, s("sensor.cpu_1")],
              [1, 1, s("sensor.cpu_2")],
            ],
          },
        ],
      },
    },
    expect: { series: 1, drawn: { 0: 4 } },
  },
  {
    name: "pie",
    group: "type",
    config: { echarts: { series: [{ type: "pie", data: [s("sensor.energy_pv_today"), s("sensor.energy_grid_today")] }] } },
    expect: { legend: ["PV today", "Grid today"], drawn: { 0: 2 } },
  },
  {
    name: "donut",
    group: "type",
    config: { echarts: { series: [{ type: "pie", radius: ["40%", "65%"], data: [s("sensor.energy_pv_today"), s("sensor.energy_grid_today")] }] } },
    expect: { legend: ["PV today", "Grid today"], drawn: { 0: 2 } },
  },
  {
    name: "gauge",
    group: "type",
    config: { echarts: { series: [{ type: "gauge", data: [s("sensor.humidity")] }] } },
    expect: { drawn: { 0: 1 } },
  },
  {
    name: "rose (polar area)",
    group: "type",
    config: { echarts: { series: [{ type: "pie", roseType: "area", data: [1, 2, 3].map((n) => s(`sensor.cpu_${n}`)) }] } },
    expect: { legend: ["CPU 1", "CPU 2", "CPU 3"], drawn: { 0: 3 } },
  },

  // ── Shapes, heatmaps, combined and mapped data ──────────────────────────────
  {
    name: "range band: hourly min/max with the average line",
    group: "type",
    config: {
      height: 260,
      echarts: {
        series: [
          { name: "Min/max", type: "custom", data: s("sensor.temp_outdoor", { group: { every: "1h", func: "range" } }) },
          { name: "Average", type: "line", data: s("sensor.temp_outdoor", { group: { every: "1h", func: "avg" } }) },
        ],
      },
    },
    expect: { series: 2, legend: ["Min/max", "Average"], shapes: { 0: { length: 3, minPoints: 24, maxPoints: 26 } }, data: { 1: { minPoints: 24 } } },
  },
  {
    name: "candlestick: power per 2 hours",
    group: "type",
    config: { echarts: { series: [{ type: "candlestick", data: s("sensor.power", { group: { every: "2h", func: "ohlc" } }) }] } },
    expect: { series: 1, drawn: { 0: 12 }, shapes: { 0: { length: 5, minPoints: 12 } }, text: ["W"] },
  },
  {
    name: "boxplot: outdoor temperature per day",
    group: "type",
    config: { span: { start: "day", offset: "-6d", duration: "7d" }, echarts: { series: [{ type: "boxplot", data: s("sensor.temp_outdoor", { group: { every: "1d", func: "box" } }) }] } },
    expect: { series: 1, drawn: { 0: 7 }, shapes: { 0: { length: 6, minPoints: 7, maxPoints: 7 } }, text: ["Nov 22", "Nov 28"] },
  },
  {
    name: "heatmap: power per hour, a row per day",
    group: "type",
    config: {
      span: { start: "day", offset: "-6d", duration: "7d" },
      height: 300,
      echarts: { series: [{ name: "Power", type: "heatmap", itemStyle: { color: "#ef6c00" }, data: s("sensor.power", { group: { every: "1h", func: "avg" }, pivot: "day" }) }] },
    },
    expect: { series: 1, drawn: { 0: 6 * 24 + 1 }, shapes: { 0: { length: 3, minPoints: 6 * 24 + 1, maxPoints: 7 * 24 } }, text: ["Nov 22", "Nov 28", "12 AM"] },
  },
  {
    name: "heatmap: daily average, a row per week",
    group: "type",
    config: {
      span: { start: "week", offset: "-3w", duration: "4w" },
      echarts: { series: [{ type: "heatmap", data: s("sensor.temp_outdoor", { group: { every: "1d", func: "avg" }, pivot: "week" }) }] },
    },
    expect: { series: 1, shapes: { 0: { length: 3, minPoints: 22, maxPoints: 28 } }, text: ["Mon", "Sun"] },
  },
  {
    name: "combine: two PV strings summed",
    group: "data",
    config: { echarts: { series: [{ type: "line", areaStyle: {}, data: s(["sensor.pv_east", "sensor.pv_west"], { combine: "sum" }) }] } },
    expect: { series: 1, legend: [], text: ["W"], data: { 0: { minPoints: 300, noNull: true } } },
  },
  {
    name: "combine: difference of two temperatures, live in the title",
    group: "data",
    config: {
      echarts: {
        title: { text: s(["sensor.temp_living", "sensor.temp_outdoor"], { combine: "diff" }) },
        series: [{ name: "Inside − outside", data: s(["sensor.temp_living", "sensor.temp_outdoor"], { combine: "diff" }) }],
      },
    },
    expect: { series: 1, text: ["°C"], data: { 0: { minPoints: 100 } } },
  },
  {
    name: "donut: average CPU load over the span (reduce)",
    group: "data",
    config: { echarts: { series: [{ type: "pie", radius: ["40%", "65%"], data: [1, 2, 3].map((n) => s(`sensor.cpu_${n}`, { reduce: "avg" })) }] } },
    expect: { series: 1, drawn: { 0: 3 }, legend: ["CPU 1", "CPU 2", "CPU 3"] },
  },
  {
    name: "source state: hourly prices from an attribute",
    group: "data",
    config: {
      span: { start: "day", duration: "2d" },
      echarts: { series: [{ type: "bar", name: "Price", data: s("sensor.electricity_price", { source: "state", map: "EVAL:(state) => state.attributes.prices.map((p) => [p.start, p.price])" }) }] },
    },
    expect: { series: 1, text: ["€/kWh"], data: { 0: { minPoints: 48, maxPoints: 48, noNull: true } } },
  },
  {
    name: "source service: weather forecast for the next 48 hours",
    group: "data",
    config: {
      span: { start: "hour", duration: "48h" },
      echarts: {
        series: [
          {
            name: "Forecast",
            data: s("weather.home", {
              source: "service",
              service: "weather.get_forecasts",
              service_data: { type: "hourly" },
              map: "EVAL:(response) => response['weather.home'].forecast.map((f) => [f.datetime, f.temperature])",
            }),
          },
        ],
      },
    },
    expect: { series: 1, data: { 0: { minPoints: 47, noNull: true } } },
  },
  {
    name: "map errors show as a warning",
    group: "data",
    config: { echarts: { series: [{ data: s("sensor.electricity_price", { source: "state", map: "EVAL:(state) => state.attributes.nothing.map((p) => p)" }) }] } },
    expect: { warning: "map: Cannot read properties of undefined" },
  },

  // ── Ranges ──────────────────────────────────────────────────────────────────
  {
    name: "1 hour of a 10 s sensor",
    group: "range",
    config: { span: "1h", echarts: { series: [{ data: s("sensor.power") }] } },
    expect: { data: { 0: { minPoints: 300, maxPoints: 400 } } },
  },
  {
    name: "zoom loads data before the span",
    group: "range",
    // Toolbox in HA colors; zooming out past the span start loads history (statistics beyond 7 days).
    config: { span: "24h", echarts: { dataZoom: [{ type: "inside" }], series: [{ data: s("sensor.power") }] } },
    expect: { data: { 0: { minPoints: 300 } } },
  },
  {
    name: "6 hours",
    group: "range",
    config: { span: "6h", echarts: { series: [{ data: s("sensor.temp_living") }] } },
    expect: { data: { 0: { minPoints: 150, firstBefore: "2026-11-28T06:01:00Z" } } },
  },
  {
    name: "24 hours of a 10 s sensor is downsampled",
    group: "range",
    config: { span: "24h", echarts: { series: [{ data: s("sensor.power") }] } },
    expect: { data: { 0: { minPoints: 300, maxPoints: 1100 } } },
  },
  {
    name: "7 days",
    group: "range",
    config: { span: "7d", echarts: { series: [{ data: s("sensor.temp_outdoor") }] } },
    expect: { data: { 0: { minPoints: 300, firstBefore: "2026-11-21T12:10:00Z" } } },
  },
  {
    name: "30 days: statistics backfill before purged history",
    group: "range",
    config: { span: "30d", echarts: { series: [{ data: s("sensor.temp_outdoor") }] } },
    expect: { data: { 0: { firstBefore: "2026-10-29T13:00:00Z", lastAfter: "2026-11-28T11:00:00Z" } } },
  },
  {
    name: "30 days without statistics: only kept history",
    group: "range",
    config: { span: "30d", echarts: { series: [{ data: s("sensor.no_statistics") }] } },
    expect: { data: { 0: { minPoints: 100 } } },
  },
  {
    name: "explicit history source does not backfill",
    group: "range",
    config: { span: "30d", echarts: { series: [{ data: s("sensor.temp_outdoor", { source: "history" }) }] } },
    expect: { data: { 0: { minPoints: 100 } } },
  },
  {
    name: "1 year of daily statistics",
    group: "range",
    config: { span: "365d", echarts: { series: [{ data: s("sensor.temp_outdoor", { source: "statistics", period: "day" }) }] } },
    expect: { data: { 0: { minPoints: 360, maxPoints: 366 } } },
  },
  {
    name: "today, hourly energy",
    group: "range",
    config: { span: { start: "day" }, echarts: { series: [{ type: "bar", data: s("sensor.energy_grid", { source: "statistics", stat: "change" }) }] } },
    expect: { data: { 0: { minPoints: 11, maxPoints: 13 } } },
  },
  {
    name: "yesterday via span offset",
    group: "range",
    config: { span: { start: "day", offset: "-1d" }, echarts: { series: [{ data: s("sensor.temp_living") }] } },
    expect: { data: { 0: { firstBefore: "2026-11-26T23:05:00Z", lastAfter: "2026-11-27T22:50:00Z" } } },
  },
  {
    name: "this week",
    group: "range",
    config: { span: { start: "week" }, echarts: { series: [{ data: s("sensor.temp_outdoor") }] } },
    expect: { data: { 0: { firstBefore: "2026-11-23T00:00:00Z" } } },
  },
  {
    name: "this month, daily statistics",
    group: "range",
    config: { span: { start: "month" }, echarts: { series: [{ type: "bar", data: s("sensor.energy_grid", { source: "statistics", period: "day", stat: "change" }) }] } },
    expect: { data: { 0: { minPoints: 26, maxPoints: 28 } } },
  },
  {
    name: "compare with yesterday (offset)",
    group: "range",
    config: {
      echarts: {
        series: [
          { name: "Today", data: s("sensor.temp_living") },
          { name: "Yesterday", data: s("sensor.temp_living", { offset: "-1d" }) },
        ],
      },
    },
    expect: { series: 2, legend: ["Today", "Yesterday"], data: { 1: { minPoints: 300, firstBefore: "2026-11-27T12:05:00Z" } } },
  },

  // ── Data cases ──────────────────────────────────────────────────────────────
  {
    name: "attribute history",
    group: "data",
    config: { echarts: { series: [{ data: s("climate.living", { attribute: "current_temperature" }) }] } },
    expect: { legend: [], data: { 0: { minPoints: 100, noNull: true } } },
  },
  {
    name: "unavailable keeps the last value (fill last is the default for history)",
    group: "data",
    config: { echarts: { series: [{ data: s("sensor.flaky") }] } },
    expect: { data: { 0: { noNull: true } } },
  },
  {
    name: "fill null makes gaps",
    group: "data",
    config: { echarts: { series: [{ data: s("sensor.flaky", { fill: "null" }) }] } },
    expect: { data: { 0: { hasNull: true } } },
  },
  {
    name: "transform W to kW",
    group: "data",
    config: { echarts: { series: [{ name: "kW", data: s("sensor.power", { transform: "EVAL:(x) => x / 1000" }) }] } },
    expect: { data: { 0: { minPoints: 100 } } },
  },
  {
    name: "same entity twice, raw and grouped",
    group: "data",
    config: {
      echarts: {
        series: [
          { name: "Raw", data: s("sensor.temp_living", { group: { func: "raw" } }) },
          { name: "Hourly max", data: s("sensor.temp_living", { group: { every: "1h", func: "max" } }) },
        ],
      },
    },
    expect: { series: 2, data: { 0: { minPoints: 700 }, 1: { minPoints: 24, maxPoints: 25 } } },
  },
  {
    name: "defaults apply to all series",
    group: "data",
    config: { defaults: { group: { every: "30m", func: "avg" } }, echarts: { series: [{ data: s("sensor.temp_living") }, { data: s("sensor.humidity") }] } },
    expect: { data: { 0: { minPoints: 48, maxPoints: 49 }, 1: { minPoints: 48, maxPoints: 49 } } },
  },
  {
    name: "missing entity: warning, other series still drawn",
    group: "data",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }, { data: s("sensor.does_not_exist") }] } },
    expect: { warning: "sensor.does_not_exist not found", data: { 0: { minPoints: 300 } } },
  },
  {
    name: "live values: title, mark line, y-axis minimum",
    group: "data",
    config: {
      echarts: {
        title: { text: s("sensor.temp_living") },
        yAxis: { min: s("input_number.setpoint", { transform: "EVAL:(x) => x - 5" }) },
        series: [{ data: s("sensor.temp_living"), markLine: { symbol: "none", data: [{ yAxis: s("input_number.setpoint"), label: { formatter: "Setpoint" } }] } }],
      },
    },
    expect: { text: ["Setpoint", "°C"] },
  },
  {
    name: "user formatter wins",
    group: "data",
    config: { echarts: { yAxis: { axisLabel: { formatter: "EVAL:(v) => 'Y' + Math.round(v)" } }, series: [{ data: s("sensor.temp_living") }] } },
    expect: { text: ["Y20"] },
  },

  {
    name: "two grids over time",
    group: "type",
    config: {
      echarts: {
        grid: [{ bottom: 70 }, { height: 30, bottom: 8 }],
        xAxis: [{ gridIndex: 0 }, { gridIndex: 1 }],
        yAxis: [{ gridIndex: 0 }, { gridIndex: 1 }],
        series: [{ data: s("sensor.temp_living") }, { type: "line", step: "end", xAxisIndex: 1, yAxisIndex: 1, data: s("binary_sensor.window") }],
      },
    },
    expect: { series: 2, axes: { x: 2, y: 2 }, drawn: { 0: 250, 1: 4 }, text: ["°C"] },
  },
  // ── Layouts ─────────────────────────────────────────────────────────────────
  {
    name: "masonry default height",
    group: "layout",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }] } },
    mount: { layout: "masonry" },
    expect: { height: 280 },
  },
  {
    name: "sections 3 rows",
    group: "layout",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }] } },
    mount: { layout: "sections", rows: 3 },
    expect: { height: 3 * 56 + 2 * 8 - 2 - 8 },
  },
  {
    name: "sections 6 rows, half width",
    group: "layout",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }] } },
    mount: { layout: "sections", rows: 6, columns: 6 },
    expect: { height: 6 * 56 + 5 * 8 - 2 - 8 },
  },
  {
    name: "user height wins in sections",
    group: "layout",
    config: { height: 150, echarts: { series: [{ data: s("sensor.temp_living") }] } },
    mount: { layout: "sections", rows: 4 },
    expect: { height: 150 },
  },
  {
    name: "panel",
    group: "layout",
    config: { echarts: { series: [{ data: s("sensor.temp_living") }] } },
    mount: { layout: "panel" },
    expect: { height: 400 - 2 - 8 },
  },
  {
    name: "narrow column",
    group: "layout",
    config: { echarts: { series: [{ data: s("sensor.power") }] } },
    mount: { width: 260 },
    expect: { data: { 0: { maxPoints: 600 } } },
  },

  // ── Configuration errors (HA shows an error card) ───────────────────────────
  {
    name: "ECharts option at top level",
    group: "error",
    config: { xAxis: { type: "time" }, echarts: {} },
    expect: { configError: 'belong under "echarts:"' },
  },
  {
    name: "unknown data reference key",
    group: "error",
    config: { echarts: { series: [{ data: s("sensor.temp_living", { sourc: "history" }) }] } },
    expect: { configError: "echarts.series[0].data.sourc" },
  },
  {
    name: "candlestick without an ohlc group",
    group: "error",
    config: { echarts: { series: [{ type: "candlestick", data: s("sensor.temp_living") }] } },
    expect: { configError: "candlestick" },
  },
  {
    name: "heatmap without pivot",
    group: "error",
    config: { echarts: { series: [{ type: "heatmap", data: s("sensor.temp_living", { group: { every: "1h", func: "avg" } }) }] } },
    expect: { configError: "heatmaps need pivot" },
  },
  {
    name: "range shape on a line",
    group: "error",
    config: { echarts: { series: [{ data: s("sensor.temp_living", { group: { every: "1h", func: "range" } }) }] } },
    expect: { configError: "range needs series type custom" },
  },
  {
    name: "time series on a pie",
    group: "error",
    config: { echarts: { series: [{ type: "pie", data: s("sensor.temp_living") }] } },
    expect: { configError: "put a reference per item" },
  },
  {
    name: "EVAL syntax error",
    group: "error",
    config: { echarts: { xAxis: { axisLabel: { formatter: "EVAL:(v => " } }, series: [{ data: s("sensor.temp_living") }] } },
    expect: { configError: "echarts.xAxis.axisLabel.formatter" },
  },
];
