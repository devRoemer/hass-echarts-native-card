# hass-echarts-native-card – Concept

License: MIT · Element: `custom:hass-echarts-native-card` · ECharts: Apache 2.0

## Core idea

**The card fetches and shapes data. Everything visual is plain ECharts.**
Users read the [ECharts option reference](https://echarts.apache.org/en/option.html) and only need to learn three things from us:

1. the **data reference** `{ha_entity: …}`
2. the **card options** at the top level (`span`, `refresh`, …)
3. **`EVAL:`** for JavaScript functions

## Config layout

```yaml
type: custom:hass-echarts-native-card
span: 24h                 # or {start: day, offset: -1d}; mo/y = calendar months/years, e.g. {start: month, offset: -12mo, duration: 13mo}
refresh: live             # live (default) | <duration> | manual
time_zone: auto           # auto (HA profile) | local | server | <IANA>
height: 280               # only to fix the height; the sections grid sizes the card otherwise
defaults:                 # applied to every data reference
  group: {every: 10m, func: avg}
tap_action: {action: more-info}
echarts_url: /local/echarts.min.js   # only needed without the integration
echarts:                  # 1:1 ECharts option – never validated
  title: {text: {ha_entity: sensor.flow_temperature}}
  series:
    - name: Flow temperature
      type: line
      data: {ha_entity: sensor.flow_temperature}
      markLine: {data: [{yAxis: {ha_entity: input_number.setpoint}}]}
    - name: PV total
      type: bar
      data: {ha_entity: [sensor.pv_east, sensor.pv_west], combine: sum, source: statistics, period: hour, stat: change}
  yAxis:
    axisLabel: {formatter: "EVAL:(v) => v + ' °C'"}
```

Own top-level keys: `span`, `refresh`, `time_zone`, `height`, `defaults`, `tap_action`, `hold_action`, `echarts_url`, `echarts`.
HA keys (`type`, `grid_options`, `visibility`, `view_layout`, `card_mod`) are ignored. Unknown own keys → error with a clear message.

## Data reference

An object with `ha_entity` may appear **anywhere inside `echarts`** where ECharts expects a value or `data`. Its meaning follows from its position:

| Position | Result |
|---|---|
| `series[].data` | time series |
| `series[].data[]`, or `series[].data[].value` | an item: `{name, value}` named after the entity (pie slice, gauge, bar of a category axis); `reduce: last\|sum\|avg\|min\|max`, default `last` |
| anywhere else ECharts expects a number (`markLine…yAxis`, `yAxis.min`, radar values …) | current state as number, live |
| under a `text` or `subtext` key (`title.text` …) | current state formatted like HA does (unit, `display_precision`, translation), live |

| Key | Values | Default |
|---|---|---|
| `ha_entity` | entity ID or list of IDs | – (required) |
| `combine` | `sum avg min max diff` (for lists) | `sum` |
| `attribute` | history of this attribute instead of the state | – |
| `source` | `auto history statistics state service` | `auto` |
| `period`, `stat` | statistics: `5minute hour day week month` / `mean min max sum state change` | `hour` / `mean` for measurements, `state` for meters (`total`, `total_increasing`) |
| `service`, `service_data` | service for `source: service`, e.g. `weather.get_forecasts`; `EVAL:` values in `service_data` are evaluated with `hass` on every call | – |
| `map` | `"EVAL:(x) => [[t, y], …]"`: turns the service response (`service`) or the current state object (`state`, e.g. a forecast array in an attribute) into a time series | – |
| `group` | `{every, func}`; `every` also in calendar months/years (`1mo`, `3mo`, `1y`: real month lengths, start on the 1st at local midnight); `func`: `raw avg min max first last sum median delta increase diff` + shapes `range ohlc box` | auto LTTB |
| `transform` | `"EVAL:(x, t, hass) => …"` | – |
| `offset` | duration, e.g. `-1d` (compare with yesterday) | – |
| `refresh` | only for `source: service`: how often to call it (`manual`: once); elsewhere an error, the card's `refresh` covers the other sources | `15m` |
| `fill` | `null last zero` for unavailable/unknown/gaps | `null` |
| `pivot` | `day week` → heatmap cells, the rows and columns become category axes | – |

Detection: every object with the key `ha_entity` is a data reference. The prefix makes clear the value comes from Home Assistant and avoids collisions with ECharts options. All other keys in the table are only interpreted inside a data reference.

`source: auto` → like the HA history panel: history as far as it exists; the older part of the span is filled with long-term statistics and prepended. Entities without statistics (no `state_class`) only deliver history.
Without `group`: LTTB downsampling to ~2 points per pixel; `group: {func: raw}` disables it.

Grouped points and statistics values sit in the middle of their bucket/period; the running bucket is clamped to now, buckets whose middle lies before the span are dropped.

`combine` with several entities: the series are aligned to a common grid (the `group` buckets if set, otherwise the union of all timestamps holding the last value), then combined.

`defaults` only applies keys that make sense at the given position: e.g. `group` only for time series, not for live values.

### Data shape per series type

| Shape | ECharts types | Produced by |
|---|---|---|
| `[t, y]` | line bar scatter effectScatter | default |
| `[t, low, high]` (the card fills `renderItem`: a band) | custom | `group.func: range` |
| `[t, open, close, low, high]` | candlestick | `group.func: ohlc` |
| `[t, min, q1, median, q3, max]` | boxplot | `group.func: box` |
| `[column, row, value]` + category axes + `visualMap` | heatmap | `pivot` (rows oldest first, so the newest is on top; the running row ends at its last value) |
| `{name, value}` | items of pie, gauge, funnel, category bars | position `series[].data[]` |

## We only fill what is empty

| Option | Filled with |
|---|---|
| `series[].type` | `line` |
| `series[].showSymbol` | `false` for lines |
| `animation` | `false` (values appear directly) |
| `tooltip.trigger` | `axis` for time series, `item` otherwise |
| `xAxis`, `yAxis` | `{}` when a series needs axes |
| `xAxis.type` | `time` as soon as a time series is present |
| `xAxis.min`, `xAxis.max` | the span (with `dataZoom`: the padded extent, see below) |
| `xAxis.axisLabel.formatter`, `xAxis.axisPointer.label.formatter` | Intl with `time_zone`, HA locale and 12/24 h: times up to two days, dates at midnight and beyond |
| `xAxis.axisLabel/axisTick.customValues` | all series grouped into the same days/weeks/months over whole buckets: labels under the bucket middles, ticks on the borders |
| `yAxis[].axisLabel.formatter`, `series[].tooltip.valueFormatter` | HA number format with the entity's `display_precision` + unit (per `yAxisIndex`) |
| `yAxis[].scale` | `true`, except under bars |
| `series[].name`, item names | entity names (`hass.formatEntityName`), with area and device when two would be the same |
| `legend` | bottom, scroll, for more than one series or item; round 10 px markers via the theme |
| `title[].top`, `title[].left` | `0`, `10` (ECharts 6 would put it 15 px down, 5 px from the edge) |
| `tooltip.formatter`, `tooltip.padding` | axis tooltips of time series: header strip with the time, rows with name and bold value (escaped by the card) |
| `grid` | small margins, room for title/legend/toolbox, labels contained |
| theme | from the HA theme via an ECharts theme object (`setTheme` on change); `var(--x)` is resolved to real colors; titles 16 px, regular, secondary text color like HA's card headers |
| locale | month/day names from Intl and the toolbox texts in the HA language (`registerLocale`) |
| `toolbox` | with `dataZoom`: zoom, reset, download |

Whatever the user sets always wins (theme below the option, filled values only where nothing is set).

## EVAL

- A string prefixed with `EVAL:` is compiled to a function **once per config**.
- Available in scope: `hass`, `entities` (the referenced states), `chart` (the ECharts instance).
- Works inside `echarts` and for `transform`, `map` and `service_data`.

## Span & zoom

- `span` sets the initial range.
- Zoom is off by default (calm dashboards, no conflict with scrolling on touch devices). With a `dataZoom` on the x-axis the toolbox appears, and zoom and pan **load data dynamically**: the card listens to `datazoom` and `restore`, sets its window from the axis extent after 250 ms of quiet, then loads and redraws.
- ECharts zooms and pans only within the axis extent. So on charts with `dataZoom` the x-axis (`min`/`max`) and the data reach half a window past the window, but never past the end of the span; the card keeps the window via `dataZoom[].startValue/endValue` and fills `filterMode: none`, so lines of sensors that report rarely run through to the window edges (ECharts' default `filter` cuts them at the first point inside). Each settled zoom or pan pads again, so zooming out grows step by step into the past.
- Zooming in resamples (LTTB) for the window instead of the span. Zooming out or panning before the span loads the missing part once (`PastData`, not live, padded by half a window): `auto` takes history up to a 7-day window (statistics where history is purged) and hourly statistics beyond (daily beyond 120 days); `history` and `statistics` keep their source. An explicit `group` stays unchanged while zooming; only the automatic downsampling adapts.
- Data updates merge only the series data, the x range and the zoom windows (`setOption` in merge mode); option changes replace the option (`notMerge`).

## Runtime & performance

1. One ECharts instance per card (SVG renderer): data updates merge the series data, full option updates only on config or live-value changes; `dispose()` on removal. A language change creates a new chart (the locale is fixed per instance).
2. Renders at most once per second; live data only once the chart can show it: one pixel of the displayed range (a 7-day chart redraws once a minute, the cap). First data, resizes, zoom and statistics draw at once.
3. Live data via the WebSocket subscription `history/stream`; statistics refresh at the pace of the period.
4. Shared in-memory store: same history (entity, range) → one subscription for all cards; same statistics request within a minute → one call; statistics requests for the same range, period and stat made together (a card's series) → one call with all statistic ids.
5. Statistics grouped by whole days or months are requested as `day`/`month` when HA's server-side reduction gives the same values (`avg` of `mean` over one day/month, `min` of `min`, `max` of `max`, `sum` of `change`, `last` of `state`/`sum`; no transform, offset or other time zone): 15 monthly averages are 15 rows instead of ~11,000.
6. IntersectionObserver + `visibilitychange`: hidden cards pause.
7. No persistent cache (IndexedDB) in v1.
8. The editor is a chunk of its own, loaded only when a card is edited; the card's code is a "core" chunk with a hashed name that the entry and the editor share.

## Loading ECharts

ECharts is Apache 2.0, so it could be bundled; it is loaded separately anyway, so its version follows the user's choice and updates without a card release.

- **Integration (recommended)**, one repository of type integration:
  - serves the card as a frontend resource,
  - config flow with ECharts version selection (npm registry), download of `dist/echarts.min.js` to `/config/hass_echarts_native_card/`,
  - `update` entity → new ECharts versions show up under *Settings → Updates*, one-click update, downgrade via options.
- **Without the integration:** `echarts_url` or an already loaded `window.echarts`. If ECharts is missing, the card shows a message with instructions.
- There is exactly one ECharts version per browser page because `window.echarts` is global. The first one loaded wins; if cards name a different `echarts_url`, a warning is shown.

## Interaction

- `tap_action` / `hold_action` like HA cards. Default: more-info of the clicked series or item; a click on an empty part of the chart opens the first one.
- Finer control via EVAL with `chart` (e.g. `chart.on(...)`).

## Editor

- ha-form for the card options, code field for `echarts`, live preview.
- Entity picker per series with name, how to draw it (line, area = line + `areaStyle`, bar, scatter) and color (`itemStyle.color`); for a pie the slices are the rows (a slice with its own color becomes `{value: reference, itemStyle}`). Series without a data reference are edited in YAML.
- No chart type of its own: like ECharts, each series has its type ("Draw as"); a new series is drawn like the others when they are all drawn the same way, else as a line. For a pie, a donut switch sets or removes its `radius`. Switching between time charts and pies stays YAML.
- Title (`echarts.title.text`, only when it is plain text; a live title stays YAML).
- Texts in the HA language (`src/localize.ts`, English and German; other languages fall back to English): editor, the card's own warnings and ECharts' toolbox texts via the locale.

## Compatibility

HA versions of the last 6 months. New HA APIs may be used without fallback. ECharts 6 (`axisLabel.customValues`, `grid.outerBoundsMode`, `setTheme`).

## Repository layout

```
custom_components/hass_echarts_native_card/
  __init__.py        serves the card + ECharts, registers the card module
  config_flow.py     version picker (setup + options)
  update.py          update entity for ECharts
  coordinator.py     polls the npm registry
  installer.py       download + install (network)
  echarts_package.py registry parsing, checksum, unpacking (no HA, no network)
  frontend/          build output of frontend/ (committed)
frontend/
  src/
    index.ts  card.ts  editor.ts
    config.ts        own keys + data reference validation
    refs.ts          finds {ha_entity} in echarts, position → kind
    eval.ts  merge.ts  options.ts (fill-only-empty)  theme.ts  format.ts  time.ts  actions.ts
    echarts-loader.ts loads ECharts at runtime
    data.ts  store.ts  sources/  pipeline/
  test/              Vitest
  dev/               harness with a mock hass (npm run dev)
tests/               Python tests
examples/
```

Runtime dependency in the frontend: only `lit` (ECharts is loaded from outside at runtime).

## Errors

- Missing entity, missing ECharts or an error in `EVAL` → HA-style warning in the card with the path of the key, e.g. `echarts.series[1].data.ha_entity`.
- The chart stays visible: faulty series are skipped instead of leaving the whole card empty.
- Errors in our own config (unknown key, wrong type, a shape that does not fit the series type) → error message in the editor before saving.

## Tests

See CONTRIBUTING.md for the policy (every change is tested) and the layers:

- Unit tests (Vitest, coverage gate) for validation, references, option building, data pipeline, sources against the HA message formats, loader, editor, docs/version consistency.
- Render tests (Playwright, Chromium, real ECharts, production bundle loaded like HA) for every chart type, range, data case and layout in `frontend/dev/fixtures.ts`, plus lifecycle and interaction (zoom via `dispatchAction`, geometry via ECharts' item layouts).
- Integration tests (pytest-homeassistant-custom-component) for config flow, setup, update entity, options flow.
- CI also renders against the newest ECharts.
