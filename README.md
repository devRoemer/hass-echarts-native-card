<p align="center">
  <img src="custom_components/hass_echarts_native_card/brand/icon@2x.png" width="96" alt="">
</p>

<h1 align="center">ECharts Native Card</h1>

<p align="center">
  <a href="https://hacs.xyz/"><img alt="HACS custom" src="https://img.shields.io/badge/HACS-custom-41BDF5"></a>
  <img alt="Home Assistant 2026.5+" src="https://img.shields.io/badge/Home%20Assistant-2026.5%2B-18BCF2?logo=homeassistant&logoColor=white">
  <a href="LICENSE"><img alt="License MIT" src="https://img.shields.io/github/license/devRoemer/hass-echarts-native-card"></a>
</p>

<p align="center">
  <b>The whole of <a href="https://echarts.apache.org/">Apache ECharts</a> on your Home Assistant dashboard.</b><br>
  You write the chart in ECharts' own option format, exactly as in their docs and examples,<br>
  and point its data at your entities. Every chart type and option works, with nothing in between.
</p>

<p align="center">
  <a href="https://devroemer.github.io/hass-echarts-native-card/"><b>Live demo</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="examples/README.md">Examples</a> ·
  <a href="#reference">Reference</a> ·
  <a href="https://github.com/devRoemer/hass-echarts-native-card/discussions/13">Migrating from apexcharts-card</a>
</p>

## Quick start

1. Add this repository to Home Assistant:

   [![Open this repository in your Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=devRoemer&repository=hass-echarts-native-card&category=integration)

   or add `https://github.com/devRoemer/hass-echarts-native-card` as type *Integration* in the Home Assistant
   marketplace (or HACS). Download **ECharts Native Card** and restart Home Assistant.
2. **Settings → Devices & services → Add integration → ECharts Native Card.** It downloads ECharts and serves it locally.
3. Reload the browser, add *ECharts Native Card* to a dashboard, switch to the code editor and paste:

```yaml
type: custom:hass-echarts-native-card
span: 24h
echarts:
  title:
    text: Living room
  series:
    - type: line
      areaStyle: {}
      data:
        ha_entity: sensor.living_room_temperature
```

Everything under `echarts:` is a normal ECharts option object; `ha_entity` is where the card puts the sensor's
history. Name, unit, number format, time axis and theme colors come from Home Assistant. To try it without
installing anything, open the [live demo](https://devroemer.github.io/hass-echarts-native-card/): a dashboard with
simulated sensors where you can edit every chart with the card's editor or in YAML.

## Why this card?

Home Assistant's own charts use ECharts, but they only show what the history and statistics cards offer. This card
gives you the whole library: you write ECharts options exactly as in the ECharts docs and only mark where your Home
Assistant data goes (`ha_entity`).

- **Every ECharts feature works on day one.** Chart types and options need no card update, because the card does not
  translate them: lines, bars, areas, pies, gauges, radar, heatmaps, candlesticks, box plots, treemaps, sankeys, …
- **ECharts is updated on its own.** The integration downloads it, and new releases show up under *Settings → Updates*.
- **Apache 2.0.** ECharts is free for every use, private or commercial.
- **Less code in your config.** Statistics, service data (forecasts), grouping and combining entities are card options,
  so most charts need no JavaScript.

Everything about the look of a chart comes from the ECharts docs. From this card you only learn three things:

1. **`ha_entity`**: where your data goes
2. a handful of **card options** like `span` (how much time the chart shows)
3. **`EVAL:`** for the places where the ECharts docs use JavaScript functions

**Contents:** [Installation](#installation) · [Step by step](#step-by-step-your-first-chart) ·
[Using the ECharts docs](#using-the-echarts-docs) · [Recipes](#recipes) · [Choosing the data](#choosing-the-data) ·
[Reference](#reference) · [Security](#security) · [Troubleshooting](#troubleshooting)

## Installation

1. **Add the repository** `https://github.com/devRoemer/hass-echarts-native-card` as type *Integration* in the
   Home Assistant marketplace (or HACS), download **ECharts Native Card** and restart Home Assistant.
2. **Settings → Devices & services → Add integration → ECharts Native Card.** Pick the ECharts version (latest is preselected). Home Assistant downloads it from the npm registry and serves it locally.
3. Add the card to a dashboard (*ECharts Native Card* in the card picker) and reload the browser once.

New ECharts releases show up under **Settings → Updates**, 5 days after they are published. To switch to an older version, open the integration's options.
The card needs ECharts 6 or newer, so older versions are not offered. After a switch, the file of the previous version
stays until Home Assistant restarts, so dashboards that are already open keep working until they are reloaded.

ECharts is licensed under [Apache 2.0](https://github.com/apache/echarts/blob/master/LICENSE).

<details>
<summary>Without the integration</summary>

Put an ECharts browser build (`dist/echarts.min.js` of the npm package) somewhere Home Assistant serves (e.g. `/config/www/echarts.min.js`), copy `custom_components/hass_echarts_native_card/frontend/hass-echarts-native-card.js` to `/config/www/`, add it as a dashboard resource (JavaScript module) and set `echarts_url` on the card:

```yaml
echarts_url: /local/echarts.min.js
```

There is one ECharts version per browser page. The first one loaded wins.

</details>

## Step by step: your first chart

The card editor has fields for what every chart has: the title and the span, with the other card options (refresh,
time zone, height, tap and hold actions) under **More card options**. Each series is a panel that shows its name,
entities and how it is drawn; opened, it has the entity picker, name, how to draw it and color (a pie, gauge or funnel
lists its items instead), and its [data reference](#reference): for time series the source (history or statistics
with period and statistic) and grouping, how several entities are combined, and under **More** the attribute, a shift
in time and unavailable values. Everything else, such as a donut's `radius`, a heatmap's `pivot`
or `EVAL:` code, goes into the YAML field for the rest of the chart. The editor, the card's warnings and the
chart toolbox speak English and German. Switch to the code editor to paste the examples below; replace the entity IDs
with your own.

**1. One sensor.** This is a complete card: the last 24 hours, live.

<!-- shot: step-1 -->
```yaml
type: custom:hass-echarts-native-card
echarts:
  series:
    - type: line
      data:
        ha_entity: sensor.living_room_temperature
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/step-1-dark.png"><img alt="Line chart of one temperature over 24 hours" src="docs/images/readme/step-1-light.png" width="480"></picture>

Everything under `echarts:` is an [ECharts option object](https://echarts.apache.org/en/option.html) (new to ECharts?
its [getting started guide](https://echarts.apache.org/handbook/en/get-started/) explains the basics). A chart has a list
of `series` (lines, bars, …); each series has a `type` and `data`. Where the ECharts docs put a list of values into
`data`, you write `ha_entity:` and the card puts the sensor's history there. Name, unit, number format, time axis and
theme colors come from Home Assistant.

**2. A second sensor, with your own name and color.** `name` and `itemStyle.color` are ECharts
[series options](https://echarts.apache.org/en/option.html#series-line).

<!-- shot: step-2 -->
```yaml
type: custom:hass-echarts-native-card
echarts:
  series:
    - type: line
      name: Living room
      data:
        ha_entity: sensor.living_room_temperature
    - type: line
      name: Outdoor
      itemStyle:
        color: "#29b6f6"
      data:
        ha_entity: sensor.outdoor_temperature
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/step-2-dark.png"><img alt="Two temperature lines with a legend" src="docs/images/readme/step-2-light.png" width="480"></picture>

**3. A week instead of a day.** `span` is a card option, so it stays outside `echarts:`. Home Assistant keeps detailed
history for 10 days by default; for longer spans the card fills in the older part from the hourly
[long-term statistics](#history-or-statistics).

<!-- shot: step-3 -->
```yaml
type: custom:hass-echarts-native-card
span: 7d
echarts:
  series:
    - type: line
      name: Living room
      data:
        ha_entity: sensor.living_room_temperature
    - type: line
      name: Outdoor
      itemStyle:
        color: "#29b6f6"
      data:
        ha_entity: sensor.outdoor_temperature
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/step-3-dark.png"><img alt="Two temperature lines over seven days" src="docs/images/readme/step-3-light.png" width="480"></picture>

**4. Change the look with ECharts options.** A title ([`title`](https://echarts.apache.org/en/option.html#title)),
smooth and thinner lines ([`smooth`, `lineStyle`](https://echarts.apache.org/en/option.html#series-line.smooth)) and
the legend on top ([`legend`](https://echarts.apache.org/en/option.html#legend)). None of this is specific to this
card; it is all in the ECharts docs.

<!-- shot: step-4 -->
```yaml
type: custom:hass-echarts-native-card
span: 7d
echarts:
  title:
    text: Temperatures
  legend:
    top: 0
    right: 0
  series:
    - type: line
      name: Living room
      smooth: true
      lineStyle:
        width: 1.5
      data:
        ha_entity: sensor.living_room_temperature
    - type: line
      name: Outdoor
      smooth: true
      lineStyle:
        width: 1.5
      itemStyle:
        color: "#29b6f6"
      data:
        ha_entity: sensor.outdoor_temperature
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/step-4-dark.png"><img alt="Two smooth thin lines with a title and the legend on top" src="docs/images/readme/step-4-light.png" width="480"></picture>

**5. Bars per hour.** For an energy meter you usually want *how much per hour*, not the meter reading. The
statistics have exactly that (`stat: change`); `span: {start: day}` shows today from midnight.

<!-- shot: step-5 -->
```yaml
type: custom:hass-echarts-native-card
span:
  start: day
echarts:
  series:
    - type: bar
      name: Grid energy
      data:
        ha_entity: sensor.grid_energy
        source: statistics
        stat: change
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/step-5-dark.png"><img alt="Bars with the energy of each hour of today" src="docs/images/readme/step-5-light.png" width="480"></picture>

## Using the ECharts docs

The ECharts docs and examples show JavaScript. In YAML it looks like this:

<table>
<tr><th>ECharts docs (JS)</th><th>This card (YAML)</th></tr>
<tr><td>

```js
{
  color: ['#5470c6', '#91cc75'],
  yAxis: {
    axisLabel: {
      formatter: function (v) { return v + ' W' }
    }
  },
  series: [{ type: 'bar', stack: 'total' }]
}
```

</td><td>

```yaml
echarts:
  color:
    - "#5470c6"
    - "#91cc75"
  yAxis:
    axisLabel:
      formatter: "EVAL:(v) => v + ' W'"
  series:
    - type: bar
      stack: total
```

</td></tr>
</table>

Objects become indented keys, arrays become `-` lists, functions become `EVAL:` strings. Put colors starting with `#`
in quotes, otherwise YAML reads them as a comment.

Where to look for common wishes:

| I want … | ECharts option |
|---|---|
| bars, an area, points, a pie, … | [`series[].type`](https://echarts.apache.org/en/option.html#series) (`line`, `bar`, `scatter`, `pie`, …); an area is a line with [`areaStyle`](https://echarts.apache.org/en/option.html#series-line.areaStyle) |
| thicker, thinner, smooth or stepped lines | [`lineStyle.width`](https://echarts.apache.org/en/option.html#series-line.lineStyle), [`smooth`](https://echarts.apache.org/en/option.html#series-line.smooth), [`step`](https://echarts.apache.org/en/option.html#series-line.step) (`start`, `middle`, `end`) |
| other colors | [`color`](https://echarts.apache.org/en/option.html#color) for all series, `itemStyle.color` per series |
| a title | [`title.text`](https://echarts.apache.org/en/option.html#title.text) |
| a fixed y range or no y-axis | [`yAxis.min`, `yAxis.max`, `yAxis.show`](https://echarts.apache.org/en/option.html#yAxis) |
| a second y-axis | `yAxis` as a list, and `yAxisIndex: 1` on the series that use the second one |
| no legend, or the legend somewhere else | [`legend.show`, `legend.top`, `legend.left`](https://echarts.apache.org/en/option.html#legend) |
| the values written on the chart | [`label.show`](https://echarts.apache.org/en/option.html#series-bar.label) on the series |
| narrower bars, rounded corners | [`barWidth`](https://echarts.apache.org/en/option.html#series-bar.barWidth), [`itemStyle.borderRadius`](https://echarts.apache.org/en/option.html#series-bar.itemStyle.borderRadius) |
| bars on top of each other | the same [`stack`](https://echarts.apache.org/en/option.html#series-bar.stack) name on each series |
| a horizontal line (setpoint, limit) | [`markLine`](https://echarts.apache.org/en/option.html#series-line.markLine) on a series |
| a gradient or transparent fill | [`areaStyle`](https://echarts.apache.org/en/option.html#series-line.areaStyle) with `opacity` or a gradient `color` |
| no grid lines | [`splitLine.show`](https://echarts.apache.org/en/option.html#yAxis.splitLine) on the axis |
| zoom and pan | [`dataZoom`](https://echarts.apache.org/en/option.html#dataZoom) (the card has none by default; see [Zoom](#zoom)) |
| a fixed chart height | the card option `height` |

The [ECharts examples](https://echarts.apache.org/examples/en/index.html) are a good place to find a chart you like:
open one, look at its options and translate them to YAML as shown above.

## Recipes

Energy per hour today, compared with yesterday (`offset` shifts a series in time):

<!-- shot: energy-today-yesterday -->
```yaml
type: custom:hass-echarts-native-card
span:
  start: day
echarts:
  series:
    - type: bar
      name: Today
      data:
        ha_entity: sensor.grid_energy
        source: statistics
        stat: change
    - type: bar
      name: Yesterday
      data:
        ha_entity: sensor.grid_energy
        source: statistics
        stat: change
        offset: -1d
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/energy-today-yesterday-dark.png"><img alt="Hourly energy bars for today and yesterday" src="docs/images/readme/energy-today-yesterday-light.png" width="480"></picture>

On/off states as bars. Charts draw numbers, so `transform` turns the state into 1 or 0; `max` makes every 15 minutes
in which the window was open at all show up:

<!-- shot: on-off -->
```yaml
type: custom:hass-echarts-native-card
echarts:
  series:
    - type: bar
      name: Window open
      barWidth: 100%
      data:
        ha_entity: binary_sensor.window
        transform: "EVAL:(x) => x === 'on' ? 1 : 0"
        group:
          every: 15m
          func: max
  yAxis:
    show: false
    max: 1
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/on-off-dark.png"><img alt="Bars where the window was open" src="docs/images/readme/on-off-light.png" width="480"></picture>

The same works for any text state, e.g. `x === 'defrost' ? 1 : 0`. The state names are the ones in
*Developer tools → States*, not the translated ones.

Temperature with a setpoint line and the current value as the title (an `ha_entity` under a `text` key becomes the
formatted state):

<!-- shot: setpoint -->
```yaml
type: custom:hass-echarts-native-card
echarts:
  title:
    text:
      ha_entity: sensor.living_room_temperature
  series:
    - type: line
      data:
        ha_entity: sensor.living_room_temperature
      markLine:
        symbol: none
        label:
          formatter: Setpoint
        data:
          - yAxis:
              ha_entity: input_number.setpoint
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/setpoint-dark.png"><img alt="Temperature line with a setpoint line and the current temperature as title" src="docs/images/readme/setpoint-light.png" width="480"></picture>

One bar per calendar month over the last 13 months, from the last value of each month:

<!-- shot: monthly -->
```yaml
type: custom:hass-echarts-native-card
span:
  start: month
  offset: -12mo
  duration: 13mo
echarts:
  series:
    - type: bar
      name: Monthly COP
      data:
        ha_entity: sensor.cop_this_month
        source: statistics
        stat: mean
        group:
          every: 1mo
          func: last
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/monthly-dark.png"><img alt="Thirteen monthly bars" src="docs/images/readme/monthly-light.png" width="480"></picture>

Current values as a donut. An item of `data` that is a single `ha_entity` is the current value, named after the
entity:

<!-- shot: donut -->
```yaml
type: custom:hass-echarts-native-card
echarts:
  series:
    - type: pie
      radius:
        - 40%
        - 65%
      data:
        - name: Solar
          value:
            ha_entity: sensor.pv_energy_today
        - name: Grid
          value:
            ha_entity: sensor.grid_energy_today
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/donut-dark.png"><img alt="Donut of solar and grid energy today" src="docs/images/readme/donut-light.png" width="480"></picture>

More in the [example gallery](examples/README.md): a min/max band, a box plot per day, a heatmap per hour and day,
two PV strings added up, electricity prices from an attribute and a weather forecast.

## Choosing the data

### History or statistics

Home Assistant stores your data twice:

- **History**: every state change, kept for 10 days by default (the recorder's `purge_keep_days`).
- **Long-term statistics**: one value per hour (mean, min and max, or for meters the reading and its change), kept
  forever. Only sensors with a `state_class` have them; you can check under *Developer tools → Statistics*.
  `period: day`, `week` and `month` are calculated from the hours; `5minute` is only kept as long as the history.

| You want … | Use |
|---|---|
| a sensor over hours or days | nothing; the default `source: auto` takes history and fills older times from statistics |
| energy, water or gas per hour, day, month | `source: statistics`, `stat: change`, and `period: hour`, `day`, `week` or `month` |
| hourly or daily averages, minimums, maximums | `source: statistics`, `stat: mean` / `min` / `max`, `period: …` |
| every single state change, also of old data | `source: history` (only as far back as the recorder keeps it) |

### Grouping

Without `group`, the card draws every value (long series are thinned out to about two points per pixel, keeping the
peaks). `group` combines the values into intervals, e.g. one value per 15 minutes or per day. Which `func` fits?

| Data | `func` | Why |
|---|---|---|
| temperature, power, humidity | `avg` | the typical value of the interval |
| peak power, highest temperature | `max` / `min` | the extreme of the interval |
| on/off and other states turned into numbers | `max` (or `min` for negative markers) | anything that happened in the interval shows up |
| a value that counts up during the day/month and then resets | `last` | the value at the end of the interval |
| a meter reading | `delta` | how much it rose; for energy, statistics with `stat: change` are easier |
| a meter that resets (daily counter, meter after a power loss) | `increase` | adds up the rises and counts a drop as a reset to zero, where `delta` would go negative |
| noisy sensors | `median` | ignores short spikes, so it also hides short events |

State history is weighted by time: a value that held for 4 of 5 minutes counts four times as much as one that held for
1 minute. Each value sits in the middle of its interval, so bars cover the time they stand for. When all series are
grouped into days, weeks or months, each label stands under its own bar.

### Durations

`span`, `offset`, `refresh` and `group.every` take durations: a number with a unit, e.g. `30s`, `10m`, `24h`, `7d`,
`2w`, or combined like `1h30m`. A leading `-` goes back in time (`offset: -1d`). A plain number is milliseconds.

`mo` (month) and `y` (year) are calendar units, so a month bar covers its real length. They work in `span` and
`group.every` only, as whole numbers (`1mo`, `3mo`, `13mo`, `1y`).

### Zoom

Zoom is off by default, so dashboards stay calm and scrolling on a phone does not zoom by accident. Turn it on with
an ECharts [`dataZoom`](https://echarts.apache.org/en/option.html#dataZoom):

```yaml
echarts:
  dataZoom:
    - type: inside   # mouse wheel, drag and pinch on the chart
    - type: slider   # a slider below the chart, if you like
```

A toolbox appears in the top right: zoom into a selection, undo, zoom in, zoom out, reset, and download. Zoom in and
out keep the middle of the window; zooming out stops at the end of the span and grows into the past.

- **Zooming in** shows more detail: the card thins out the data for the visible window, not the whole span.
- **Panning** (drag the chart or the slider) moves the window through time, also into the time before the span.
- **Zooming out or panning before the span** loads the older data. `source: auto` uses history for windows up to
  7 days and hourly statistics for longer ones (daily beyond 120 days); `history` and `statistics` stay what they are.
- The chart never reaches past the end of the span, so zooming out grows into the past, not into the future.
- Live data keeps coming while zoomed. **Reset** goes back to the span, which rolls on again.
- `group` stays as configured; bars of one hour stay one hour wide at every zoom level.

### Shapes and heatmaps

Some series types need more than one value per point. The `group` func makes them, one per bucket:

| Series type | `group.func` | Each point |
|---|---|---|
| `custom` (the card draws a band) | `range` | minimum and maximum |
| `candlestick` | `ohlc` | first, highest, lowest, last |
| `boxplot` | `box` | minimum, quartiles, median, maximum |
| `heatmap` | any value func plus `pivot: day` or `week` | one cell per bucket, a row per day or week |

```yaml
echarts:
  series:
    - type: heatmap
      data:
        ha_entity: sensor.house_power
        group:
          every: 1h
          func: avg
        pivot: day
```

A heatmap is a chart of its own: its rows and columns replace the time axis, so it can't share the chart with other
time series or a second heatmap (the card shows an error). Put it in a card of its own.

Combine a band with a line by putting both series in the chart, e.g. `type: custom` with `func: range` and
`type: line` with `func: avg` (see the [min/max band example](examples/min-max-band.yaml)). A `custom` series with its
own `renderItem` is drawn by your function instead.

### One sensor against another

`x` gives a series x values of its own: instead of a line over time, each value becomes a point over another sensor,
e.g. the daily efficiency of a heat pump over the daily outdoor temperature. Each value is paired with the x value at
its time, so group both the same way (`group.every`). `x` is a data reference with the same options.

```yaml
span:
  start: day
  offset: -59d
  duration: 60d
echarts:
  series:
    - type: scatter
      data:
        ha_entity: sensor.heat_pump_cop
        group:
          every: 1d
          func: avg
        x:
          ha_entity: sensor.outdoor_temperature
          group:
            every: 1d
            func: avg
```

The x-axis becomes a value axis with the unit of the x sensor, and the tooltip shows both values and the day. Series
types `scatter`, `effectScatter` and `line` take x values; a chart with x values cannot also show time series.

### Forecasts and other sources

Data that is not in the history, like a forecast, comes from the entity's current state (`source: state`) or from
a service response (`source: service`). `map` turns it into `[time, value]` pairs; times can be ISO strings.

```yaml
span:
  start: hour
  duration: 48h
echarts:
  series:
    - type: line
      name: Forecast
      data:
        ha_entity: weather.home
        source: service
        service: weather.get_forecasts
        service_data:
          type: hourly
        map: "EVAL:(response) => response['weather.home'].forecast.map((f) => [f.datetime, f.temperature])"
```

Forecasts lie in the future, so the span has to reach there: `{start: hour, duration: 48h}` starts at the current
hour. A state source updates with the entity; a service is called every 15 minutes (`refresh` changes that).

## Reference

### Data reference

Wherever ECharts expects data or a value, write an object with `ha_entity`. What it becomes depends on where it is:

| Where | Becomes | Example |
|---|---|---|
| `echarts.series[].data` | the history as a time series, updated live | `data: {ha_entity: sensor.power}` |
| an item of `echarts.series[].data`, or its `value` | the current value, or with `reduce` one value from the span, named after the entity (pie slices, gauges, bars of a category axis) | `data: [{ha_entity: sensor.pv_today}]` |
| anywhere else under a `text` or `subtext` key | the current state formatted like Home Assistant shows it | `title: {text: {ha_entity: sensor.power}}` → "1,250 W" |
| anywhere else | the current state as a number | `markLine.data[].yAxis`, `yAxis.max`, radar values |

Options of a data reference:

| Key | Values | Default |
|---|---|---|
| `ha_entity` | entity ID, or a list of them to combine | required |
| `combine` | for a list: `sum` `avg` `min` `max`, or `diff` (first minus second) | `sum` |
| `attribute` | use this attribute instead of the state | – |
| `source` | `auto` (history, older part from statistics), `history`, `statistics`, `state` or `service` (with `map`, see [other sources](#forecasts-and-other-sources)) | `auto` |
| `period` | statistics period: `5minute` `hour` `day` `week` `month` | `hour` |
| `stat` | statistics type: `mean` `min` `max` `sum` `state` `change` | `mean` for measurements, `state` for meters |
| `group` | `{every: 15m, func: avg}`; `func`: `raw` `avg` `min` `max` `first` `last` `sum` `median` `delta` `increase` `diff` ([which one?](#grouping)), or the shapes `range` `ohlc` `box` ([shapes](#shapes-and-heatmaps)) | thinned out to the chart width |
| `pivot` | `day` or `week`: a heatmap with a row per day/week, the `group` buckets as columns | – |
| `reduce` | items (pie slices, gauges): `last` (current state), or `sum` `avg` `min` `max` over the span | `last` |
| `x` | a data reference for the x values: the series becomes points of x and y (scatter), each value paired with the x value at its time ([one sensor against another](#one-sensor-against-another)) | – |
| `service`, `service_data` | for `source: service`, e.g. `weather.get_forecasts` with `{type: hourly}`; a value can be `"EVAL:(hass) => …"`, computed on every call | – |
| `map` | for `source: state` / `service`: `"EVAL:(x) => [[time, value], …]"`, gets the state object or the service response | – |
| `refresh` | only for `source: service`: how often to call it, e.g. `1h`; `manual` calls it once | `15m` |
| `transform` | `"EVAL:(x) => x / 1000"`, gets the value (number or text) and the time it is shown at (after `offset`) | – |
| `offset` | shift in time, e.g. `-1d` to compare with yesterday | – |
| `fill` | for unavailable/unknown: `null` (gap), `last` (keep the last value), `zero` | `null` |

`group: {func: raw}` draws every value without thinning out.

### Card options

| Key | Values | Default |
|---|---|---|
| `span` | a duration (`24h`, `7d`, `13mo`) or aligned: `{start: day}` (today), `{start: day, offset: -1d, duration: 2d}` (yesterday and today); `start`: `minute` `hour` `day` `week` `month` `year` | `24h` |
| `refresh` | `live` (with every new value), `manual` (once, when the dashboard opens) or a duration of at least `1m`, like `5m` | `live` |
| `time_zone` | `auto` (your HA profile), `local` (the browser), `server` or a zone like `Europe/Berlin` | `auto` |
| `height` | chart height in pixels; without it the card fills its rows in the sections view, or is 280 px high elsewhere | – |
| `defaults` | data reference options for every `ha_entity` of the card, e.g. `{group: {every: 10m, func: avg}}` | – |
| `tap_action`, `hold_action` | Home Assistant [actions](https://www.home-assistant.io/dashboards/actions/) | more-info of the clicked series |
| `echarts_url` | where to load ECharts from, only without the integration | – |
| `echarts` | ECharts options | required |

### `EVAL:`

Where the ECharts docs use a JavaScript function, write it as a string starting with `EVAL:`:

```yaml
echarts:
  yAxis:
    axisLabel:
      formatter: "EVAL:(value) => value.toFixed(0) + ' W'"
```

Use double quotes around the whole string and single quotes inside it. Inside, you can use:

- `hass`: the Home Assistant object, e.g. `hass.states['sensor.power'].state` or `hass.formatEntityState(...)`
- `entities`: the current states of all entities the card uses, by entity ID
- `chart`: the ECharts instance

`EVAL:` code runs in the browser of everyone who opens the dashboard; see [Security](#security).

### Security

- **`EVAL:` is JavaScript.** `EVAL:` strings (also in `map`, `transform` and `service_data`) run in the browser of
  everyone who opens the dashboard, logged in as that person. Through `hass` the code can do whatever that person may
  do in Home Assistant, such as calling services. Home Assistant lets only administrators edit dashboards, so only
  they can add such code. Don't paste `EVAL:` code you don't understand from untrusted sources.
- **`echarts_url` loads a script.** Only point it at a file on your own Home Assistant (e.g. `/local/…`).
- **`source: service` calls the service as the viewer,** on every refresh (at least 1 minute apart) and in every
  open dashboard. Home Assistant only allows services that return a response here, such as `weather.get_forecasts`;
  a script that returns a response also runs its actions on every call, so use read-only services.
- **Entity names, units and text states are shown as text** in tooltips and legends, even if they contain HTML:
  the card's tooltip and ECharts escape them. Your own tooltip `formatter` is different: ECharts writes what it returns as HTML, so escape
  entity text you put into it.
- **The integration downloads ECharts only from the npm registry,** checks it against the registry's SHA-512
  checksum and serves it from Home Assistant. Browsers never load code from the internet for this card. The checksum
  comes from the registry too, so it guards against a broken download, not against a bad release: a release is
  offered only 5 days after it was published, so a broken or compromised one is usually withdrawn before you see it.

### What the card fills in

The card sets a few options so that charts look like Home Assistant out of the box. Anything you set yourself wins.

<details>
<summary>All filled-in options</summary>

| Option | Filled with |
|---|---|
| `series[].type` | `line` |
| `series[].showSymbol` | `false` for lines: no marker on every point |
| `animation` | `false`: values appear directly, without animation |
| `tooltip.trigger` | `axis` for time series, `item` otherwise |
| `xAxis`, `yAxis` | added when a series needs axes |
| `xAxis.type` | `time` when a time series is present |
| `xAxis.min`, `xAxis.max` | the span, so the axis shows exactly that range (with `dataZoom`: half a window more before it) |
| `xAxis.axisLabel.formatter`, `xAxis.axisPointer.label.formatter` (the tooltip's time) | like HA: times on spans up to two days (12/24 h per your HA profile), the date at midnight and on longer spans; in your time zone and language |
| `xAxis.axisLabel.customValues`, `xAxis.axisTick.customValues` | all series grouped into the same days, weeks or months: a date under the middle of each bar, ticks on the borders |
| `yAxis[].axisLabel.formatter`, `series[].tooltip.valueFormatter` | Home Assistant number format with the entity's precision and unit (per `yAxisIndex`) |
| `yAxis[].scale` | `true` (the axis fits the data), except under bars |
| `series[].name`, names of items | entity names as HA's own cards show them, device and entity name (with the area in front when two would be the same) |
| `legend` | below the chart, scrollable, when there is more than one series or slice; small round markers (theme) |
| `title[].top`, `title[].left` | `0` and `10`: the title sits at the top left, like Apex |
| `tooltip.formatter`, `tooltip.padding` | time series: the time in a header strip, a row per series with the value in bold, like Apex (names and values escaped) |
| `grid` | small margins, room for a title, the legend and the toolbox; labels inside the card |
| `series[].center`, `series[].radius` | pies with a legend: room for it below |
| heatmaps (`pivot`) | the rows and columns as category axes, `visualMap` from the card background to the series color, numbers in the cells up to 12 columns, gaps in the card color |
| `series[].renderItem`, `series[].encode` | a `custom` series with `func: range`: a band from minimum to maximum |
| `dataZoom[].startValue`, `endValue`, `filterMode` and `toolbox` | with a `dataZoom` on the time axis: the window the card keeps, lines drawn through to the window edges (`none`), and zoom, zoom in, zoom out, reset and download buttons |
| theme | text, axes, legend, tooltip and toolbox in the colors and font of your Home Assistant theme, also in dark mode; titles like HA's card headers (16 px, regular, secondary text color) |
| locale | month and day names and the toolbox texts in your HA language |

`var(--some-color)` works in colors and is resolved to the theme value, e.g. `color: var(--primary-color)`.

</details>

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| *Custom element doesn't exist: hass-echarts-native-card* | The browser still has the old page. Reload it (on the phone: close and reopen the app). Without the integration: check the dashboard resource. |
| *ECharts is not installed* | Add the integration (*Settings → Devices & services*) or set `echarts_url`. |
| *entity … not found* | A typo in `ha_entity`, or the entity does not exist (anymore). |
| A red error with a path like `echarts.series[0].data.group` | The card option at that path is wrong; the message says what is allowed. |
| The chart is empty with `source: statistics` | The sensor has no `state_class`, so there are no statistics. Check *Developer tools → Statistics* or use `source: history`. |
| Nothing older than about 10 days | The sensor has no statistics, and history is only kept for 10 days. |
| A text sensor (`on`/`off`, modes) draws nothing | Charts need numbers: [turn the state into a number](#recipes) with `transform`. |
| Short events (a few minutes) are missing | `group` with `avg` or `median` evens them out; use `max` ([grouping](#grouping)). |
| A formatter or `EVAL:` does nothing | Errors while drawing are logged in the browser console (F12) with the option's path. |
| Colors starting with `#` are ignored | Put them in quotes: `"#29b6f6"`. |
| *echarts_url … ignored* | Another card loaded a different ECharts first; there is one version per page. |

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md): every change comes with tests.

```bash
cd frontend
npm install
npm run dev               # all fixtures with a mock hass on http://localhost:5178
npm run test:all          # unit tests (coverage gate) + render tests in Chromium
npm run build             # writes custom_components/hass_echarts_native_card/frontend/
npm run docs:screenshot   # renders the README pictures from the YAML above
```

```bash
pip install -r requirements_test.txt
pytest
```
