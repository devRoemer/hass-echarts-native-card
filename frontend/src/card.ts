import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { fireAction, GestureGuard } from "./actions";
import { EChartsLoadError, loadECharts } from "./echarts-loader";
import { localize, toolboxTexts } from "./localize";
import { validateConfig, type CardConfig } from "./config";
import { createSource, PastData, refFor, type DataSource } from "./data";
import { combineSamples } from "./pipeline/combine";
import { compileEChartsEvals, compileEval, compileServiceData, type EvalScope } from "./eval";
import { echartsLocale } from "./format";
import { buildOptions, dataUpdate, entityName, liveNumber, liveText, refAt, type BuildContext } from "./options";
import { processSeries } from "./pipeline/process";
import { checkShapes, findRefs, formatPath, type FoundRef } from "./refs";
import { echartsTheme } from "./theme";
import { effectiveTimeZone, nextSpanChange, parseDuration, resolveSpan, type Range } from "./time";
import type { HomeAssistant, SeriesPoint } from "./types";

export const CARD_VERSION = "0.1.0";
export const CARD_TAG = "hass-echarts-native-card";

const DEFAULT_HEIGHT = 280;
const RENDER_THROTTLE = 1000;
/** Data-only redraws wait at most this long, however little of the chart a new value changes. */
const MAX_DATA_WAIT = 60_000;
const FIRST_DATA_WAIT = 5000;
/** Zoom and pan settle this long before data is loaded and redrawn (panning reports every move). */
const ZOOM_SETTLE = 250;
/**
 * With dataZoom, the x-axis and the data reach this much (of the window length) past both window edges: ECharts
 * zooms and pans only within the axis extent. Each settled zoom or pan loads and pads again.
 */
const PAN_PADDING = 0.5;
/** After a touch ends, the tooltip is hidden again after this long (past ECharts' tooltip throttle). */
const TOUCH_TIP_SETTLE = 300;

export class HassEChartsNativeCard extends LitElement {
  static override properties = {
    _warnings: { state: true },
    _fatal: { state: true },
  };

  declare _warnings: string[];
  declare _fatal?: string;

  private config!: CardConfig;
  private refs: FoundRef[] = [];
  private options: Record<string, any> = {};
  private transforms = new Map<FoundRef, (x: unknown, t: number, hass: unknown) => unknown>();
  private maps = new Map<FoundRef, (x: unknown, hass: unknown) => unknown>();
  private serviceData = new Map<FoundRef, (hass: unknown) => Record<string, unknown>>();
  private scope: EvalScope = { hass: undefined, entities: {}, chart: undefined };
  private _hass?: HomeAssistant;

  private chart?: any;
  private echarts?: any;
  /** Theme and language the chart was set up with; a change sets the theme again or creates a new chart. */
  private themeKey = "";
  private localeKey = "";
  private rendering = false;
  /** Incremented on every config change and disconnect; renders of an older generation are dropped. */
  private generation = 0;
  private sources = new Map<FoundRef, DataSource>();
  private range?: Range;
  /** The zoomed or panned x window; undefined shows the span. */
  private view?: Range;
  /** Data before the span per reference, one loader per entity (several for combined references). */
  private past = new Map<FoundRef, PastData[]>();
  private zoomTimer?: number;
  private liveSignature = "";
  private liveSeriesSignature = "";
  private dirtyOptions = false;
  private dirtyData = false;
  /** The pending data change should show within RENDER_THROTTLE (first data, resize, zoom), not at the data pace. */
  private urgentData = false;
  private renderTimer?: number;
  private renderAt = 0;
  private lastRender = 0;
  private rangeTimer?: number;
  private refreshTimer?: number;
  private visible = true;
  private startedAt = 0;
  private firstDataTimer?: number;
  private running = false;
  private width = 0;
  private height = DEFAULT_HEIGHT;
  private fixedHeight?: boolean;
  private intersection?: IntersectionObserver;
  private resize?: ResizeObserver;
  private gesture?: GestureGuard;
  private loadWarning?: string;
  /** The series as last sent to the chart (data updates merge into it), for the tooltip. */
  private shownSeries?: unknown[];

  constructor() {
    super();
    this._warnings = [];
  }

  static async getConfigElement(): Promise<HTMLElement> {
    await import("./editor");
    return document.createElement(`${CARD_TAG}-editor`);
  }

  static getStubConfig(hass: HomeAssistant): Record<string, unknown> {
    const sensor = Object.values(hass.states).find((s) => s.entity_id.startsWith("sensor.") && s.attributes.unit_of_measurement);
    return { span: "24h", echarts: { series: [{ type: "line", data: { ha_entity: sensor?.entity_id ?? "sensor.example" } }] } };
  }

  setConfig(raw: unknown): void {
    const config = validateConfig(raw);
    const refs = findRefs(config.echarts, config.defaults);
    checkShapes(config.echarts, refs);
    const transforms = new Map<FoundRef, (x: unknown, t: number, hass: unknown) => unknown>();
    const maps = new Map<FoundRef, (x: unknown, hass: unknown) => unknown>();
    const serviceData = new Map<FoundRef, (hass: unknown) => Record<string, unknown>>();
    for (const r of refs) {
      if (r.ref.transform) transforms.set(r, compileEval(r.ref.transform, `${formatPath(r.path)}.transform`, this.scope) as any);
      if (r.ref.map) maps.set(r, compileEval(r.ref.map, `${formatPath(r.path)}.map`, this.scope, { rethrow: true }) as any);
      if (r.ref.service_data) serviceData.set(r, compileServiceData(r.ref.service_data, `${formatPath(r.path)}.service_data`, this.scope));
    }
    const options = compileEChartsEvals(config.echarts, this.scope);

    const restart = this.running;
    this.stopSources();
    this.config = config;
    this.refs = refs;
    this.transforms = transforms;
    this.maps = maps;
    this.serviceData = serviceData;
    this.options = options;
    this.liveSignature = "";
    this.liveSeriesSignature = "";
    this.view = undefined;
    this.past.clear();
    this.generation++;
    this.dirtyOptions = true;
    this.disposeChart();
    if (restart) this.startSources();
    this.requestUpdate();
  }

  set hass(hass: HomeAssistant) {
    const first = !this._hass;
    this._hass = hass;
    this.scope.hass = hass;
    const entities: Record<string, unknown> = {};
    for (const r of this.refs) for (const e of r.ref.entities) entities[e] = hass.states[e];
    this.scope.entities = entities;

    if (first) this.maybeStart();
    else if (this.running && [...this.sources.values()].some((s) => s.ref.entities.some((e) => !hass.states[e]) !== !!s.missing)) {
      // An entity appeared or disappeared (e.g. during HA startup): fetch again.
      this.restartSources();
    } else for (const s of this.sources.values()) s.hassChanged?.(hass);
    const sig = this.computeLiveSignature();
    if (sig.options !== this.liveSignature) {
      this.liveSignature = sig.options;
      this.dirtyOptions = true;
      this.scheduleRender();
    }
    if (sig.series !== this.liveSeriesSignature) {
      // Live values inside echarts.series (pie slices, values in data) only need the cheap data update, at once.
      this.liveSeriesSignature = sig.series;
      this.dirtyData = true;
      this.scheduleRender(true);
    }
  }

  get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  getCardSize(): number {
    return 5;
  }

  getGridOptions() {
    // With a fixed height the card sizes itself; otherwise it fills 4 rows (and follows resizing).
    const fixed = typeof this.config?.height === "number";
    return { columns: 12, rows: fixed ? "auto" : 4, min_rows: 2, min_columns: 4 };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.onVisibility);
    // Re-attached (e.g. after edit mode): observers were dropped on disconnect.
    if (this.hasUpdated) this.observe();
    this.maybeStart();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.intersection?.disconnect();
    this.resize?.disconnect();
    this.intersection = undefined;
    this.resize = undefined;
    this.stopSources();
    this.generation++;
    this.disposeChart();
  }

  protected override firstUpdated(_changed: PropertyValues): void {
    const container = this.container;
    this.gesture = new GestureGuard(container, () => this.onAction("hold", -1));
    container.addEventListener("click", (e) => {
      // ECharts handles clicks on the chart itself (with the series index); this catches the rest of the card.
      if (this.gesture?.consumeHold()) e.stopPropagation();
    }, true);
    // ECharts keeps a tooltip opened by touch until the next touch; like Apex, it goes when the finger lifts. Once
    // more a moment later: ECharts throttles the tooltip, so the last move can still show it after the lift.
    const hide = () => {
      this.chart?.dispatchAction({ type: "hideTip" });
      this.chart?.dispatchAction({ type: "updateAxisPointer", currTrigger: "leave" });
    };
    const hideTip = () => {
      window.setTimeout(hide);
      window.setTimeout(hide, TOUCH_TIP_SETTLE);
    };
    container.addEventListener("touchend", hideTip, { passive: true });
    container.addEventListener("touchcancel", hideTip, { passive: true });
    this.observe();
  }

  private get container(): HTMLElement {
    return this.renderRoot.querySelector("#chart") as HTMLElement;
  }

  private observe(): void {
    if (!this.intersection) {
      this.intersection = new IntersectionObserver((entries) => {
        // Off-screen cards keep loading data (so they are ready when scrolled to) but skip drawing.
        const visible = entries.some((e) => e.isIntersecting);
        if (visible !== this.visible) {
          this.visible = visible;
          if (visible) this.scheduleRender(true);
        }
      });
      this.intersection.observe(this);
    }
    if (!this.resize) {
      this.resize = new ResizeObserver(() => this.onResize());
      this.resize.observe(this.container);
    }
  }

  private onResize(): void {
    const el = this.container;
    if (!el) return;
    const width = el.clientWidth;
    if (!width) return;
    // In the sections grid the card gets a fixed height, so the empty container already has one.
    // In masonry it has none and the chart takes the configured height. Decided once, before the chart exists.
    if (this.fixedHeight === undefined && !this.chart) {
      this.fixedHeight = el.clientHeight > 40 && this.config?.height === undefined;
      if (!this.fixedHeight) Object.assign(el.style, { height: `${this.config?.height ?? DEFAULT_HEIGHT}px`, flex: "none" });
    }
    const height = el.clientHeight;
    if (Math.abs(width - this.width) > 20) {
      this.width = width;
      // More or fewer points fit.
      this.dirtyData = true;
    }
    if (Math.abs(height - this.height) > 2) this.height = height;
    this.chart?.resize();
    if (this.dirtyData || this.dirtyOptions) this.scheduleRender(true);
  }

  // A hidden tab skips drawing; data keeps flowing (HA's own connection handling pauses the WebSocket when needed).
  private onVisibility = () => {
    if (!document.hidden) this.scheduleRender(true);
  };

  private maybeStart(): void {
    if (!this.config || !this._hass || !this.isConnected || this.running) return;
    this.startSources();
  }

  private startSources(): void {
    if (!this._hass) return;
    this.running = true;
    this.startedAt = Date.now();
    const tz = this.timeZone;
    this.range = resolveSpan(this.config.span, Date.now(), tz);
    const live = this.config.refresh === "live";
    for (const r of this.refs) {
      if (!hasSource(r)) continue;
      let shown = false;
      const source = createSource(() => this._hass!, r.ref, this.range, live, () => {
        this.dirtyData = true;
        // First data and statistics (polled at most every 5 minutes) show at once; live history at the data pace.
        const first = !shown;
        const urgent = first || !source.stepData;
        shown = source.loaded;
        // Without live refresh only the data of a (re)start is drawn: it replaces what the chart showed before.
        if (live || first || !this.chart) this.scheduleRender(urgent);
      }, this.maps.get(r), this.serviceData.get(r));
      this.sources.set(r, source);
      source.start();
    }
    if (typeof this.config.span === "object") {
      // Fixed spans (e.g. today) jump to the next period when the current one ends.
      const wait = nextSpanChange(this.config.span, Date.now(), tz) - Date.now() + 1000;
      if (wait < 2 ** 31) this.rangeTimer = window.setTimeout(() => this.restartSources(), wait);
    }
    if (this.config.refresh !== "live" && this.config.refresh !== "manual") {
      const every = parseDuration(this.config.refresh);
      this.refreshTimer = window.setInterval(() => this.restartSources(), every);
    }
    // A new span (fixed spans move on, refresh) ends the past data somewhere else.
    this.past.clear();
    this.loadPast();
    this.dirtyOptions = true;
    this.scheduleRender();
  }

  private restartSources(): void {
    this.stopSources();
    this.maybeStart();
  }

  private stopSources(): void {
    this.running = false;
    for (const s of this.sources.values()) s.stop();
    this.sources.clear();
    clearTimeout(this.rangeTimer);
    clearTimeout(this.firstDataTimer);
    clearTimeout(this.zoomTimer);
    this.zoomTimer = undefined;
    clearInterval(this.refreshTimer);
  }

  private get timeZone(): string {
    const hass = this._hass!;
    return effectiveTimeZone(this.config.time_zone, hass.locale?.time_zone, hass.config.time_zone);
  }

  /**
   * What the chart shows from the current states: `options` changes need a full options update (theme, names, live
   * values outside the series), `series` changes only the data update (live values inside echarts.series, which
   * resolveSeries recomputes; values reduced from the span come from their source instead).
   */
  private computeLiveSignature(): { options: string; series: string } {
    const hass = this._hass!;
    const ctx = { hass, transforms: this.transforms };
    const options: unknown[] = [hass.themes?.darkMode, hass.themes?.theme, hass.locale?.language, hass.locale?.number_format, hass.locale?.time_format];
    const series: unknown[] = [];
    for (const r of this.refs) {
      if (r.kind === "scalar" || (r.kind === "number" && r.path[0] === "series")) {
        if (!hasSource(r)) series.push(liveNumber(ctx, r));
      } else if (r.kind === "number") options.push(liveNumber(ctx, r));
      else if (r.kind === "text") (r.path[0] === "series" ? series : options).push(liveText(ctx, r));
      // Names: series names and pie labels default to them.
      if (r.kind === "series" || r.kind === "scalar") for (const e of r.ref.entities) options.push(entityName(hass, e), hass.states[e] === undefined);
    }
    return { options: JSON.stringify(options), series: JSON.stringify(series) };
  }

  /**
   * Renders at most once per second; when only data changed, no faster than the chart can show it: one pixel of
   * the displayed range (a 7-day chart 480 px wide moves by a pixel every 21 minutes), capped at MAX_DATA_WAIT.
   */
  private scheduleRender(urgent = false): void {
    if (urgent) this.urgentData = true;
    const interval = this.dirtyOptions || this.urgentData || !this.chart ? RENDER_THROTTLE : this.dataInterval();
    const at = Math.max(Date.now(), this.lastRender + interval);
    if (this.renderTimer !== undefined) {
      if (at >= this.renderAt) return;
      clearTimeout(this.renderTimer);
    }
    this.renderAt = at;
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = undefined;
      void this.renderChart();
    }, at - Date.now());
  }

  /** Milliseconds of the displayed range per pixel, between RENDER_THROTTLE and MAX_DATA_WAIT. */
  private dataInterval(): number {
    const r = this.displayRange();
    if (!r || !this.width) return RENDER_THROTTLE;
    return Math.min(MAX_DATA_WAIT, Math.max(RENDER_THROTTLE, (r.end - r.start) / this.width));
  }

  /** How far the data and the x-axis reach past the shown window (charts with dataZoom), else 0. */
  private padding(shown: Range): number {
    return this.view || this.zoomable ? (shown.end - shown.start) * PAN_PADDING : 0;
  }

  private seriesData(): Map<FoundRef, SeriesPoint[]> {
    const data = new Map<FoundRef, SeriesPoint[]>();
    const now = Date.now();
    if (typeof this.config.span === "string") this.range = resolveSpan(this.config.span, now, this.timeZone);
    const range = this.range!;
    const shown = this.displayRange()!;
    const pad = this.padding(shown);
    for (const [r, source] of this.sources) {
      const transform = this.transforms.get(r);
      const loaders = pad ? this.past.get(r) : undefined;
      const past = loaders && combineSamples(loaders.map((l) => l.samples), source.ref.combine);
      const first = source.samples[0]?.[0] ?? Infinity;
      const samples = past?.length ? [...past.filter((p) => p[0] < first), ...source.samples] : source.samples;
      data.set(
        r,
        processSeries(samples, {
          ref: source.ref,
          start: shown.start - pad,
          end: shown.end + pad,
          now,
          timeZone: this.timeZone,
          maxPoints: Math.max(100, Math.round((this.width || 500) * 2 * (1 + (2 * pad) / (shown.end - shown.start)))),
          stepData: source.stepData,
          // A value reduced from the span (pie slice) needs every point, whatever the card's width; a sum adds up the
          // recorded values, without the copies that extend a state to the span edges.
          ...(r.kind === "scalar" ? { downsample: false, pad: r.ref.reduce !== "sum" } : {}),
          transform: transform ? (x, t) => transform(x, t, this._hass) : undefined,
        }),
      );
      // While zoomed out, the feed keeps what the window shows (the part before the span comes from PastData).
      source.trim(Math.min(range.start, shown.start - pad) - 3_600_000);
    }
    return data;
  }

  /**
   * The x range is the zoomed window, else the whole span: rolling spans end now anyway; fixed spans (today, the
   * last 11 days incl. today) show their full extent like HA's energy dashboard, so today's column is not cut at
   * the current time.
   */
  private displayRange(): Range | undefined {
    return this.view ?? this.range;
  }

  /**
   * Zoom, pan and reset. ECharts draws the window at once; once it settles, the card loads what is missing before
   * the span and redraws with data resampled for the window (finer when zoomed in) and the axis padded around it.
   * A window equal to the span is no zoom, so a rolling span keeps rolling after a reset.
   */
  private onZoom(win?: { min: number; max: number }): void {
    const range = this.range;
    const same = !win || !range || (Math.abs(win.min - range.start) < 1000 && Math.abs(win.max - range.end) < 1000);
    this.view = same ? undefined : { start: win!.min, end: win!.max };
    clearTimeout(this.zoomTimer);
    this.zoomTimer = win
      ? window.setTimeout(() => {
          this.zoomTimer = undefined;
          this.applyZoom();
        }, ZOOM_SETTLE)
      : undefined;
    if (!win) this.applyZoom();
  }

  private applyZoom(): void {
    // After a reset the data before the span is no longer shown (except the padding).
    if (!this.view) this.past.clear();
    this.loadPast();
    this.dirtyData = true;
    this.lastRender = 0;
    this.scheduleRender(true);
  }

  /** The visible x window of the chart (after dataZoom). */
  private chartWindow(): { min: number; max: number } | undefined {
    const extent = this.chart?.getModel?.()?.getComponent?.("xAxis", 0)?.axis?.scale?.getExtent?.();
    return Array.isArray(extent) && extent.every(Number.isFinite) ? { min: extent[0], max: extent[1] } : undefined;
  }

  /** The chart has a dataZoom over a time axis: it pans from the start, so data and axis reach past the span. */
  private get zoomable(): boolean {
    const zoom = this.options.dataZoom;
    return (Array.isArray(zoom) ? zoom.length > 0 : !!zoom) && this.refs.some(isTimeSeries);
  }

  /** Loads what the shown window and its pan padding need from before the span. */
  private loadPast(): void {
    const range = this.range;
    const view = this.view ?? (this.zoomable ? range : undefined);
    if (!view || !range) return;
    const length = view.end - view.start;
    if (view.start - length * PAN_PADDING < range.start) {
      for (const [r, source] of this.sources) {
        // State and service sources have no past; reduced values (pie slices) show the span only.
        if (!isTimeSeries(r) || source.ref.source === "state" || source.ref.source === "service") continue;
        let loaders = this.past.get(r);
        if (!loaders) {
          loaders = source.ref.entities.map(
            (e) =>
              new PastData(() => this._hass!, refFor(source.ref, e), range.start, () => {
                this.dirtyData = true;
                this.scheduleRender(true);
              }),
          );
          this.past.set(r, loaders);
        }
        for (const l of loaders) void l.load(view.start - length * PAN_PADDING, view.end + length * PAN_PADDING, length);
      }
    }
  }

  private collectWarnings(): string[] {
    const warnings: string[] = [];
    for (const r of this.refs) {
      for (const e of r.ref.entities) {
        if (!this._hass!.states[e]) warnings.push(`${formatPath(r.path)}.ha_entity: ${localize(this._hass, "warn.entity_missing", { entity: e })}`);
      }
    }
    for (const [r, s] of this.sources) {
      if (s.error && !s.error.includes("not found")) warnings.push(`${formatPath(r.path)}: ${s.error}`);
    }
    if (this.loadWarning) warnings.push(this.loadWarning);
    return warnings;
  }

  private async renderChart(): Promise<void> {
    // Wait for the first size measurement (it decides the height mode); onResize schedules again.
    if (!this._hass || !this.config || !this.isConnected || !this.container || !this.width) return;
    // Off-screen or in a hidden tab: nothing to draw; the next render picks up all changes.
    if (!this.visible || document.hidden) return;
    // After a start (the first chart, a refresh, a fixed span moving on) the chart waits for the data (up to
    // FIRST_DATA_WAIT) instead of drawing empty and filling in later; until then a chart keeps showing the old data.
    const waiting = [...this.sources.values()].some((s) => !s.loaded);
    const left = this.startedAt + FIRST_DATA_WAIT - Date.now();
    if (waiting && left > 0) {
      clearTimeout(this.firstDataTimer);
      this.firstDataTimer = window.setTimeout(() => this.scheduleRender(), left);
      return;
    }
    // One render at a time; changes that arrive meanwhile are picked up by a follow-up render.
    if (this.rendering) return;
    this.rendering = true;
    const generation = this.generation;
    try {
      if (!this.echarts) {
        const { echarts, ignored } = await loadECharts(this.config.echarts_url);
        if (generation !== this.generation || !this.isConnected) return;
        this.loadWarning = ignored && localize(this._hass, "warn.echarts_url_ignored", ignored);
        this.echarts = echarts;
      }
      // The locale is fixed when the chart is created: another language needs a new chart.
      const locale = this.registerLocale();
      if (this.chart && locale !== this.localeKey) this.disposeChart();
      // Flags are taken after the (possibly slow) ECharts load, so data that arrived meanwhile is included.
      const create = !this.chart;
      const options = this.dirtyOptions;
      const data = this.dirtyData;
      this.dirtyOptions = false;
      this.dirtyData = false;
      this.urgentData = false;

      const ctx = this.buildContext();
      const warnings = this.collectWarnings();
      if (JSON.stringify(warnings) !== JSON.stringify(this._warnings)) this._warnings = warnings;

      // Only real chart work counts for the throttle; skipped renders (waiting, hidden) must not delay the next one.
      this.lastRender = Date.now();
      const theme = echartsTheme(this, !!this._hass.themes?.darkMode);
      const themeKey = JSON.stringify(theme);
      if (create) {
        const chart = this.echarts.init(this.container, theme, { renderer: "svg", locale });
        this.chart = chart;
        this.scope.chart = chart;
        this.themeKey = themeKey;
        this.localeKey = locale;
        this.wireEvents(chart);
        const built = buildOptions(ctx);
        this.shownSeries = built.series;
        chart.setOption(built);
      } else if (options || (data && this.refs.some((r) => r.ref.pivot))) {
        // Heatmaps: new data can bring a new row or column, which are the axes.
        if (themeKey !== this.themeKey) {
          this.chart.setTheme?.(theme);
          this.themeKey = themeKey;
        }
        const built = buildOptions(ctx);
        this.shownSeries = built.series;
        keepLegendSelection(this.chart, built);
        this.chart.setOption(built, { notMerge: true });
      } else if (data) {
        const built = buildOptions(ctx);
        this.shownSeries = built.series;
        this.chart.setOption(dataUpdate(built));
      }
      this._fatal = undefined;
    } catch (e: any) {
      this._fatal =
        e instanceof EChartsLoadError
          ? localize(this._hass, e.code === "missing" ? "warn.echarts_missing" : "warn.echarts_not_defined", { url: e.url ?? "" })
          : (e?.message ?? String(e));
    } finally {
      this.rendering = false;
      if ((this.dirtyData || this.dirtyOptions) && generation === this.generation && !this._fatal) this.scheduleRender();
    }
  }

  /** Registers the ECharts locale of the HA language (month and day names, toolbox texts) and returns its name. */
  private registerLocale(): string {
    const language = this._hass!.locale?.language ?? this._hass!.language ?? "en";
    const name = `HA-${language}`.toUpperCase();
    this.echarts.registerLocale?.(name, echartsLocale(language, toolboxTexts(this._hass)));
    return name;
  }

  private wireEvents(chart: any): void {
    // A click on a series (a line, a bar, a slice) acts on its entity; a click elsewhere on the first one.
    chart.on("click", (p: { componentType?: string; seriesIndex?: number; dataIndex?: number }) => {
      if (p.componentType === "series") this.onAction("tap", p.seriesIndex ?? -1, p.dataIndex);
    });
    chart.getZr?.().on("click", (e: { target?: unknown }) => {
      if (!e.target) this.onAction("tap", -1);
    });
    // Zoom and pan load the data of the new window; a reset goes back to the span.
    chart.on("datazoom", () => {
      if (this.zoomable) this.onZoom(this.chartWindow());
    });
    chart.on("restore", () => this.onZoom(undefined));
  }

  private disposeChart(): void {
    this.chart?.dispose();
    this.chart = undefined;
    this.scope.chart = undefined;
  }

  private buildContext(): BuildContext {
    const seriesData = this.seriesData();
    const range = this.displayRange();
    const pad = range ? this.padding(range) : 0;
    return {
      echarts: this.options,
      refs: this.refs,
      hass: this._hass!,
      el: this,
      timeZone: this.timeZone,
      seriesData,
      range,
      extent: range && pad ? { start: range.start - pad, end: Math.min(range.end + pad, Math.max(this.range!.end, range.end)) } : undefined,
      zoom: this.zoomable,
      transforms: this.transforms,
      live: {
        series: () => this.shownSeries,
        color: (i) => this.chart?.getVisual?.({ seriesIndex: i }, "color"),
        shown: (name) => this.chart?.getModel?.()?.getComponent?.("legend")?.isSelected?.(name) ?? true,
      },
    };
  }

  private onAction(action: "tap" | "hold", seriesIndex: number, dataIndex?: number): void {
    // A tap only counts if the finger stayed put: the end of a scroll that started on the chart is no tap.
    if (action === "tap" && this.gesture && !this.gesture.takeTap()) return;
    const r = refAt(this.refs, seriesIndex, dataIndex);
    fireAction(this, action, r?.ref.ha_entity, action === "tap" ? this.config.tap_action : this.config.hold_action);
  }

  protected override render() {
    return html`
      <ha-card>
        ${this._fatal ? html`<div class="warning fatal">${this._fatal}</div>` : nothing}
        ${this._warnings.map((w) => html`<div class="warning">${w}</div>`)}
        <div id="chart"></div>
      </ha-card>
    `;
  }

  static override styles = css`
    :host {
      display: block;
      height: 100%;
      position: relative;
    }
    /* The tooltip may reach beyond the card edge; while hovering the card sits above its neighbors so they don't cover it. */
    :host(:hover),
    :host(:focus-within) {
      z-index: 5;
    }
    ha-card {
      height: 100%;
      display: flex;
      flex-direction: column;
      overflow: visible;
      padding: 8px 0 0;
      box-sizing: border-box;
    }
    #chart {
      flex: 1;
      min-height: 0;
      cursor: pointer;
    }
    .warning {
      margin: 0 8px 4px;
      padding: 6px 10px;
      border-radius: 4px;
      font-size: 12px;
      color: var(--primary-text-color);
      background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.15);
      border-left: 3px solid var(--warning-color, #ffa600);
      word-break: break-word;
    }
    .warning.fatal {
      background: rgba(var(--rgb-error-color, 219, 68, 55), 0.15);
      border-left-color: var(--error-color, #db4437);
    }
  `;
}

/**
 * A full options update (notMerge) starts the legend over: series the user switched off in the legend would come
 * back with every change of a live value outside the series. The legends keep their selection instead.
 */
export function keepLegendSelection(chart: any, options: Record<string, any>): void {
  if (options.legend === undefined) return;
  const legends: unknown[] = Array.isArray(options.legend) ? options.legend : [options.legend];
  legends.forEach((legend, i) => {
    const selected = chart.getModel?.()?.getComponent?.("legend", i)?.option?.selected;
    if (!legend || typeof legend !== "object" || !selected || typeof selected !== "object") return;
    const l = legend as Record<string, any>;
    l.selected = { ...(l.selected ?? {}), ...selected };
  });
}

/** A time series on the x-axis (not a heatmap pivot, whose columns are categories). */
export const isTimeSeries = (r: FoundRef): boolean => r.kind === "series" && !r.ref.pivot;

/** References backed by a data source: time series, and values reduced from the span or computed by `map`. */
const hasSource = (r: FoundRef): boolean =>
  r.kind === "series" || (r.kind === "scalar" && (r.ref.reduce !== "last" || r.ref.source === "state" || r.ref.source === "service"));
