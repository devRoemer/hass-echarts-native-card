// Editor: form for the card options, an entity picker per series, YAML field for the echarts block.

import { css, html, LitElement, nothing } from "lit";
import { CARD_TAG } from "./card";
import { COMBINERS, PERIODS, STATS, validateConfig } from "./config";
import { isRef, ITEM_TYPES, seriesType } from "./refs";
import { hasText, localize, type TextKey } from "./localize";
import { formatDuration } from "./time";
import type { HomeAssistant } from "./types";

/** "Draw as" for one time series; area is a line with areaStyle. */
const SERIES_KINDS = ["line", "area", "bar", "scatter"];
/** Span choices: durations back from now, and aligned spans (start:day = {start: day}); any duration can be typed. */
const SPAN_CHOICES = ["1h", "6h", "24h", "7d", "30d", "start:day", "start:week", "start:month"];
/** The span field's value for an aligned span the field cannot show (with offset or duration): kept as it is. */
const SPAN_YAML = "yaml";
/** Refresh choices; any other duration of at least 1m can be typed. */
const REFRESH_CHOICES = ["live", "manual", "1m", "5m", "15m", "1h"];
/** Card options in the form; the rest of the config is left alone. */
const FORM_KEYS = ["span", "refresh", "time_zone", "height", "tap_action", "hold_action"];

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

/**
 * The title, when it is plain text (not a live value). Only fields every chart has: ECharts has no chart type of its
 * own (each series has its type, "Draw as"), and what only some charts have (a donut) is left to YAML.
 */
function chartSchema(withTitle: boolean) {
  return withTitle ? [{ name: "title", selector: { text: {} } }] : [];
}

const MDI_DELETE = "M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z";
const MDI_CLOSE = "M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z";

/** A row of the list: the entity, then name, how to draw it (time series only) and color in one line, then its data. */
function seriesSchema(items: boolean, multiple: boolean, typeOptions: { value: string; label: string }[] = [], data: Record<string, unknown>[] = []) {
  const entity = { name: "entity", required: true, selector: { entity: multiple ? { multiple: true } : {} } };
  const name = { name: "name", selector: { text: {} } };
  const color = { name: "color", selector: { color_rgb: {} } };
  const type = { name: "type", selector: { select: { mode: "dropdown", options: typeOptions } } };
  return [entity, { type: "grid", name: "", column_min_width: "120px", schema: items ? [name, color] : [name, type, color] }, ...data];
}

const SERIES_LABELS: Record<string, TextKey> = {
  entity: "series.entity",
  name: "series.name",
  type: "series.type",
  color: "series.color",
  more: "data.more",
  attribute: "data.attribute",
  combine: "data.combine",
  source: "data.source",
  period: "data.period",
  stat: "data.stat",
  group_every: "data.group_every",
  group_func: "data.group_func",
  offset: "data.offset",
  fill: "data.fill",
};
const DATA_HELPERS: Record<string, TextKey> = { group_every: "data.group_every.helper", offset: "data.offset.helper" };

/** Data sources the form offers; state and service need `map` (EVAL) and stay YAML. */
const FORM_SOURCES = ["auto", "history", "statistics"];
/** Group intervals to pick; any other duration can be typed. Empty: thinned out to the chart width. */
const GROUP_EVERY_CHOICES = ["", "5m", "15m", "1h", "1d", "1w", "1mo"];
/** Group functions that give one number per bucket (the shapes range, ohlc, box need their own series type: YAML). */
const GROUP_FUNC_CHOICES = ["avg", "min", "max", "sum", "first", "last", "median", "delta", "increase", "diff"];
const OFFSET_CHOICES = ["", "-1h", "-1d", "-1w"];
const FILL_CHOICES = ["null", "last", "zero"];

/**
 * The data reference keys of one row as form values. Every chart's references have attribute, combine (several
 * entities) and fill; time series also source, statistics, grouping and offset. Values set in YAML that the lists
 * do not have are shown as they are.
 */
export function dataValues(ref: Record<string, any>, timeSeries: boolean): Record<string, unknown> {
  const values: Record<string, unknown> = {
    attribute: ref.attribute ?? "",
    fill: ref.fill === undefined ? "null" : String(ref.fill),
  };
  if (Array.isArray(ref.ha_entity)) values.combine = ref.combine ?? "sum";
  if (timeSeries) {
    values.source = ref.source ?? "auto";
    values.period = ref.period ?? "hour";
    values.stat = ref.stat ?? "";
    values.group_every = ref.group?.every === undefined ? "" : String(ref.group.every);
    values.group_func = ref.group?.func ?? "avg";
    values.offset = ref.offset === undefined ? "" : String(ref.offset);
  }
  return values;
}

/** Writes the data keys the user changed (before → after) into the reference; unchanged keys stay as written. */
export function applyDataValues(ref: Record<string, any>, before: Record<string, unknown>, after: Record<string, unknown>): Record<string, any> {
  const out = { ...ref };
  const changed = (key: string) => key in after && after[key] !== before[key];
  const set = (key: string, value: unknown, unset: unknown[]) => {
    if (value === undefined || unset.includes(value)) delete out[key];
    else out[key] = value;
  };
  if (changed("attribute")) set("attribute", after.attribute, ["", null]);
  if (changed("fill")) set("fill", after.fill, ["null", ""]);
  if (changed("combine")) set("combine", after.combine, ["sum", ""]);
  if (changed("source")) {
    set("source", after.source, ["auto", ""]);
    // Period and statistic only apply to statistics.
    if (after.source !== "statistics") {
      delete out.period;
      delete out.stat;
    }
  }
  if (changed("period")) set("period", after.period, ["hour", ""]);
  if (changed("stat")) set("stat", after.stat, [""]);
  if (changed("offset")) set("offset", after.offset, ["", null]);
  if (changed("group_every") || changed("group_func")) {
    const every = after.group_every ? String(after.group_every) : "";
    const func = (after.group_func as string) || "avg";
    if (every) out.group = { every, func };
    else if (func === "raw") out.group = { func };
    // No interval: thinned out to the chart width.
    else delete out.group;
  }
  return out;
}

/** Choices of a select: the given ones, and the current one when YAML set something else. */
function choices(values: string[], current: unknown, label: (v: string) => string) {
  const list = [...values];
  if (typeof current === "string" && current !== "" && !list.includes(current)) list.push(current);
  return list.map((value) => ({ value, label: label(value) }));
}

const text = (hass: HomeAssistant, key: string, fallback: string) => (hasText(key) ? localize(hass, key) : fallback);

/**
 * The data fields of a row, only where they apply (combine for lists, period for statistics…): source and grouping
 * shown, the rarely needed ones (attribute, shift in time, unavailable values) under "More".
 */
function dataSchema(hass: HomeAssistant, values: Record<string, unknown>, entity: string | undefined): Record<string, unknown>[] {
  const select = (values_: string[], current: unknown, label: (v: string) => string, custom = false) => ({
    select: { mode: "dropdown", ...(custom ? { custom_value: true } : {}), options: choices(values_, current, label) },
  });
  const fields: Record<string, unknown>[] = [];
  const more: Record<string, unknown>[] = [{ name: "attribute", selector: entity ? { attribute: { entity_id: entity } } : { text: {} } }];
  if ("combine" in values) {
    fields.push({ name: "combine", selector: select([...COMBINERS], values.combine, (v) => text(hass, `combine.${v}`, v)) });
  }
  if ("source" in values) {
    fields.push({ name: "source", selector: select(FORM_SOURCES, values.source, (v) => text(hass, `source.${v}`, v)) });
    if (values.source === "statistics") {
      fields.push({
        type: "grid",
        name: "",
        schema: [
          { name: "period", selector: select([...PERIODS], values.period, (v) => text(hass, `period.${v}`, v)) },
          { name: "stat", selector: select(["", ...STATS], values.stat, (v) => text(hass, `stat.${v || "auto"}`, v)) },
        ],
      });
    }
    const group: Record<string, unknown>[] = [
      { name: "group_every", selector: select(GROUP_EVERY_CHOICES, values.group_every, (v) => (v ? localize(hass, "group.every", { d: v }) : localize(hass, "group.none")), true) },
    ];
    if (values.group_every) {
      group.push({ name: "group_func", selector: select(GROUP_FUNC_CHOICES, values.group_func, (v) => text(hass, `func.${v}`, v)) });
    }
    fields.push({ type: "grid", name: "", schema: group });
    more.push({
      name: "offset",
      selector: select(OFFSET_CHOICES, values.offset, (v) => (v ? text(hass, `offset.${v}`, v) : localize(hass, "offset.none")), true),
    });
  }
  more.push({ name: "fill", selector: select(FILL_CHOICES, values.fill, (v) => text(hass, `fill.${v}`, v)) });
  return [...fields, { name: "more", type: "expandable", flatten: true, schema: more }];
}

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

/** The span field's value: a duration, start:<unit> for a plain aligned span, SPAN_YAML for any other. */
export function spanValue(span: unknown): string | undefined {
  if (span === undefined) return "24h";
  // A plain number in YAML is milliseconds: shown as a duration (86400000 → 1d), so writing the field back stays valid.
  if (typeof span === "number" && Number.isFinite(span)) return formatDuration(span);
  if (typeof span === "string") return span;
  if (span && typeof span === "object") {
    const keys = Object.keys(span);
    const start = (span as { start?: unknown }).start;
    return keys.length === 1 && typeof start === "string" ? `start:${start}` : SPAN_YAML;
  }
  return undefined;
}

/**
 * A choice of a field that takes typed values too. HA's combobox shows the value itself as the text, so the form
 * value is the label ("Today", "Live", "Last 24h"), and `key` what goes into the config.
 */
export interface Choice {
  key: string;
  label: string;
}

const asOptions = (choices: Choice[]) => choices.map(({ label }) => ({ value: label, label }));
/** The form value for a config value: its label, or the value itself when it is none of the choices. */
export const labelOf = (choices: Choice[], key: string | undefined) => (key === undefined ? undefined : choices.find((c) => c.key === key)?.label ?? key);
/** The config value for a form value: a picked label, or what was typed (a duration, or a key like "live"). */
export const keyOf = (choices: Choice[], value: unknown) => (typeof value === "string" ? choices.find((c) => c.label === value)?.key ?? value : value);

/** The choices of the span field; the current value gets its own entry when it is none of them. */
function spanChoices(hass: HomeAssistant, current: string | undefined): Choice[] {
  const label = (value: string) => {
    if (value === SPAN_YAML) return localize(hass, "span.yaml");
    if (value.startsWith("start:")) {
      const unit = value.slice(6);
      return hasText(`span.start.${unit}`) ? localize(hass, `span.start.${unit}` as TextKey) : value;
    }
    return localize(hass, "span.last", { d: value });
  };
  const values = [...SPAN_CHOICES];
  if (current !== undefined && !values.includes(current)) values.push(current);
  return values.map((key) => ({ key, label: label(key) }));
}

/**
 * The refresh field's value. A plain number in YAML is milliseconds; the field shows it as a duration (300000 → 5m),
 * so writing the field back keeps a valid value.
 */
export function refreshValue(refresh: unknown): string {
  if (refresh === undefined) return "live";
  return typeof refresh === "number" && Number.isFinite(refresh) ? formatDuration(refresh) : String(refresh);
}

/** The choices of the refresh field; a duration set in YAML gets its own entry. */
function refreshChoices(hass: HomeAssistant, current: string): Choice[] {
  const label = (value: string) =>
    value === "live" ? localize(hass, "refresh.live") : value === "manual" ? localize(hass, "refresh.manual") : localize(hass, "refresh.every", { d: value });
  const values = [...REFRESH_CHOICES];
  if (!values.includes(current)) values.push(current);
  return values.map((key) => ({ key, label: label(key) }));
}

/**
 * Card options every chart has: the span, the rest (rarely changed) under "More card options". A time zone set in YAML
 * (an IANA name) gets its own entry, so the field never shows a raw value. Tap and hold like HA's own cards.
 */
function optionsSchema(hass: HomeAssistant, config: Record<string, any>) {
  const timeZone = config.time_zone;
  const zones = (["auto", "local", "server"] as const).map((value) => ({ value, label: localize(hass, `time_zone.${value}`) }));
  const options: { value: string; label: string }[] = [...zones];
  if (timeZone && !["auto", "local", "server"].includes(timeZone)) options.push({ value: timeZone, label: timeZone });
  return [
    { name: "span", selector: { select: { mode: "dropdown", custom_value: true, options: asOptions(spanChoices(hass, spanValue(config.span))) } } },
    {
      name: "more",
      type: "expandable",
      flatten: true,
      schema: [
        { name: "refresh", selector: { select: { mode: "dropdown", custom_value: true, options: asOptions(refreshChoices(hass, refreshValue(config.refresh))) } } },
        { name: "time_zone", selector: { select: { mode: "dropdown", options } } },
        { name: "height", selector: { number: { min: 50, step: 10, mode: "box", unit_of_measurement: "px" } } },
        { name: "tap_action", selector: { ui_action: { default_action: "more-info" } } },
        { name: "hold_action", selector: { ui_action: { default_action: "more-info" } } },
      ],
    },
  ];
}

const LABELS: Record<string, TextKey> = {
  span: "option.span",
  refresh: "option.refresh",
  time_zone: "option.time_zone",
  height: "option.height",
  more: "option.more",
  tap_action: "option.tap_action",
  hold_action: "option.hold_action",
};
const HELPERS: Record<string, TextKey> = { span: "option.span.helper", refresh: "option.refresh.helper", height: "option.height.helper" };

export class HassEChartsNativeCardEditor extends LitElement {
  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _error: { state: true },
  };

  declare hass: HomeAssistant;
  declare _config: Record<string, any>;
  declare _error?: string;

  /** Indexes of the rows that are open; a new row opens, so its fields can be filled in. */
  private open = new Set<number>();
  /** ha-yaml-editor takes its value once; re-feeding it on every change would reset the cursor. */
  private initialOptions?: Record<string, any>;
  /** The echarts block the editor last sent or showed: a config coming back with another one was changed elsewhere. */
  private knownOptions?: string;

  private get series(): any[] {
    const series = this._config.echarts?.series;
    return Array.isArray(series) ? series : series && typeof series === "object" ? [series] : [];
  }

  /** A chart of values (pie, gauge, funnel): the items of its first series are the rows, one data reference each. */
  private get items(): boolean {
    return this.series.length > 0 && ITEM_TYPES.includes(seriesType(this.series[0]));
  }

  /** How a new series is drawn: like the others when they are all drawn the same way, else as a line. */
  private get commonKind(): string {
    const kinds = new Set(this.series.filter((s) => s && typeof s === "object").map(seriesKind));
    const [kind] = kinds;
    return kinds.size === 1 && SERIES_KINDS.includes(kind) ? kind : "line";
  }

  /** echarts.title.text when it is plain text (or not set); undefined for a live value ({ha_entity}) or EVAL. */
  private get titleText(): string | undefined {
    const text = this._config.echarts?.title?.text;
    return text === undefined ? "" : typeof text === "string" && !text.startsWith("EVAL:") ? text : undefined;
  }

  /** Writes echarts.title.text; an empty title goes away. */
  private chartChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value ?? {};
    const options = { ...(this._config.echarts ?? {}) };
    if (this.titleText !== undefined && (value.title ?? "") !== this.titleText) {
      const { text: _old, ...title } = options.title ?? {};
      if (value.title) title.text = value.title;
      if (Object.keys(title).length) options.title = title;
      else delete options.title;
    }
    if (JSON.stringify(options) !== JSON.stringify(this._config.echarts ?? {})) this.setOptions(options);
  }

  private get rows(): SeriesRow[] {
    if (this.items) {
      const data = this.series[0].data;
      // An item is the reference itself, or {value: reference, name, itemStyle, …} once it has a name or color of its own.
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
    const options = config.echarts ?? {};
    const known = JSON.stringify(options);
    if (this.initialOptions === undefined) this.initialOptions = options;
    else if (known !== this.knownOptions) {
      // Changed outside this editor (HA's code editor, undo): the YAML field shows it, else typing there would bring
      // back the old block. The editor's own changes come back unchanged and leave the field (and its cursor) alone.
      const yaml = this.renderRoot?.querySelector("ha-yaml-editor") as any;
      if (yaml?.setValue) yaml.setValue(options);
      else this.initialOptions = options;
    }
    this.knownOptions = known;
  }

  private get spanChoices(): Choice[] {
    return spanChoices(this.hass, spanValue(this._config.span));
  }

  private get refreshChoices(): Choice[] {
    return refreshChoices(this.hass, refreshValue(this._config.refresh));
  }

  private get formData(): Record<string, unknown> {
    const c = this._config;
    return {
      span: labelOf(this.spanChoices, spanValue(c.span)),
      refresh: labelOf(this.refreshChoices, refreshValue(c.refresh)),
      time_zone: c.time_zone ?? "auto",
      height: c.height,
      tap_action: c.tap_action,
      hold_action: c.hold_action,
    };
  }

  protected override render() {
    if (!this.hass || !this._config) return nothing;
    // Hidden when there is nothing to edit there (a live title).
    const chart = chartSchema(this.titleText !== undefined);
    return html`
      <ha-form
        class="chart"
        ?hidden=${!chart.length}
        .hass=${this.hass}
        .data=${{ title: this.titleText ?? "" }}
        .schema=${chart}
        .computeLabel=${() => localize(this.hass, "editor.title")}
        @value-changed=${this.chartChanged}
      ></ha-form>
      <ha-form
        class="options"
        .hass=${this.hass}
        .data=${this.formData}
        .schema=${optionsSchema(this.hass, this._config)}
        .computeLabel=${(s: { name: string }) => (LABELS[s.name] ? localize(this.hass, LABELS[s.name]) : s.name)}
        .computeHelper=${(s: { name: string }) => (HELPERS[s.name] ? localize(this.hass, HELPERS[s.name]) : undefined)}
        @value-changed=${this.formChanged}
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
    const name = typeof row.entry.name === "string" ? row.entry.name : "";
    const values = dataValues(row.ref, !this.items);
    const data = { entity: row.ref.ha_entity, name, ...(this.items ? {} : { type: kind }), ...(color ? { color } : {}), ...values };
    const entities: string[] = Array.isArray(row.ref.ha_entity) ? row.ref.ha_entity : [row.ref.ha_entity];
    const first = entities[0];
    // Collapsed, the row says what it shows: its name (or the entity's), the entities and how it is drawn.
    const friendly = this.hass.states?.[first]?.attributes?.friendly_name;
    const header = name || (typeof friendly === "string" && entities.length === 1 ? friendly : entities.join(", "));
    const secondary = [header === entities.join(", ") ? "" : entities.join(", "), this.items ? "" : typeName(this.hass, kind)].filter(Boolean).join(" · ");
    return html`<ha-expansion-panel
      class="row"
      outlined
      .expanded=${this.open.has(row.index)}
      .header=${header}
      .secondary=${secondary}
      @expanded-changed=${(ev: CustomEvent) => this.toggled(row.index, ev)}
    >
      ${color ? html`<span slot="leading-icon" class="dot" style="background: ${rgbToHex(color)}"></span>` : nothing}
      <div slot="icons">${this.removeButton(row.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${data}
          .schema=${seriesSchema(this.items, multiple, kindOptions(this.hass, SERIES_KINDS, kind), dataSchema(this.hass, values, first))}
          .computeLabel=${(s: { name: string }) => (SERIES_LABELS[s.name] ? localize(this.hass, SERIES_LABELS[s.name]) : s.name)}
          .computeHelper=${(s: { name: string }) => (s.name === "color" ? otherColor : DATA_HELPERS[s.name] ? localize(this.hass, DATA_HELPERS[s.name]) : undefined)}
          @value-changed=${(ev: CustomEvent) => this.seriesChanged(row, ev)}
        ></ha-form>
        ${color
          ? html`<ha-icon-button class="reset-color" .label=${localize(this.hass, "series.color_reset")} .path=${MDI_CLOSE} @click=${() => this.resetColor(row)}></ha-icon-button>`
          : nothing}
      </div>
    </ha-expansion-panel>`;
  }

  /** Remembers which rows are open, so they stay open while their fields change the config. */
  private toggled(index: number, ev: CustomEvent): void {
    ev.stopPropagation();
    if (ev.detail?.expanded) this.open.add(index);
    else this.open.delete(index);
  }

  private removeButton(index: number) {
    // In the header of a row: removing must not also open or close it.
    return html`<ha-icon-button
      class="remove"
      .label=${localize(this.hass, "series.remove")}
      .path=${MDI_DELETE}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        this.removeRow(index);
      }}
    ></ha-icon-button>`;
  }

  /** Writes the picker values into the series (or the item): the entity into its data reference (other keys stay). */
  private seriesChanged(row: SeriesRow, ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value as { entity?: string | string[]; name?: string; type?: string; color?: number[] } & Record<string, unknown>;
    const shown = dataValues(row.ref!, !this.items);
    const ref = applyDataValues({ ...row.ref, ha_entity: value.entity }, shown, value);
    // One entity left: nothing to combine.
    if (!Array.isArray(value.entity)) delete ref.combine;
    // A color only changes when the picker sent a different one: colors the picker cannot show (var(), EVAL) stay,
    // and so does the spelling of an unchanged one (Dodgerblue does not turn into #1e90ff).
    const before = row.entry.itemStyle?.color;
    const same = value.color && JSON.stringify(hexToRgb(before)) === JSON.stringify(value.color.map(Math.round));
    const color = value.color && !same ? rgbToHex(value.color) : undefined;
    if (this.items) {
      // A name or color goes next to the reference, which cannot hold them: the item becomes {value: reference, …}.
      const bare = isRef(row.entry);
      const own: Record<string, any> = bare ? { value: ref } : { ...row.entry, value: ref };
      if (value.name) own.name = value.name;
      else delete own.name;
      if (color) own.itemStyle = { ...(own.itemStyle ?? {}), color };
      this.setItem(row.index, own);
      return;
    }
    let entry: Record<string, any> = { ...row.entry, data: ref };
    if (color) entry.itemStyle = { ...(entry.itemStyle ?? {}), color };
    if (value.name) entry.name = value.name;
    else delete entry.name;
    if (value.type && value.type !== seriesKind(row.entry)) entry = withKind(entry, value.type);
    this.setRows(this.series.map((s, i) => (i === row.index ? entry : s)));
  }

  /**
   * Back to the default color. Only offered for a color the picker shows: one it cannot show (var(), EVAL) is set in
   * YAML and stays as written.
   */
  private resetColor(row: SeriesRow): void {
    if (!hexToRgb(row.entry.itemStyle?.color)) return;
    const { color: _color, ...itemStyle } = row.entry.itemStyle;
    const entry: Record<string, any> = { ...row.entry, itemStyle };
    if (!Object.keys(itemStyle).length) delete entry.itemStyle;
    if (this.items) this.setItem(row.index, entry);
    else this.setRows(this.series.map((s, i) => (i === row.index ? entry : s)));
  }

  /** Writes one item of a chart of values; an item left with nothing but its reference is the reference again. */
  private setItem(index: number, item: Record<string, any>): void {
    const data = [...this.series[0].data];
    data[index] = Object.keys(item).length === 1 && isRef(item.value) ? item.value : item;
    this.setRows(data);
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
    if (this.items) {
      const data = Array.isArray(this.series[0].data) ? this.series[0].data : [];
      this.open.add(data.length);
      this.setRows([...data, ref]);
      return;
    }
    this.open.add(this.series.length);
    // Drawn like the others when they are all drawn the same way.
    const kind = this.commonKind;
    this.setRows([...this.series, withKind({ data: ref }, kind)]);
  }

  private removeRow(index: number): void {
    const rows = this.items ? [...this.series[0].data] : [...this.series];
    rows.splice(index, 1);
    // The rows below move up, and so does their open state.
    this.open = new Set([...this.open].filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)));
    this.setRows(rows);
  }

  /** The new series list, or the new items of a chart of values. */
  private setRows(rows: unknown[]): void {
    const series = this.items ? [{ ...this.series[0], data: rows }, ...this.series.slice(1)] : rows;
    this.setOptions({ ...(this._config.echarts ?? {}), series });
  }

  /** Changes from the series list also go into the YAML field (which otherwise only takes its first value). */
  private setOptions(options: Record<string, any>): void {
    (this.renderRoot.querySelector("ha-yaml-editor") as any)?.setValue?.(options);
    this.emit({ ...this._config, echarts: options });
  }

  private formChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const value = { ...(ev.detail.value as Record<string, unknown>) };
    value.span = keyOf(this.spanChoices, value.span);
    value.refresh = keyOf(this.refreshChoices, value.refresh);
    const next = { ...this._config };
    for (const key of FORM_KEYS) {
      const v = value[key];
      if (key === "span") {
        // An aligned span with offset or duration stays as it is; start:day is {start: day}.
        if (v === SPAN_YAML) continue;
        if (typeof v === "string" && v.startsWith("start:")) {
          next.span = { start: v.slice(6) };
          continue;
        }
      }
      if (v === undefined || v === "") delete next[key];
      else next[key] = v;
    }
    if (next.span === "24h") delete next.span;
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
    this.knownOptions = JSON.stringify(config.echarts ?? {});
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  static override styles = css`
    .chart[hidden] {
      display: none;
    }
    .chart {
      display: block;
    }
    .label {
      margin: 16px 0 4px;
      color: var(--secondary-text-color);
    }
    .error {
      color: var(--error-color, #db4437);
    }
    .options {
      display: block;
      margin-top: 16px;
    }
    .row {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      margin-bottom: 8px;
    }
    ha-expansion-panel.row {
      display: block;
    }
    .body {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      padding-top: 8px;
    }
    .body ha-form,
    .row .note {
      flex: 1;
    }
    .dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      margin-inline-end: 8px;
    }
    .note {
      padding: 12px 0;
      color: var(--secondary-text-color);
    }
    .reset-color {
      color: var(--secondary-text-color);
    }
    .add {
      display: block;
      margin-bottom: 8px;
    }
  `;
}

if (!customElements.get(`${CARD_TAG}-editor`)) customElements.define(`${CARD_TAG}-editor`, HassEChartsNativeCardEditor);
