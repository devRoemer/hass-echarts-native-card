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
  <a href="https://github.com/devRoemer/hass-echarts-native-card/wiki">Documentation</a> ·
  <a href="https://github.com/devRoemer/hass-echarts-native-card/discussions/13">Migrating from apexcharts-card</a>
</p>

## Quick start

1. Search for **ECharts Native Card** in the Home Assistant marketplace (or HACS), download it and restart Home
   Assistant.

   The search finds it once [hacs/default#15408](https://github.com/hacs/default/pull/15408) is merged. Until then,
   add this repository first, with this button:

   [![Open this repository in your Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=devRoemer&repository=hass-echarts-native-card&category=integration)

   or by adding `https://github.com/devRoemer/hass-echarts-native-card` as a custom repository of type *Integration*.
2. **Settings → Devices & services → Add integration → ECharts Native Card.** Pick the ECharts version (latest is
   preselected); Home Assistant downloads it and serves it locally ([versions and updates](https://github.com/devRoemer/hass-echarts-native-card/wiki/Installation#echarts-versions-and-updates)).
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
gives you the whole library.

- **Every ECharts feature works on day one.** Chart types and options need no card update, because the card does not
  translate them: lines, bars, areas, pies, gauges, radar, heatmaps, candlesticks, box plots, treemaps, sankeys, …
- **A visual editor for the everyday parts.** Entities, chart type, colors, stacking, statistics and grouping are
  fields; the full YAML stays visible next to them. An ECharts example can be pasted as it is (**Paste from JSON…**).
- **Less code in your config.** Statistics, service data (forecasts), grouping and combining entities are card options,
  so most charts need no JavaScript.
- **ECharts is updated on its own.** The integration downloads it, and new releases show up under *Settings → Updates*.
  ECharts is Apache 2.0, free for every use.

Everything about the look of a chart comes from the ECharts docs. From this card you only learn three things:

1. **[`ha_entity`](https://github.com/devRoemer/hass-echarts-native-card/wiki/Data-reference)**: where your data goes
2. a handful of **[card options](https://github.com/devRoemer/hass-echarts-native-card/wiki/Card-options)** like `span` (how much time the chart shows)
3. **[`EVAL:`](https://github.com/devRoemer/hass-echarts-native-card/wiki/EVAL)** for the places where the ECharts docs use JavaScript functions

## Documentation

The full documentation is in the **[wiki](https://github.com/devRoemer/hass-echarts-native-card/wiki)**:

- **Getting started:** [installation](https://github.com/devRoemer/hass-echarts-native-card/wiki/Installation), [your first chart](https://github.com/devRoemer/hass-echarts-native-card/wiki/Your-first-chart) in five steps,
  [the editor](https://github.com/devRoemer/hass-echarts-native-card/wiki/The-editor) and [using the ECharts docs](https://github.com/devRoemer/hass-echarts-native-card/wiki/Using-the-ECharts-docs)
- **Charts:** [recipes](https://github.com/devRoemer/hass-echarts-native-card/wiki/Recipes), the [example gallery](examples/README.md), [zoom](https://github.com/devRoemer/hass-echarts-native-card/wiki/Zoom),
  [bands, candlesticks, box plots and heatmaps](https://github.com/devRoemer/hass-echarts-native-card/wiki/Shapes-and-heatmaps), [one sensor against another](https://github.com/devRoemer/hass-echarts-native-card/wiki/One-sensor-against-another)
- **Data:** [history and statistics](https://github.com/devRoemer/hass-echarts-native-card/wiki/History-and-statistics), [grouping](https://github.com/devRoemer/hass-echarts-native-card/wiki/Grouping),
  [forecasts and other sources](https://github.com/devRoemer/hass-echarts-native-card/wiki/Forecasts-and-other-sources)
- **Reference:** [data reference](https://github.com/devRoemer/hass-echarts-native-card/wiki/Data-reference), [card options](https://github.com/devRoemer/hass-echarts-native-card/wiki/Card-options), [`EVAL:`](https://github.com/devRoemer/hass-echarts-native-card/wiki/EVAL),
  [security](https://github.com/devRoemer/hass-echarts-native-card/wiki/Security), [troubleshooting](https://github.com/devRoemer/hass-echarts-native-card/wiki/Troubleshooting)

## Support

- **Questions, ideas and chart configs to share:** [Discussions](https://github.com/devRoemer/hass-echarts-native-card/discussions)
- **Bugs:** [open an issue](https://github.com/devRoemer/hass-echarts-native-card/issues/new/choose) with the card
  config and the browser console output (F12)

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md): every change comes with tests.

```bash
cd frontend
npm install
npm run dev               # all fixtures with a mock hass on http://localhost:5178
npm run test:all          # unit tests (coverage gate) + render tests in Chromium
npm run build             # writes custom_components/hass_echarts_native_card/frontend/
npm run docs:screenshot   # renders the pictures of the README, wiki and gallery
```

```bash
pip install -r requirements_test.txt
pytest
```
