# Contributing

Thanks for helping. This card is small on purpose: it fetches Home Assistant data and hands everything else to ECharts
unchanged. Please keep it that way. A new option needs a good reason when the same thing is already possible in ECharts.

## Every change is tested

A dense net of tests protects users from regressions. A pull request is merged only when CI is green, and it brings
the tests for what it changes:

| You change… | Add or update… |
|---|---|
| a bug | a test that fails without your fix (in the layer where the bug lives) |
| a card option or data reference key | validation tests (valid and invalid values) in `frontend/test/core.test.ts`, behavior tests, and the row in the table of the wiki page [Card options](https://github.com/devRoemer/hass-echarts-native-card/wiki/Card-options) or [Data reference](https://github.com/devRoemer/hass-echarts-native-card/wiki/Data-reference) |
| what the card fills into the ECharts options | `frontend/test/options.test.ts`: one test that it is filled, one that the user's value wins |
| data fetching, grouping, time handling | `frontend/test/sources.test.ts` or `core.test.ts` |
| a chart type, range or data case | an entry in `frontend/dev/fixtures.ts`; it is rendered in Chromium with real ECharts |
| lifecycle, interaction, layout | `frontend/e2e/behavior.spec.ts` |
| the integration (Python) | `tests/ha/` (runs against Home Assistant); pure helpers in `tests/test_echarts_package.py` |
| the README or `examples/` | nothing extra: every card in them is validated, and every example is rendered |
| a chart picture of the wiki | its card in `frontend/docs-shots/wiki-shots.yaml` (validated and rendered), the same YAML on the wiki page |

More rules:

- **Deterministic tests.** Render tests run with a frozen clock (`page.clock`); mock data is a pure function of time.
  No real network, no waiting on wall-clock time.
- **Coverage gates** (`frontend/vite.config.ts`) are not lowered without agreement in the pull request.
- **Real-data bugs.** Record the data (see `frontend/dev/recordings/README.md`) to reproduce locally. Recordings are personal
  and never committed: turn what triggers the bug into a mock entity in `frontend/dev/mock-hass.ts` and a fixture.
- **ECharts updates.** The `render-latest-echarts` CI job runs the render tests against the newest ECharts. If it fails,
  fix the card or open an issue before bumping the version in `package.json`.
- **Built card.** `custom_components/hass_echarts_native_card/frontend/` is the build output the marketplace ships. Run `npm run build`
  and commit it; CI fails when it is out of date.
- **Versions** in `frontend/package.json`, `frontend/src/card.ts`, `const.py` and `manifest.json` must match (checked by CI).

## Running the tests

```bash
cd frontend
npm install
npx playwright install chromium
npm run test:all     # unit tests with coverage, then render tests
npm run typecheck
```

```bash
pip install -r requirements_test.txt
pytest
```

## The test layers

- **Unit tests** (`frontend/test/`, Vitest): config validation, reference detection, option building, data pipeline,
  sources and the shared store against the exact Home Assistant WebSocket message formats, loader, editor, and checks
  that README, examples, versions and URLs agree.
- **Render tests** (`frontend/e2e/`, Playwright + Chromium): the production bundle, loaded the way Home Assistant loads it
  (module URL with `?echarts=`, ECharts fetched from the integration's URL), inside a page that mimics the dashboard:
  `<ha-card>`, theme variables, sections grid (56 px rows), masonry and panel layouts, a new `hass` object on every state
  change, and a mock that speaks `history/stream` and `recorder/statistics_during_period` like Home Assistant 2026.11.
- **Integration tests** (`tests/ha/`, pytest-homeassistant-custom-component): config flow, setup, static paths, module URL,
  update entity, options flow, unload.

What the render tests do not cover: the real Home Assistant frontend around the card (edit mode, card picker, `ha-form`).
Check those by hand in a Home Assistant instance before a release.

## Documentation (wiki)

The documentation is in the [GitHub wiki](https://github.com/devRoemer/hass-echarts-native-card/wiki); the README is
the start page with the quick start. Pictures in the wiki are linked as full `raw.githubusercontent.com` URLs of
`docs/images/`, so they follow `main`.

## README, wiki and gallery screenshots

`docs/images/readme/*.png` are rendered from the README
YAML blocks marked `<!-- shot: name -->` and the cards in `frontend/docs-shots/wiki-shots.yaml` (the wiki's pictures), and `docs/images/examples/*.png` from `examples/*.yaml`, all with mock data
and a frozen clock. A new marked block or example needs its two pictures, and a new example a starting `#` comment
and an entry in `examples/README.md` (CI checks all three):

```bash
cd frontend
npm run docs:screenshot
```

Run it after changes that alter how cards look or after editing a marked README block, a wiki picture's card or an example, and commit the
images. Entity IDs used in the docs need a mock (an alias in `frontend/dev/mock-hass.ts` is enough).

## Dev page

`npm run dev` serves all fixtures on <http://localhost:5178>. `?bundle=1` loads the production build like Home Assistant,
`?example=<file>` renders one of `examples/`, `?recording=<name>&lang=de&dark=1` replays a recording.

## Live demo

`npm run demo` serves the live demo on <http://localhost:5180>: the card and its real editor (`src/editor.ts`) in a page that
looks and works like a Home Assistant dashboard (`frontend/demo/`), with the mock data of the dev page. `frontend/demo/ha-elements.ts`
stands in for the HA elements the editor uses (`ha-form`, `ha-entity-picker`, `ha-yaml-editor`, …); a new selector in the
editor needs a case there. The dashboard starts with cards from `examples/`. `.github/workflows/demo.yml` builds it
(`npm run demo:build`) and publishes it on GitHub Pages on every push to `main`.
