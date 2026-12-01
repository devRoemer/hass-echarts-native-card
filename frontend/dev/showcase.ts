// Cards for the README screenshot (npm run docs:screenshot). Mock data only, so the image is reproducible.

const s = (ha_entity: string, extra: Record<string, unknown> = {}) => ({ ha_entity, ...extra });
const title = (text: string) => ({ text, left: 4, textStyle: { fontSize: 16, fontWeight: 400, color: "var(--secondary-text-color)" } });
const fade = (color: string) => ({
  color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color }, { offset: 1, color: "transparent" }] },
  opacity: 0.45,
});

export interface ShowcaseCard {
  config: Record<string, unknown>;
  /** Grid columns out of 12 in the showcase layout. */
  columns: number;
}

export const SHOWCASE: ShowcaseCard[] = [
  {
    columns: 6,
    config: {
      height: 230,
      echarts: {
        title: title("Temperatures with setpoint"),
        legend: { top: 4, right: 8 },
        grid: { top: 44, left: 8, right: 16, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
        series: [
          {
            name: "Living room",
            type: "line",
            smooth: true,
            areaStyle: fade("#5470c6"),
            data: s("sensor.temp_living"),
            markLine: {
              symbol: "none",
              lineStyle: { color: "var(--warning-color)", type: "dashed" },
              label: { formatter: "Setpoint", position: "insideEndTop", color: "var(--warning-color)" },
              data: [{ yAxis: s("input_number.setpoint") }],
            },
          },
          { name: "Outdoor", type: "line", smooth: true, areaStyle: fade("#91cc75"), data: s("sensor.temp_outdoor", { group: { every: "30m", func: "avg" } }) },
        ],
      },
    },
  },
  {
    columns: 6,
    config: {
      height: 230,
      echarts: {
        title: title("Heat pump flow / return and spread"),
        legend: {
          top: 36,
          formatter:
            "EVAL:(name) => { const id = { Flow: 'sensor.heat_pump_flow_temperature', Return: 'sensor.heat_pump_return_temperature', Spread: 'sensor.heat_pump_spread' }[name]; const st = hass.states[id]; return st ? name + ': ' + hass.formatEntityState(st) : name; }",
        },
        grid: { top: 72, left: 8, right: 16, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
        yAxis: [{ min: 15, max: 60 }, { min: 0, max: 8, show: false }],
        series: [
          { name: "Flow", type: "line", smooth: true, itemStyle: { color: "#ef5350" }, areaStyle: fade("#ef5350"), data: s("sensor.heat_pump_flow_temperature") },
          { name: "Return", type: "line", smooth: true, itemStyle: { color: "#ffa726" }, areaStyle: fade("#ffa726"), data: s("sensor.heat_pump_return_temperature") },
          { name: "Spread", type: "bar", yAxisIndex: 1, barWidth: 18, itemStyle: { color: "#66bb6a", opacity: 0.85 }, data: s("sensor.heat_pump_spread", { group: { every: "2h", func: "median" } }) },
        ],
      },
    },
  },
  {
    columns: 6,
    config: {
      span: { start: "day" },
      height: 230,
      echarts: {
        title: title("Energy per hour: today vs. yesterday"),
        legend: { top: 4, right: 8 },
        grid: { top: 44, left: 8, right: 16, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
        series: [
          { name: "Today", type: "bar", itemStyle: { color: "var(--primary-color)", borderRadius: [2, 2, 0, 0] }, data: s("sensor.energy_grid", { source: "statistics", stat: "change" }) },
          { name: "Yesterday", type: "bar", itemStyle: { color: "#5c6b7a", borderRadius: [2, 2, 0, 0] }, data: s("sensor.energy_grid", { source: "statistics", stat: "change", offset: "-1d" }) },
        ],
      },
    },
  },
  {
    columns: 6,
    config: {
      span: { start: "day", offset: "-10d", duration: "11d" },
      height: 230,
      echarts: {
        title: title("Daily COP, colored by value"),
        tooltip: { show: false },
        legend: { show: false },
        grid: { top: 48, left: 8, right: 8, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
        yAxis: { min: 0, max: 5, show: false },
        series: [
          {
            name: "COP",
            type: "bar",
            stack: "cop",
            barWidth: "55%",
            label: { show: true, position: "top", color: "var(--primary-text-color)", formatter: "EVAL:(p) => p.value[1] == null ? '' : p.value[1].toFixed(1)" },
            itemStyle: {
              borderRadius: [2, 2, 0, 0],
              color: "EVAL:({ value }) => value[1] >= 3.5 ? '#43a047' : value[1] >= 3.0 ? '#9ccc65' : value[1] >= 2.7 ? '#fbc02d' : '#ef6c00'",
            },
            data: s("sensor.cop_yesterday", { source: "statistics", period: "hour", stat: "mean", offset: "+1d", group: { every: "1d", func: "median" } }),
          },
          {
            name: "Today",
            type: "bar",
            stack: "cop",
            itemStyle: { color: "#9e9e9e", borderRadius: [2, 2, 0, 0] },
            data: s("sensor.cop_today", { source: "history", group: { every: "1d", func: "last" }, transform: "EVAL:(x, t) => t >= new Date().setHours(0, 0, 0, 0) ? x : null" }),
          },
        ],
      },
    },
  },
  {
    columns: 4,
    config: {
      height: 230,
      echarts: {
        title: title("Energy today"),
        color: ["#fbc02d", "var(--primary-color)"],
        series: [
          {
            type: "pie",
            radius: ["42%", "62%"],
            center: ["50%", "52%"],
            label: { formatter: "{b}\n{d} %", color: "var(--secondary-text-color)" },
            data: [
              { name: "Solar", value: s("sensor.energy_pv_today") },
              { name: "Grid", value: s("sensor.energy_grid_today") },
            ],
          },
        ],
        legend: { show: false },
      },
    },
  },
  {
    columns: 4,
    config: {
      height: 230,
      echarts: {
        title: title("Humidity"),
        series: [
          {
            type: "gauge",
            center: ["50%", "60%"],
            radius: "85%",
            progress: { show: true, width: 12 },
            axisLine: { lineStyle: { width: 12 } },
            pointer: { show: false },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: { show: false },
            title: { show: false },
            detail: { offsetCenter: [0, 0], fontSize: 26, formatter: "{value} %" },
            data: [s("sensor.humidity")],
          },
        ],
      },
    },
  },
  {
    columns: 4,
    config: {
      height: 230,
      echarts: {
        title: title("Server load"),
        radar: { center: ["50%", "58%"], radius: "65%", indicator: [1, 2, 3, 4, 5].map((n) => ({ name: `Core ${n}`, max: 100 })) },
        series: [{ type: "radar", areaStyle: { opacity: 0.35 }, data: [{ name: "Load", value: [1, 2, 3, 4, 5].map((n) => s(`sensor.cpu_${n}`)) }] }],
      },
    },
  },
  {
    columns: 8,
    config: {
      span: "30d",
      height: 200,
      echarts: {
        title: title("30 days: recent history + long-term statistics"),
        grid: { top: 44, left: 8, right: 16, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
        series: [{ name: "Outdoor", type: "line", lineStyle: { width: 1.5 }, data: s("sensor.temp_outdoor") }],
      },
    },
  },
  {
    columns: 4,
    config: {
      height: 200,
      echarts: {
        title: title("Racks right now"),
        grid: { top: 44, left: 8, right: 8, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
        xAxis: { type: "category", data: ["Rack 1", "Rack 2", "Rack 3"] },
        yAxis: { type: "category", data: ["CPU %", "Humidity"] },
        visualMap: { show: false, min: 0, max: 100, inRange: { color: ["var(--card-background-color)", "#29b6f6"] } },
        series: [
          {
            type: "heatmap",
            label: { show: true, color: "var(--primary-text-color)" },
            itemStyle: { borderColor: "var(--card-background-color)", borderWidth: 2 },
            data: [
              ...[1, 2, 3].map((n) => [n - 1, 0, s(`sensor.cpu_${n}`)]),
              ...[0, 1, 2].map((n) => [n, 1, s("sensor.humidity")]),
            ],
          },
        ],
      },
    },
  },
];
