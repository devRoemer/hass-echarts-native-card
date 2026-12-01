// Editor: form for the card options, an entity picker per series, YAML field for the echarts block.

import { css, html, LitElement, nothing } from "lit";
import { CARD_TAG } from "./card";
import { validateConfig } from "./config";
import { isRef } from "./refs";
import { hasText, localize, type TextKey } from "./localize";
import type { HomeAssistant } from "./types";

/** "Draw as" for one time series; area is a line with areaStyle. */
const SERIES_KINDS = ["line", "area", "bar", "scatter"];
/** Round charts: a pie, or a donut (a pie with an inner radius). */
const ROUND_KINDS = ["pie", "donut"];
const DONUT_RADIUS = ["40%", "65%"];

const typeName = (hass: HomeAssistant, type: string) => {
  const key = `type.${type}`;
  return hasText(key) ? localize(hass, key) : type;
};

/** How a series is drawn: its type, area for a line with areaStyle. */
export function seriesKind(entry: Record<string, any>): string {
  const type = entry.type ?? "line";
  return type === "line" && entry.areaStyle ? "area" : type;
}

/** The series drawn as `kind`; other keys stay, an areaStyle only goes when it is no area any more. */
export function withKind(entry: Record<string, any>, kind: string): Record<string, any> {
  const out: Record<string, any> = { ...entry, type: kind === "area" ? "line" : kind };
  if (kind === "area") out.areaStyle ??= {};
  else delete out.areaStyle;
  return out;
}

/** Options of a type dropdown: the usual ones, and the current one when YAML set something else. */
function kindOptions(hass: HomeAssistant, kinds: string[], current: string | undefined) {
  const values = [...kinds];
  if (current && !values.includes(current)) values.push(current);
  return values.map((value) => ({ value, label: typeName(hass, value) }));
}

/** Chart type (every series at once) and, when the title is plain text (not a live value), the title. */
function chartSchema(hass: HomeAssistant, kinds: string[], current: string, withTitle: boolean) {
  return [
    ...(withTitle ? [{ name: "title", selector: { text: {} } }] : []),
    { name: "chart_type", selector: { select: { mode: "dropdown", options: kindOptions(hass, kinds, current) } } },
  ];
}

const MDI_DELETE = "M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z";

function seriesSchema(round: boolean, multiple: boolean, typeOptions: { value: string; label: string }[] = []) {
  const entity = { name: "entity", required: true, selector: { entity: multiple ? { multiple: true } : {} } };
  const color = { name: "color", selector: { color_rgb: {} } };
  if (round) return [entity, color];
  return [
    entity,
    {
      type: "grid",
      name: "",
      schema: [
        { name: "name", selector: { text: {} } },
        { name: "type", selector: { select: { mode: "dropdown", options: typeOptions } } },
        color,
      ],
    },
  ];
}

const SERIES_LABELS: Record<string, TextKey> = { entity: "series.entity", name: "series.name", type: "series.type", color: "series.color" };

/** A CSS color name or rgb() → "#rrggbb" via a canvas (which ignores var() and other things it cannot paint). */
function cssToHex(color: string): string | undefined {
  const ctx = document.createElement("canvas").getContext?.("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#010203";
  ctx.fillStyle = color;
  const out = String(ctx.fillStyle);
  return out !== "#010203" && out.startsWith("#") ? out : undefined;
}

/**
 * "#29b6f6", "Dodgerblue" or "rgb(…)" → [41, 182, 246] for the color picker; colors it cannot show (var(), EVAL)
 * give undefined.
 */
export function hexToRgb(color: unknown): [number, number, number] | undefined {
  if (typeof color !== "string") return undefined;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim()) ?? /^#([0-9a-f]{6})$/i.exec(cssToHex(color.trim()) ?? "");
  if (!m) return undefined;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

export const rgbToHex = (rgb: number[]): string => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** One row of the series list: where its data reference is, or why it is not editable here. */
interface SeriesRow {
  index: number;
  ref?: Record<string, any>;
  entry: Record<string, any>;
}

/** Card options; a time zone set in YAML (an IANA name) gets its own entry, so the field never shows a raw value. */
function optionsSchema(hass: HomeAssistant, timeZone: string | undefined) {
  const zones = (["auto", "local", "server"] as const).map((value) => ({ value, label: localize(hass, `time_zone.${value}`) }));
  const options: { value: string; label: string }[] = [...zones];
  if (timeZone && !["auto", "local", "server"].includes(timeZone)) options.push({ value: timeZone, label: timeZone });
  return [
    { name: "span", selector: { text: {} } },
    { name: "refresh", selector: { text: {} } },
    {
      name: "time_zone",
      selector: {
        select: {
          mode: "dropdown",
          options,
        },
      },
    },
  ];
}

const LABELS: Record<string, TextKey> = { span: "option.span", refresh: "option.refresh", time_zone: "option.time_zone" };

export class HassEChartsNativeCardEditor extends LitElement {
  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _error: { state: true },
  };

  declare hass: HomeAssistant;
  declare _config: Record<string, any>;
  declare _error?: string;

  /** ha-yaml-editor takes its value once; re-feeding it on every change would reset the cursor. */
  private initialOptions?: Record<string, any>;

  private get series(): any[] {
    const series = this._config.echarts?.series;
    return Array.isArray(series) ? series : series && typeof series === "object" ? [series] : [];
  }

  /** A pie: its slices are the rows, one data reference each. */
  private get round(): boolean {
    return this.series[0]?.type === "pie";
  }

  /** The chart type the dropdown shows: pie or donut, else how every series is drawn (or mixed). */
  private get chartType(): string {
    if (this.round) return Array.isArray(this.series[0].radius) ? "donut" : "pie";
    const kinds = new Set(this.series.filter((s) => s && typeof s === "object").map(seriesKind));
    return kinds.size === 0 ? "line" : kinds.size === 1 ? [...kinds][0] : "mixed";
  }

  /** echarts.title.text when it is plain text (or not set); undefined for a live value ({ha_entity}) or EVAL. */
  private get titleText(): string | undefined {
    const text = this._config.echarts?.title?.text;
    return text === undefined ? "" : typeof text === "string" && !text.startsWith("EVAL:") ? text : undefined;
  }

  /** Writes echarts.title.text and the type of every series. Empty parts go away. */
  private chartChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value ?? {};
    const options = { ...(this._config.echarts ?? {}) };
    const type = value.chart_type as string | undefined;
    if (type && type !== this.chartType && type !== "mixed") {
      if (this.round) {
        const pie = { ...this.series[0] };
        if (type === "donut") pie.radius = DONUT_RADIUS;
        else delete pie.radius;
        options.series = [pie, ...this.series.slice(1)];
      } else if (SERIES_KINDS.includes(type)) {
        options.series = this.series.map((s) => (s && typeof s === "object" ? withKind(s, type) : s));
      }
    }
    if (this.titleText !== undefined && (value.title ?? "") !== this.titleText) {
      const { text: _old, ...title } = options.title ?? {};
      if (value.title) title.text = value.title;
      if (Object.keys(title).length) options.title = title;
      else delete options.title;
    }
    if (JSON.stringify(options) !== JSON.stringify(this._config.echarts ?? {})) this.setOptions(options);
  }

  private get rows(): SeriesRow[] {
    if (this.round) {
      const data = this.series[0].data;
      // A slice is the reference itself, or {value: reference, itemStyle, …} once it has a color of its own.
      return (Array.isArray(data) ? data : []).map((entry, index) => ({
        index,
        ref: isRef(entry) ? entry : isRef(entry?.value) ? entry.value : undefined,
        entry: entry && typeof entry === "object" ? entry : {},
      }));
    }
    return this.series.map((entry, index) => {
      const e = entry && typeof entry === "object" ? entry : {};
      return { index, ref: isRef(e.data) ? e.data : undefined, entry: e };
    });
  }

  setConfig(config: Record<string, any>): void {
    this._config = config;
    this.initialOptions ??= config.echarts ?? {};
  }

  private get formData(): Record<string, unknown> {
    const span = typeof this._config.span === "string" ? this._config.span : undefined;
    return { span: span ?? (this._config.span ? undefined : "24h"), refresh: this._config.refresh ?? "live", time_zone: this._config.time_zone ?? "auto" };
  }

  protected override render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${this.formData}
        .schema=${optionsSchema(this.hass, this._config.time_zone)}
        .computeLabel=${(s: { name: string }) => (LABELS[s.name] ? localize(this.hass, LABELS[s.name]) : s.name)}
        .computeHelper=${(s: { name: string }) => (s.name === "span" ? localize(this.hass, "option.span.helper") : undefined)}
        @value-changed=${this.formChanged}
      ></ha-form>
      <ha-form
        class="chart-type"
        .hass=${this.hass}
        .data=${{ chart_type: this.chartType, title: this.titleText ?? "" }}
        .schema=${chartSchema(this.hass, this.round ? ROUND_KINDS : SERIES_KINDS, this.chartType, this.titleText !== undefined)}
        .computeLabel=${(s: { name: string }) => localize(this.hass, s.name === "title" ? "editor.title" : "chart.type")}
        @value-changed=${this.chartChanged}
      ></ha-form>
      <div class="series">
        <p class="label">${localize(this.hass, "series.title")}</p>
        ${this.rows.map((row) => this.renderRow(row))}
        <ha-entity-picker class="add" .hass=${this.hass} .label=${localize(this.hass, "series.add")} .value=${""} @value-changed=${this.addPicked}></ha-entity-picker>
      </div>
      <p class="label">
        ${localize(this.hass, "echarts.title")} (<a href="https://echarts.apache.org/en/option.html" target="_blank" rel="noreferrer">${localize(this.hass, "echarts.docs")}</a>).
        ${localize(this.hass, "echarts.hint")}
      </p>
      <ha-yaml-editor .hass=${this.hass} .defaultValue=${this.initialOptions} @value-changed=${this.optionsChanged}></ha-yaml-editor>
      ${this._error ? html`<p class="error">${this._error}</p>` : nothing}
    `;
  }

  private renderRow(row: SeriesRow) {
    if (!row.ref) {
      return html`<div class="row"><span class="note">${localize(this.hass, "series.no_ref", { n: row.index + 1 })}</span>${this.removeButton(row.index)}</div>`;
    }
    const multiple = Array.isArray(row.ref.ha_entity);
    const current = row.entry.itemStyle?.color;
    const color = hexToRgb(current);
    // A color the picker cannot show (var(), EVAL) is named below it; the picker itself would show black.
    const shown = typeof current === "string" ? current : JSON.stringify(current);
    const otherColor =
      current !== undefined && !color
        ? localize(this.hass, "series.color_other", { value: shown.length > 40 ? `${shown.slice(0, 39)}…` : shown })
        : undefined;
    const kind = seriesKind(row.entry);
    const data = { entity: row.ref.ha_entity, name: row.entry.name ?? "", type: kind, ...(color ? { color } : {}) };
    return html`<div class="row">
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${seriesSchema(this.round, multiple, kindOptions(this.hass, SERIES_KINDS, kind))}
        .computeLabel=${(s: { name: string }) => (SERIES_LABELS[s.name] ? localize(this.hass, SERIES_LABELS[s.name]) : s.name)}
        .computeHelper=${(s: { name: string }) => (s.name === "color" ? otherColor : undefined)}
        @value-changed=${(ev: CustomEvent) => this.seriesChanged(row, ev)}
      ></ha-form>
      ${this.removeButton(row.index)}
    </div>`;
  }

  private removeButton(index: number) {
    return html`<ha-icon-button class="remove" .label=${localize(this.hass, "series.remove")} .path=${MDI_DELETE} @click=${() => this.removeRow(index)}></ha-icon-button>`;
  }

  /** Writes the picker values into the series (or the pie slice): the entity into its data reference (other keys stay). */
  private seriesChanged(row: SeriesRow, ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value as { entity?: string | string[]; name?: string; type?: string; color?: number[] };
    const ref = { ...row.ref, ha_entity: value.entity };
    // A color only changes when the picker sent a different one: colors the picker cannot show (var(), EVAL) stay,
    // and so does the spelling of an unchanged one (Dodgerblue does not turn into #1e90ff).
    const before = row.entry.itemStyle?.color;
    const same = value.color && JSON.stringify(hexToRgb(before)) === JSON.stringify(value.color.map(Math.round));
    const color = value.color && !same ? rgbToHex(value.color) : undefined;
    if (this.round) {
      // A color goes into itemStyle, which a reference cannot hold: the slice becomes {value: reference, itemStyle}.
      const wrapped = !isRef(row.entry);
      const own: Record<string, any> = wrapped ? { ...row.entry, value: ref } : { value: ref };
      const item = color ? { ...own, itemStyle: { ...(own.itemStyle ?? {}), color } } : wrapped ? own : ref;
      const data = [...this.series[0].data];
      data[row.index] = item;
      this.setRows(data);
      return;
    }
    let entry: Record<string, any> = { ...row.entry, data: ref };
    if (color) entry.itemStyle = { ...(entry.itemStyle ?? {}), color };
    if (value.name) entry.name = value.name;
    else delete entry.name;
    if (value.type && value.type !== seriesKind(row.entry)) entry = withKind(entry, value.type);
    this.setRows(this.series.map((s, i) => (i === row.index ? entry : s)));
  }

  /** Like HA's own editors: picking an entity in the empty picker below the list adds a series for it. */
  private addPicked(ev: CustomEvent): void {
    ev.stopPropagation();
    const entity = ev.detail?.value;
    if (!entity) return;
    (ev.target as any).value = "";
    this.addRow(entity);
  }

  private addRow(entity: string): void {
    const ref = { ha_entity: entity };
    if (this.round) {
      this.setRows([...(Array.isArray(this.series[0].data) ? this.series[0].data : []), ref]);
      return;
    }
    // Drawn like the others when they are all drawn the same way.
    const kind = SERIES_KINDS.includes(this.chartType) ? this.chartType : "line";
    this.setRows([...this.series, withKind({ data: ref }, kind)]);
  }

  private removeRow(index: number): void {
    const rows = this.round ? [...this.series[0].data] : [...this.series];
    rows.splice(index, 1);
    this.setRows(rows);
  }

  /** The new series list, or the new slices of a pie. */
  private setRows(rows: unknown[]): void {
    const series = this.round ? [{ ...this.series[0], data: rows }, ...this.series.slice(1)] : rows;
    this.setOptions({ ...(this._config.echarts ?? {}), series });
  }

  /** Changes from the series list also go into the YAML field (which otherwise only takes its first value). */
  private setOptions(options: Record<string, any>): void {
    (this.renderRoot.querySelector("ha-yaml-editor") as any)?.setValue?.(options);
    this.emit({ ...this._config, echarts: options });
  }

  private formChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value as Record<string, unknown>;
    const next = { ...this._config };
    for (const key of ["span", "refresh", "time_zone"]) {
      const v = value[key];
      // The form cannot show aligned spans ({start: day}); an empty field must not delete them.
      if (key === "span" && v === undefined && typeof this._config.span === "object") continue;
      if (v === undefined || v === "") delete next[key];
      else next[key] = v;
    }
    if (next.refresh === "live") delete next.refresh;
    if (next.time_zone === "auto") delete next.time_zone;
    this.emit(next);
  }

  private optionsChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    if (ev.detail.isValid === false) return;
    this.emit({ ...this._config, echarts: ev.detail.value ?? {} });
  }

  private emit(config: Record<string, any>): void {
    try {
      validateConfig(config);
      this._error = undefined;
    } catch (e) {
      // Still emit: HA shows the card's own error in the preview, the user keeps typing.
      this._error = (e as Error).message;
    }
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  static override styles = css`
    .chart-type {
      display: block;
      margin-top: 16px;
    }
    .label {
      margin: 16px 0 4px;
      color: var(--secondary-text-color);
    }
    .error {
      color: var(--error-color, #db4437);
    }
    .row {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      margin-bottom: 8px;
    }
    .row ha-form,
    .row .note {
      flex: 1;
    }
    .note {
      padding: 12px 0;
      color: var(--secondary-text-color);
    }
    .add {
      display: block;
      margin-bottom: 8px;
    }
  `;
}

if (!customElements.get(`${CARD_TAG}-editor`)) customElements.define(`${CARD_TAG}-editor`, HassEChartsNativeCardEditor);
