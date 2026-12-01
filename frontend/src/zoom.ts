// Zoom and pan of charts with a dataZoom over time: the window shown, and the data before the span it needs.

import { PastData, refFor, type DataSource } from "./data";
import { combineSamples } from "./pipeline/combine";
import { isTimeSeries, type FoundRef } from "./refs";
import type { Range } from "./time";
import type { HomeAssistant, Sample } from "./types";

/** Zoom and pan settle this long before data is loaded and redrawn (panning reports every move). */
export const ZOOM_SETTLE = 250;
/**
 * With dataZoom, the x-axis and the data reach this much (of the window length) past both window edges: ECharts
 * zooms and pans only within the axis extent. Each settled zoom or pan loads and pads again.
 */
export const PAN_PADDING = 0.5;

/** What the zoom needs from the card. */
export interface ZoomHost {
  hass(): HomeAssistant;
  /** The span. */
  range(): Range | undefined;
  /** The chart has a dataZoom over a time axis. */
  zoomable(): boolean;
  sources(): Map<FoundRef, DataSource>;
  /** New data before the span arrived, or (`settled`) the window settled: redraw at once. */
  changed(settled: boolean): void;
}

export class ZoomWindow {
  /** The zoomed or panned window; undefined shows the span. */
  view?: Range;
  /** Data before the span per reference, one loader per entity (several for combined references). */
  private past = new Map<FoundRef, PastData[]>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private host: ZoomHost) {}

  /**
   * The x range is the zoomed window, else the whole span: rolling spans end now anyway; fixed spans (today, the
   * last 11 days incl. today) show their full extent like HA's energy dashboard, so today's column is not cut at
   * the current time.
   */
  shown(): Range | undefined {
    return this.view ?? this.host.range();
  }

  /** How far the data and the x-axis reach past the shown window (charts with dataZoom), else 0. */
  padding(shown: Range): number {
    return this.view || this.host.zoomable() ? (shown.end - shown.start) * PAN_PADDING : 0;
  }

  /** A zoom or pan has not settled yet, or data before the span is on its way: the chart will redraw. */
  get busy(): boolean {
    return this.timer !== undefined || [...this.past.values()].some((loaders) => loaders.some((l) => l.loading));
  }

  /**
   * Zoom, pan (the window the chart shows now) and reset (undefined). ECharts draws the window at once; once it
   * settles, the data missing before the span is loaded and the card redraws with data resampled for the window
   * (finer when zoomed in) and the axis padded around it. A window equal to the span is no zoom, so a rolling span
   * keeps rolling after a reset.
   */
  move(win?: { min: number; max: number }): void {
    const range = this.host.range();
    const same = !win || !range || (Math.abs(win.min - range.start) < 1000 && Math.abs(win.max - range.end) < 1000);
    this.view = same ? undefined : { start: win!.min, end: win!.max };
    this.stop();
    if (win) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.settle();
      }, ZOOM_SETTLE);
    } else this.settle();
  }

  private settle(): void {
    // After a reset the data before the span is no longer shown (except the padding).
    if (!this.view) this.past.clear();
    this.load();
    this.host.changed(true);
  }

  /** The span changed (fixed spans move on, refresh): the data before it ends somewhere else. */
  restart(): void {
    this.stop();
    this.past.clear();
    this.load();
  }

  /** A new config: back to the span. */
  reset(): void {
    this.stop();
    this.view = undefined;
    this.past.clear();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Loads what the shown window and its pan padding need from before the span. */
  private load(): void {
    const range = this.host.range();
    const view = this.view ?? (this.host.zoomable() ? range : undefined);
    if (!view || !range) return;
    const length = view.end - view.start;
    if (view.start - length * PAN_PADDING >= range.start) return;
    for (const [r, source] of this.host.sources()) {
      // State and service sources have no past; reduced values (pie slices) show the span only.
      if (!isTimeSeries(r) || source.ref.source === "state" || source.ref.source === "service") continue;
      let loaders = this.past.get(r);
      if (!loaders) {
        loaders = source.ref.entities.map((e) => new PastData(() => this.host.hass(), refFor(source.ref, e), range.start, () => this.host.changed(false)));
        this.past.set(r, loaders);
      }
      for (const l of loaders) void l.load(view.start - length * PAN_PADDING, view.end + length * PAN_PADDING, length);
    }
  }

  /** The samples of a source, with the data before the span in front while the window reaches before it (`pad`). */
  samples(r: FoundRef, source: DataSource, pad: number): Sample[] {
    const loaders = pad ? this.past.get(r) : undefined;
    const past = loaders && combineSamples(loaders.map((l) => l.samples), source.ref.combine);
    if (!past?.length) return source.samples;
    const first = source.samples[0]?.[0] ?? Infinity;
    return [...past.filter((p) => p[0] < first), ...source.samples];
  }
}
