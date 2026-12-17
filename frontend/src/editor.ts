// Editor: form for the card options, an entity picker per series, YAML field for the echarts block.

import { css, html, LitElement, nothing } from "lit";
import { CARD_TAG } from "./card";
import { COMBINERS, PERIODS, STATS, defaultFill, resolveSource, validateConfig } from "./config";
import { checkShapes, findRefs, isRef, ITEM_TYPES, seriesType } from "./refs";
import { hasText, localize, type TextKey } from "./localize";
import { parseOption, PasteError } from "./json";
import { deepMerge } from "./merge";
import { formatDuration, parseDuration } from "./time";
import type { HomeAssistant } from "./types";

/**
 * "Draw as" for one time series. Lines with a style of their own (area, step, smooth) are kinds of their own; box
 * plots and candlesticks get the grouping that makes their shape. Stacking is a switch of its own (STACK_KINDS).
 */
const SERIES_KINDS = ["line", "area", "step", "smooth", "bar", "scatter", "custom", "boxplot", "candlestick", "heatmap"];
/** Kinds for a series with values written in YAML: bands, box plots, candlesticks and heatmaps need an entity's data. */
const CUSTOM_KINDS = ["line", "area", "step", "smooth", "bar", "scatter"];
/** Kinds that can be stacked on the other series with the same stack (stacked areas, stacked bars). */
const STACK_KINDS = ["line", "area", "step", "smooth", "bar"];
/** The stack the switch puts a series on. */
const STACK = "total";
/** "Draw as" that turns the whole chart into a chart of values: every row becomes a slice, a needle, a stage. */
const CHART_KINDS = ["pie", "donut", "gauge", "funnel"];
/** The grouping a series kind needs for its shape (one box or candle per day unless set). */
const SHAPE_FUNCS: Record<string, string> = { boxplot: "box", candlestick: "ohlc", custom: "range" };
/** The interval a shape gets when it has none: a band of hours, a box or candle per day. */
const SHAPE_EVERY: Record<string, string> = { boxplot: "1d", candlestick: "1d", custom: "1h" };
/** Palette of ECharts 6: the colors series (and slices) get by position when neither they nor echarts.color set one. */
const ECHARTS_PALETTE = ["#5070dd", "#b6d634", "#505372", "#ff994d", "#0ca8df", "#ffd10a", "#fb628b", "#785db0", "#3fbe95"];
/** A donut: a pie with a hole. */
const DONUT_RADIUS = ["40%", "70%"];
/** Series types that take x values of their own (data.x): the card's check. */
const X_TYPES = ["scatter", "effectScatter", "line"];
/** Kinds the "Draw as" list offers a series with x values. */
const X_KINDS = ["line", "area", "step", "smooth", "scatter"];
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

/** How a series is drawn: its type, or a kind of line (area, step, smooth), donut for a pie with a hole. */
export function seriesKind(entry: Record<string, any>): string {
  const type = entry.type ?? "line";
  // Steps and smooth lines say more than a fill below them: they win over area.
  if (type === "line") return entry.step ? "step" : entry.smooth ? "smooth" : entry.areaStyle ? "area" : "line";
  // A donut has a hole: an inner radius other than 0.
  if (type === "pie" && Array.isArray(entry.radius) && !["0", "0%"].includes(String(entry.radius[0]))) return "donut";
  return type;
}

/**
 * The series drawn as `kind`; other keys stay. What makes the old kind goes (areaStyle, step, smooth, the grouping of
 * a box plot or candlestick), and what makes the new one comes. A stack stays where the new kind can be stacked.
 */
export function withKind(entry: Record<string, any>, kind: string): Record<string, any> {
  const type = ({ area: "line", step: "line", smooth: "line" } as Record<string, string>)[kind] ?? kind;
  const out: Record<string, any> = { ...entry, type };
  for (const [k, key] of [["area", "areaStyle"], ["step", "step"], ["smooth", "smooth"]] as const) {
    if (kind !== k) delete out[key];
  }
  if (!STACK_KINDS.includes(kind)) delete out.stack;
  if (isRef(out.data)) {
    // Days as rows only make a heatmap; x values only scatter points and lines.
    const data = { ...out.data };
    if (type !== "heatmap") delete data.pivot;
    if (!X_TYPES.includes(type)) delete data.x;
    out.data = data;
  }
  if (kind === "area") out.areaStyle ??= {};
  if (kind === "step") out.step ??= "end";
  if (kind === "smooth") out.smooth ??= true;
  const data = out.data;
  if (isRef(data)) {
    const func = data.group?.func;
    if (SHAPE_FUNCS[kind]) out.data = { ...data, group: { ...(data.group ?? {}), every: data.group?.every ?? SHAPE_EVERY[kind], func: SHAPE_FUNCS[kind] } };
    else if (kind === "heatmap") {
      // A row per day, a column per hour (a value function of one number stays).
      const keep = func && func !== "raw" && !SHAPE_GROUP_FUNCS.includes(func);
      out.data = { ...data, pivot: data.pivot ?? "day", group: { every: data.pivot ? data.group?.every ?? "1h" : "1h", func: keep ? func : "avg" } };
    }
    else if (func && SHAPE_GROUP_FUNCS.includes(func)) {
      // Back to one value per point: the shape's grouping goes, its interval stays as an average.
      out.data = { ...data, group: { every: data.group.every, func: "avg" } };
    }
  }
  return out;
}

/**
 * The series turned into a chart of values (`kind`: pie, donut, gauge, funnel): one item per series, with its name
 * and color. Series without a reference (static data) stay as they are.
 */
export function toValueChart(series: Record<string, any>[], kind: string): Record<string, any>[] {
  const items = series.filter((s) => isRef(s?.data)).map((s) => {
    const own: Record<string, any> = {};
    if (s.name !== undefined) own.name = s.name;
    if (s.itemStyle?.color !== undefined) own.itemStyle = { color: s.itemStyle.color };
    // A slice shows one value, not points over time: grouping, time shift, days as rows (heatmap) and pairing with
    // another entity (scatter) go. The rows of a chart of values do not show them, and the card rejects most of them
    // outside a time series.
    const { group: _group, offset: _offset, pivot: _pivot, x: _x, ...ref } = s.data;
    // Changes per hour or day (meters): the slice is their sum over the span, not the last one.
    if (ref.stat === "change" && ref.reduce === undefined) ref.reduce = "sum";
    return Object.keys(own).length ? { value: ref, ...own } : ref;
  });
  const rest = series.filter((s) => !isRef(s?.data));
  return [valueSeries({}, kind, items), ...rest];
}

/** The first series as a chart of values of `kind`: its type and, for a donut, the hole. */
function valueSeries(first: Record<string, any>, kind: string, data: unknown[]): Record<string, any> {
  const out: Record<string, any> = { ...first, type: kind === "donut" ? "pie" : kind, data };
  const outer = Array.isArray(out.radius) ? out.radius[1] : out.radius;
  // A donut gets a hole (keeping an outer radius set in YAML); a pie loses it.
  if (kind === "donut" && seriesKind(out) !== "donut") out.radius = outer === undefined ? DONUT_RADIUS : [DONUT_RADIUS[0], outer];
  else if (kind === "pie" && Array.isArray(out.radius)) {
    if (JSON.stringify(out.radius) === JSON.stringify(DONUT_RADIUS) || outer === undefined) delete out.radius;
    else out.radius = outer;
  }
  if (kind !== "pie" && kind !== "donut") delete out.radius;
  // A gauge's scale means nothing to a pie or funnel.
  if (kind !== "gauge") {
    delete out.min;
    delete out.max;
  }
  return out;
}

/**
 * What only a chart over time uses goes when it becomes a chart of values: its axes, zoom and the tooltip per time
 * (a pie would show an empty grid and a zoom slider across it).
 */
export function withoutAxes(echarts: Record<string, any>): void {
  delete echarts.xAxis;
  delete echarts.yAxis;
  delete echarts.dataZoom;
  // A heatmap's color scale would recolor the slices of a pie.
  delete echarts.visualMap;
  if (echarts.tooltip?.trigger === "axis") {
    const { trigger: _trigger, ...tooltip } = echarts.tooltip;
    if (Object.keys(tooltip).length) echarts.tooltip = tooltip;
    else delete echarts.tooltip;
  }
}

/** The next round number at or above `n` (1, 2, 2.5, 5 times a power of ten): 165 → 200. */
function roundUp(n: number): number {
  const step = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((f) => f * step).find((m) => m >= n)!;
}

/**
 * A gauge's scale for the current states: ECharts' 0–100 fits percentages, other values get the next round number
 * above one and a half times the biggest (110 W → max 200). Values below zero get a start below them the same way
 * (−15 °C → min −25). Empty when 0–100 fits.
 */
export function gaugeScale(states: ({ state: string; attributes?: Record<string, any> } | undefined)[]): { min?: number; max?: number } {
  const known = states.filter((s): s is { state: string; attributes?: Record<string, any> } => s !== undefined);
  if (!known.length || known.every((s) => s.attributes?.unit_of_measurement === "%")) return {};
  const values = known.map((s) => Number(s.state)).filter(Number.isFinite);
  const top = Math.max(0, ...values) * 1.5;
  const bottom = Math.min(0, ...values) * 1.5;
  const scale: { min?: number; max?: number } = {};
  if (bottom < 0) scale.min = -roundUp(-bottom);
  // With a start below zero the end only grows for values above 100 (−15 … 20 °C: −25 … 100).
  if (top > 100) scale.max = roundUp(top);
  // Small values (0.4 kW) would barely move the needle on 0–100.
  else if (bottom === 0 && top > 0 && top < 10) scale.max = roundUp(top);
  return scale;
}

/**
 * A chart of values turned into time series drawn as `kind`: one series per item, with its name and color. Items with
 * a fixed value (no entity) have no history to draw and are left out.
 */
export function toTimeSeries(series: Record<string, any>[], kind: string): Record<string, any>[] {
  const [first, ...rest] = series;
  // A single item (data: {ha_entity}) counts as a list of one, as the rows show it.
  const items: unknown[] = Array.isArray(first?.data) ? first.data : first?.data && typeof first.data === "object" ? [first.data] : [];
  const out = items.filter((item: any) => isRef(item) || isRef(item?.value)).map((item: any) => {
    const ref = isRef(item) ? item : item.value;
    const { reduce: _reduce, ...data } = ref;
    const s: Record<string, any> = { data };
    if (!isRef(item) && item?.name !== undefined) s.name = item.name;
    if (!isRef(item) && item?.itemStyle?.color !== undefined) s.itemStyle = { color: item.itemStyle.color };
    return withKind(s, kind);
  });
  return [...out, ...rest];
}

/**
 * Options of the type dropdown: the kinds of a series, then the kinds of a whole chart (marked as such), and the
 * current one when YAML set something else.
 */
function kindOptions(hass: HomeAssistant, kinds: string[], current: string | undefined, charts = true) {
  const values = [...kinds, ...(charts ? CHART_KINDS : [])];
  if (current && !values.includes(current)) values.push(current);
  const whole = localize(hass, "type.whole_chart");
  return values.map((value) => ({ value, label: CHART_KINDS.includes(value) ? `${typeName(hass, value)} (${whole})` : typeName(hass, value) }));
}

/**
 * The title, when it is plain text (not a live value). Only fields every chart has: ECharts has no chart type of its
 * own (each series has its type, "Draw as"), and what only some charts have (a donut) is left to YAML.
 */
function chartSchema(withTitle: boolean) {
  return withTitle ? [{ name: "title", selector: { text: {} } }] : [];
}

const MDI_DELETE = "M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z";
/** mdiDragHorizontalVariant, the handle of HA's own sortable lists. */
const MDI_DRAG = "M21,11H3V9H21V11M21,13H3V15H21V13Z";

/**
 * Loads HA's ha-sortable: HA defines it only with the editors that use it, among them the entities card's (its rows
 * are sorted by dragging). Without card helpers (older HA, tests) the rows keep their up and down buttons.
 */
async function loadSortable(): Promise<void> {
  try {
    const helpers = await (window as any).loadCardHelpers?.();
    const card = await helpers?.createCardElement?.({ type: "entities", entities: [] });
    await card?.constructor?.getConfigElement?.();
  } catch {
    // No drag and drop: the buttons stay.
  }
}

const MDI_ARROW_UP ="M13,20H11V8L5.5,13.5L4.08,12.08L12,4.16L19.92,12.08L18.5,13.5L13,8V20Z";
const MDI_ARROW_DOWN = "M11,4H13V16L18.5,10.5L19.92,11.92L12,19.84L4.08,11.92L5.5,10.5L11,16V4Z";

/**
 * A row of the list: its entities (one, or several that are combined), then name, how to draw it (time series; a
 * chart of values has one kind above its rows) and color in one line, stacking where the kind can stack, then its data.
 */
function seriesSchema(typeOptions: { value: string; label: string }[] | undefined, stack: boolean, data: Record<string, unknown>[] = [], yamlName = false) {
  // Not required: the field for one more entity would carry the star too; a cleared field keeps the entity.
  const entity = { name: "entity", selector: { entity: { multiple: true } } };
  const name = { name: "name", selector: { text: {} }, ...(yamlName ? { disabled: true } : {}) };
  const color = { name: "color", selector: { color_rgb: {} } };
  const type = typeOptions ? [{ name: "type", selector: { select: { mode: "dropdown", options: typeOptions } } }] : [];
  return [
    entity,
    { type: "grid", name: "", column_min_width: "120px", schema: [name, ...type, color] },
    ...(stack ? [{ name: "stack", selector: { boolean: {} } }] : []),
    ...data,
  ];
}

/**
 * The empty entity field below the rows. An entity selector in ha-form, not ha-entity-picker itself: ha-form loads the
 * picker when it renders (HA defines ha-entity-picker only once something imports it), and the selector schema is
 * the interface HA documents for card editors.
 */
const ADD_SCHEMA = [{ name: "entity", selector: { entity: {} } }];

/** The "Draw as" of a chart of values: one field above its rows, the same choices as a series' (back to time series). */
function chartKindSchema(typeOptions: { value: string; label: string }[]) {
  return [{ name: "type", selector: { select: { mode: "dropdown", options: typeOptions } } }];
}

const SERIES_LABELS: Record<string, TextKey> = {
  entity: "series.entity",
  name: "series.name",
  type: "series.type",
  color: "series.color",
  stack: "series.stack",
  value: "series.value",
  reduce: "data.reduce",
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
const DATA_HELPERS: Record<string, TextKey> = {
  group_every: "data.group_every.helper",
  offset: "data.offset.helper",
  stack: "series.stack.helper",
};
/** What one value of a chart of values shows: the current state, or a value over the card's span. */
const REDUCE_CHOICES = ["last", "avg", "min", "max", "sum"];

/** Data sources the form offers; state and service need `map` (EVAL) and stay YAML. */
const FORM_SOURCES = ["auto", "history", "statistics"];
/**
 * Group intervals to pick; any other duration can be typed. Empty: thinned out to the chart width; raw: every
 * recorded value (group: {func: raw}).
 */
const GROUP_EVERY_CHOICES = ["", "raw", "5m", "15m", "1h", "1d", "1w", "1mo"];
/** Group functions that make the shape of a series type (box plot, candlestick, range band): only the interval is picked. */
const SHAPE_GROUP_FUNCS = ["box", "ohlc", "range"];
/** Group functions that give one number per bucket (the shapes range, ohlc, box need their own series type: YAML). */
const GROUP_FUNC_CHOICES = ["avg", "min", "max", "sum", "first", "last", "median", "delta", "increase", "diff"];
const OFFSET_CHOICES = ["", "-1h", "-1d", "-1w"];
const FILL_CHOICES = ["null", "last", "zero"];

/**
 * The data reference keys of one row as form values. Every chart's references have attribute, combine (several
 * entities) and fill; time series also source, statistics, grouping and offset. Values set in YAML that the lists
 * do not have are shown as they are.
 */
/** Why a paste could not be read, in the HA language (with its line). */
function pasteReason(hass: HomeAssistant, e: unknown): string {
  if (!(e instanceof PasteError)) return String((e as Error)?.message ?? e);
  const reason = localize(hass, `paste.${e.reason}` as TextKey, e.vars);
  return e.line === undefined ? reason : localize(hass, "paste.line", { error: reason, n: e.line });
}

/** A duration as the fields show it: numbers in YAML are milliseconds (3600000 → 1h), so writing them back stays valid. */
const isZero = (value: unknown): boolean => {
  try {
    return (typeof value === "string" || typeof value === "number") && parseDuration(value) === 0;
  } catch {
    return false;
  }
};

const durationText = (value: unknown): string => (typeof value === "number" && Number.isFinite(value) ? formatDuration(value) : String(value));

export function dataValues(own: Record<string, any>, timeSeries: boolean, defaults: Record<string, any> = {}): Record<string, unknown> {
  // What the card uses: the reference's own keys over the card's defaults.
  const ref = { ...defaults, ...own };
  const values: Record<string, unknown> = {
    attribute: ref.attribute ?? "",
    fill: ref.fill === undefined ? defaultFill(resolveSource(ref.source, ref.attribute)) : String(ref.fill),
  };
  if (Array.isArray(ref.ha_entity)) values.combine = ref.combine ?? "sum";
  // A slice, needle or stage: now, or reduced from the span (average, sum over the day…).
  if (!timeSeries) values.reduce = ref.reduce ?? "last";
  // Where the data comes from: for time series, and for values reduced from the span (energy per day from statistics).
  if (timeSeries || values.reduce !== "last") {
    // An attribute is only in the history (the card reads it from there whatever the source says).
    values.source = ref.attribute !== undefined && ref.source !== "state" && ref.source !== "service" ? "history" : ref.source ?? "auto";
    values.period = ref.period ?? "hour";
    values.stat = ref.stat ?? "";
  }
  if (timeSeries) {
    values.group_every = ref.group?.every !== undefined ? durationText(ref.group.every) : ref.group?.func === "raw" ? "raw" : "";
    values.group_func = ref.group?.func ?? "avg";
    // No shift: not set, or set to 0 (which turns off a shift from the card's defaults).
    values.offset = ref.offset === undefined || isZero(ref.offset) ? "" : durationText(ref.offset);
    // Days as rows (heatmap): one column per interval, so it needs one (not shown as a field).
    if (ref.pivot !== undefined) values.pivot = ref.pivot;
  }
  return values;
}

/**
 * Writes the data keys the user changed (before → after) into the reference; unchanged keys stay as written. A value
 * that is the default goes, unless the card's `defaults` set another one: then it is written, or it would not count.
 */
export function applyDataValues(
  ref: Record<string, any>,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  defaults: Record<string, any> = {},
): Record<string, any> {
  const out = { ...ref };
  const changed = (key: string) => key in after && after[key] !== before[key];
  const set = (key: string, value: unknown, unset: unknown[]) => {
    const inherited = defaults[key] !== undefined && defaults[key] !== value;
    if (value === undefined || value === null || (unset.includes(value) && !(inherited && value !== ""))) delete out[key];
    else out[key] = value;
  };
  if (changed("attribute")) set("attribute", after.attribute, ["", null]);
  if (changed("combine")) set("combine", after.combine, ["sum", ""]);
  if (changed("reduce")) {
    set("reduce", after.reduce, ["last", ""]);
    // The current state again: where a span would come from does not count any more.
    if (after.reduce === "last") for (const key of ["source", "period", "stat"]) delete out[key];
  }
  if (changed("source")) {
    set("source", after.source, ["auto", ""]);
    // Period and statistic apply to statistics, also to the older part of automatic.
    if (after.source === "history") {
      delete out.period;
      delete out.stat;
    } else if (after.source !== "statistics" && (out.stat === "change" || out.stat === "sum")) {
      // Automatic shows the states (a meter's reading), its older part from statistics: changes or sums per period
      // there would not fit the recent part.
      delete out.stat;
    }
  }
  // The default depends on the source (last for history, null for statistics), so it is decided with the new source.
  if (changed("fill")) {
    const merged = { ...defaults, ...out };
    set("fill", after.fill, [defaultFill(resolveSource(merged.source, merged.attribute)), ""]);
  }
  if (changed("period")) set("period", after.period, ["hour", ""]);
  if (changed("stat")) set("stat", after.stat, [""]);
  if (changed("offset")) {
    // No shift over a shift from the card's defaults: 0, else the default would apply again.
    if (!after.offset && defaults.offset !== undefined && !isZero(defaults.offset)) out.offset = "0s";
    else set("offset", after.offset, ["", null]);
  }
  if (changed("group_every") || changed("group_func")) {
    const every = after.group_every ? String(after.group_every) : "";
    const func = (after.group_func as string) || "avg";
    // A box plot, candlestick or heatmap needs an interval: a cleared field or "every value" keeps the one it has.
    if (needsInterval(before) && (every === "" || every === "raw")) return out;
    if (every === "raw") out.group = { func: "raw" };
    // From every value to an interval: averaged, unless a shape (box, candle) needs its own function.
    else if (every) out.group = { every, func: func === "raw" ? "avg" : func };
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
function dataSchema(hass: HomeAssistant, values: Record<string, unknown>, entity: string | undefined, defaults: Record<string, any> = {}): Record<string, unknown>[] {
  const select = (values_: string[], current: unknown, label: (v: string) => string, custom = false) => ({
    select: { mode: "dropdown", ...(custom ? { custom_value: true } : {}), options: choices(values_, current, label) },
  });
  const fields: Record<string, unknown>[] = [];
  const more: Record<string, unknown>[] = [{ name: "attribute", selector: entity ? { attribute: { entity_id: entity } } : { text: {} } }];
  if ("combine" in values) {
    fields.push({ name: "combine", selector: select([...COMBINERS], values.combine, (v) => text(hass, `combine.${v}`, v)) });
  }
  if ("reduce" in values) {
    fields.push({ name: "reduce", selector: select(REDUCE_CHOICES, values.reduce, (v) => text(hass, `reduce.${v}`, v)) });
  }
  if ("source" in values) {
    // An attribute is read from the history: no other source to pick (the helper says why).
    const sources = values.attribute ? ["history"] : FORM_SOURCES;
    fields.push({ name: "source", selector: select(sources, values.source, (v) => text(hass, `source.${v}`, v)) });
    // Statistics: all of the data, shown below the source; automatic: only the part older than the history keeps,
    // rarely changed (under More).
    if (values.source === "statistics" || values.source === "auto") {
      const statistics = {
        type: "grid",
        name: "",
        schema: [
          { name: "period", selector: select([...PERIODS], values.period, (v) => text(hass, `period.${v}`, v)) },
          { name: "stat", selector: select(defaults.stat === undefined ? ["", ...STATS] : [...STATS], values.stat, (v) => text(hass, `stat.${v || "auto"}`, v)) },
        ],
      };
      if (values.source === "statistics") fields.push(statistics);
      else more.push(statistics);
    }
  }
  if ("group_every" in values) {
    const durations = durationChoices(hass, values, defaults);
    // Durations can be typed: the form value is the label (see Choice).
    const typed = (list: Choice[]) => ({ select: { mode: "dropdown", custom_value: true, options: asOptions(list) } });
    const group: Record<string, unknown>[] = [{ name: "group_every", selector: typed(durations.group_every) }];
    if (values.group_every && values.group_every !== "raw" && !isShape(values)) {
      group.push({ name: "group_func", selector: select(GROUP_FUNC_CHOICES, values.group_func, (v) => text(hass, `func.${v}`, v)) });
    }
    fields.push({ type: "grid", name: "", schema: group });
    more.push({ name: "offset", selector: typed(durations.offset) });
  }
  more.push({ name: "fill", selector: select(FILL_CHOICES, values.fill, (v) => text(hass, `fill.${v}`, v)) });
  return [...fields, { name: "more", type: "expandable", flatten: true, schema: more }];
}

/** A box plot or candlestick: its grouping function makes the shape, only the interval can be picked. */
const isShape = (values: Record<string, unknown>) => SHAPE_GROUP_FUNCS.includes(String(values.group_func)) && values.group_every !== "";
/** A box plot, candlestick or heatmap: it needs a grouping interval. */
const needsInterval = (values: Record<string, unknown>) => isShape(values) || (values.pivot !== undefined && values.group_every !== "" && values.group_every !== "raw");

/** The choices of the fields that take typed durations (group interval, shift in time), with their labels. */
function durationChoices(hass: HomeAssistant, values: Record<string, unknown>, defaults: Record<string, any> = {}): { group_every: Choice[]; offset: Choice[] } {
  const withCurrent = (keys: string[], current: unknown) => (typeof current === "string" && current !== "" && !keys.includes(current) ? [...keys, current] : keys);
  // A shape needs an interval; a grouping from the card's defaults cannot be turned off (only changed).
  const every = needsInterval(values) ? GROUP_EVERY_CHOICES.filter((v) => v !== "" && v !== "raw") : defaults.group !== undefined ? GROUP_EVERY_CHOICES.filter((v) => v !== "") : GROUP_EVERY_CHOICES;
  const everyLabel = (v: string) => (v === "raw" ? localize(hass, "func.raw") : v ? localize(hass, "group.every", { d: v }) : localize(hass, "group.none"));
  const offsetLabel = (v: string) => (v ? text(hass, `offset.${v}`, v) : localize(hass, "offset.none"));
  return {
    group_every: withCurrent(every, values.group_every).map((key) => ({ key, label: everyLabel(key) })),
    offset: withCurrent(OFFSET_CHOICES, values.offset).map((key) => ({ key, label: offsetLabel(key) })),
  };
}

/** The data values as the form shows them: typed durations as their labels. */
function formValues(hass: HomeAssistant, values: Record<string, unknown>, defaults: Record<string, any> = {}): Record<string, unknown> {
  if (!("group_every" in values)) return values;
  const durations = durationChoices(hass, values, defaults);
  return { ...values, group_every: labelOf(durations.group_every, String(values.group_every)), offset: labelOf(durations.offset, String(values.offset)) };
}

/** The form's values as config values: picked labels back to their keys, typed durations as they are. */
function configValues(hass: HomeAssistant, shown: Record<string, unknown>, value: Record<string, unknown>, defaults: Record<string, any> = {}): Record<string, unknown> {
  if (!("group_every" in shown)) return value;
  const durations = durationChoices(hass, shown, defaults);
  const out = { ...value };
  if ("group_every" in value) out.group_every = keyOf(durations.group_every, value.group_every ?? "");
  if ("offset" in value) out.offset = keyOf(durations.offset, value.offset ?? "");
  return out;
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
  /** The item as written (a plain number for a fixed slice written as 5). */
  raw?: unknown;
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
export const keyOf = (choices: Choice[], value: unknown) => {
  if (typeof value !== "string") return value;
  const picked = choices.find((c) => c.label === value);
  if (picked) return picked.key;
  // A label edited in place ("Last 24h" → "Last 12h"): the duration in it, read with the labels' own wording.
  for (const c of choices) {
    const at = c.label.indexOf(c.key);
    if (!c.key || at < 0) continue;
    const before = c.label.slice(0, at);
    const after = c.label.slice(at + c.key.length);
    if ((before || after) && value.startsWith(before) && value.endsWith(after) && value.length > before.length + after.length) {
      return value.slice(before.length, value.length - after.length).trim();
    }
  }
  return value;
};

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
    _yamlInvalid: { state: true },
    _paste: { state: true },
    _pasteError: { state: true },
  };

  declare hass: HomeAssistant;
  declare _config: Record<string, any>;
  declare _error?: string;
  declare _yamlInvalid?: boolean;
  /** The text field for pasting JSON: open while a string (what is in it), closed when undefined. */
  declare _paste?: string;
  declare _pasteError?: string;

  /** Indexes of the rows that are open; a new row opens, so its fields can be filled in. */
  private open = new Set<number>();
  /** The data of the empty entity field; a new object empties it again after an entity was picked. */
  private addData: { entity?: string } = {};

  /** Whether HA's drag and drop (ha-sortable) is there; HA defines it with the editors that use it. */
  private get sortable(): boolean {
    return customElements.get("ha-sortable") !== undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.sortable) return;
    void loadSortable();
    // Rows get their drag handles once it is defined (the up and down buttons until then).
    void customElements.whenDefined("ha-sortable").then(() => this.requestUpdate());
  }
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
    // One heatmap per chart: a series added to one is a line.
    return kinds.size === 1 && SERIES_KINDS.includes(kind) && kind !== "heatmap" ? kind : "line";
  }

  /** The stack all stacked series share; undefined when none is stacked, or they are on different stacks. */
  private get sharedStack(): string | undefined {
    const stacks = new Set(this.series.filter((s) => s && typeof s === "object" && s.stack !== undefined).map((s) => s.stack));
    const [stack] = stacks;
    return stacks.size === 1 ? stack : undefined;
  }

  /** echarts.title.text when it is plain text (or not set); undefined for a live value ({ha_entity}) or EVAL. */
  private get titleText(): string | undefined {
    const title = this._config.echarts?.title;
    // Several titles (a list): edited in YAML.
    if (Array.isArray(title)) return undefined;
    const text = title?.text;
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

  /** The items of a chart of values; a single item (data: {ha_entity}) counts as a list of one. */
  private get itemList(): any[] {
    const data = this.series[0]?.data;
    if (Array.isArray(data)) return data;
    return data && typeof data === "object" ? [data] : [];
  }

  private get rows(): SeriesRow[] {
    if (this.items) {
      const data = this.itemList;
      // An item is the reference itself, or {value: reference, name, itemStyle, …} once it has a name or color of its own.
      return (Array.isArray(data) ? data : []).map((entry, index) => ({
        index,
        ref: isRef(entry) ? entry : isRef(entry?.value) ? entry.value : undefined,
        entry: entry && typeof entry === "object" ? entry : {},
        raw: entry,
      }));
    }
    return this.series.map((entry, index) => {
      const e = entry && typeof entry === "object" ? entry : {};
      return { index, ref: isRef(e.data) ? e.data : undefined, entry: e };
    });
  }

  setConfig(config: Record<string, any>): void {
    const rowsBefore = this._config ? this.rows.length : undefined;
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
      // The field shows valid options again.
      this._yamlInvalid = false;
      // Rows added or removed there: the open rows (by position) would be other ones now.
      if (rowsBefore !== this.rows.length) this.open = new Set();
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
      <p class="error error-top" role="alert" ?hidden=${!this._error}>${this._error ?? ""}</p>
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
        <p class="label">${localize(this.hass, this.items ? "series.title_items" : "series.title")}</p>
        ${this.items
          ? html`<ha-form
              class="kind"
              .hass=${this.hass}
              .data=${{ type: seriesKind(this.series[0]) }}
              .schema=${chartKindSchema(kindOptions(this.hass, SERIES_KINDS, seriesKind(this.series[0])))}
              .computeLabel=${() => localize(this.hass, "series.type")}
              @value-changed=${this.chartKindChanged}
            ></ha-form>`
          : nothing}
        ${this.renderRows()}
        <ha-form
          class="add"
          .hass=${this.hass}
          .data=${this.addData}
          .schema=${ADD_SCHEMA}
          .computeLabel=${() => localize(this.hass, this.items ? "series.add_item" : "series.add")}
          @value-changed=${this.addPicked}
        ></ha-form>
      </div>
      <p class="label">
        ${localize(this.hass, "echarts.title")}
        (<a href="https://echarts.apache.org/handbook/en/get-started/" target="_blank" rel="noreferrer">${localize(this.hass, "echarts.guide")}</a>,
        <a href="https://echarts.apache.org/en/option.html" target="_blank" rel="noreferrer">${localize(this.hass, "echarts.docs")}</a>).
        ${localize(this.hass, "echarts.hint")}
      </p>
      <div class="paste-area">${this.renderPaste()}</div>
      <ha-yaml-editor .hass=${this.hass} .defaultValue=${this.initialOptions} @value-changed=${this.optionsChanged}></ha-yaml-editor>
      <p class="warning yaml-invalid" ?hidden=${!this._yamlInvalid}>${localize(this.hass, "echarts.invalid")}</p>
      ${this._error ? html`<p class="error">${this._error}</p>` : nothing}
    `;
  }

  /**
   * "Paste from JSON…": a dialog to paste an ECharts option from the docs or examples into (JSON, or the JavaScript
   * object the examples write). It replaces the options, which the YAML field then shows as YAML. A native modal
   * dialog: it stacks over HA's edit dialog and closes with Escape, without depending on HA's own dialog element.
   */
  private renderPaste() {
    return html`<div class="row-actions paste-actions">
        <button type="button" class="text-button paste-json" aria-haspopup="dialog" @click=${this.openPaste}>${localize(this.hass, "echarts.paste")}</button>
      </div>
      <dialog class="paste-dialog" aria-labelledby="paste-title" @close=${this.pasteClosed}>
        <h2 id="paste-title">${localize(this.hass, "echarts.paste_title")}</h2>
        <p class="paste-intro">${localize(this.hass, "echarts.paste_intro")}</p>
        <textarea
          rows="12"
          spellcheck="false"
          .value=${this._paste ?? ""}
          placeholder=${localize(this.hass, "echarts.paste_placeholder")}
          aria-label=${localize(this.hass, "echarts.paste_title")}
          @input=${(ev: Event) => (this._paste = (ev.target as HTMLTextAreaElement).value)}
          @keydown=${(ev: KeyboardEvent) => {
            // Ctrl+Enter (Cmd+Enter): paste, as in other code fields.
            if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) this.applyPaste(this._paste ?? "", "merge");
          }}
        ></textarea>
        <p class="error paste-error" role="alert" ?hidden=${!this._pasteError}>${this._pasteError ?? ""}</p>
        <div class="paste-buttons">
          <button type="button" class="text-button paste-cancel" @click=${this.closePaste}>${localize(this.hass, "echarts.paste_cancel")}</button>
          <span class="paste-spacer"></span>
          <button type="button" class="text-button paste-replace" ?disabled=${!this._paste?.trim()} @click=${() => this.applyPaste(this._paste ?? "", "replace")}>
            ${localize(this.hass, "echarts.paste_replace")}
          </button>
          <button type="button" class="filled-button paste-merge" ?disabled=${!this._paste?.trim()} @click=${() => this.applyPaste(this._paste ?? "", "merge")}>
            ${localize(this.hass, "echarts.paste_merge")}
          </button>
        </div>
      </dialog>`;
  }

  private async openPaste(): Promise<void> {
    this._paste = "";
    this._pasteError = undefined;
    await this.updateComplete;
    const dialog = this.renderRoot.querySelector("dialog.paste-dialog") as HTMLDialogElement | null;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal?.();
    (dialog.querySelector("textarea") as HTMLTextAreaElement | null)?.focus();
  }

  private closePaste(): void {
    (this.renderRoot.querySelector("dialog.paste-dialog") as HTMLDialogElement | null)?.close?.();
    this.pasteClosed();
  }

  /** Closed (also with Escape): nothing pasted stays for the next time. */
  private pasteClosed(): void {
    this._paste = undefined;
    this._pasteError = undefined;
  }

  /** Replaces the options with the pasted ones; a whole card config ({type, echarts, …}) brings its other keys too. */
  private applyPaste(text: string, mode: "merge" | "replace"): void {
    let pasted: Record<string, unknown>;
    try {
      pasted = parseOption(text);
    } catch (e) {
      // The text stays in the field, to be fixed there.
      this._pasteError = localize(this.hass, "echarts.paste_error", { error: pasteReason(this.hass, e) });
      return;
    }
    this.closePaste();
    // Merged: the pasted keys over the options (objects key by key, lists such as series replaced whole); replaced:
    // only what was pasted. A whole card config brings its other keys (span, …) too; the card type stays.
    const echarts = pasted.echarts;
    const isCard = !!echarts && typeof echarts === "object" && !Array.isArray(echarts);
    const { type: _type, ...card } = isCard ? pasted : { echarts: pasted };
    const config = mode === "merge" ? deepMerge(this._config, card) : { ...this._config, ...card };
    // Other series: the open rows (by position) would be other ones now.
    if ("series" in (card.echarts as Record<string, unknown>) || mode === "replace") this.open = new Set();
    (this.renderRoot.querySelector("ha-yaml-editor") as any)?.setValue?.(config.echarts);
    this._yamlInvalid = false;
    this.emit(config);
  }

  /**
   * The rows, in HA's own drag and drop (ha-sortable, as in its entities card editor) by a handle at each row. Where HA
   * has not defined ha-sortable, rows move with up and down buttons instead.
   */
  private renderRows() {
    const rows = this.rows;
    const drag = this.sortable && rows.length > 1;
    // A chart of values shows the items of its first series; others (a line over a gauge) are only in YAML.
    const hidden = this.items
      ? this.series.slice(1).map(
          (s, i) =>
            html`<p class="note">${localize(this.hass, "series.hidden", { n: i + 2, type: typeName(this.hass, s && typeof s === "object" ? seriesKind(s) : "?") })}</p>`,
        )
      : [];
    // The notes go after the rows, outside them (ha-sortable sorts the children of .rows).
    const list = html`<div class="rows">
      ${rows.map(
        (row) =>
          html`<div class="item">
            ${drag
              ? html`<div
                  class="handle"
                  role="button"
                  tabindex="0"
                  title=${localize(this.hass, "series.drag")}
                  aria-label=${localize(this.hass, "series.drag")}
                  @keydown=${(ev: KeyboardEvent) => this.handleKey(row.index, ev)}
                >
                  <ha-svg-icon .path=${MDI_DRAG}></ha-svg-icon>
                </div>`
              : nothing}
            ${this.renderRow(row)}
          </div>`,
      )}
    </div>
    <div class="hidden-series">${hidden}</div>`;
    if (!drag) return list;
    return html`<ha-sortable handle-selector=".handle" draggable-selector=".item" @item-moved=${this.rowMoved}>${list}</ha-sortable>`;
  }

  /** The drag handle by keyboard: arrow up and down move the row, and the handle keeps the focus. */
  private async handleKey(index: number, ev: KeyboardEvent): Promise<void> {
    const delta = ev.key === "ArrowUp" ? -1 : ev.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    ev.preventDefault();
    const to = index + delta;
    if (to < 0 || to >= this.rows.length) return;
    this.moveRow(index, delta);
    await this.updateComplete;
    (this.renderRoot.querySelectorAll(".rows > .item > .handle")[to] as HTMLElement | undefined)?.focus();
  }

  private rowMoved(ev: CustomEvent<{ oldIndex: number; newIndex: number }>): void {
    ev.stopPropagation();
    this.moveRow(ev.detail.oldIndex, ev.detail.newIndex - ev.detail.oldIndex);
  }

  /** The "Draw as" above the rows of a chart of values: another chart of values, or back to time series. */
  private chartKindChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const kind = (ev.detail.value as { type?: string }).type;
    // A chart of values without items (all removed) can change too: only time series need the row.
    const first = this.rows[0];
    if (kind && (first || this.items)) this.changeKind(first, kind);
  }

  private renderRow(row: SeriesRow) {
    if (!row.ref) return this.renderCustomRow(row);
    const current = row.entry.itemStyle?.color;
    const color = hexToRgb(current);
    // A color the picker cannot show (var(), EVAL) is named below it; the picker itself would show black.
    const shown = typeof current === "string" ? current : JSON.stringify(current);
    const otherColor =
      current !== undefined && !color
        ? localize(this.hass, "series.color_other", { value: shown.length > 40 ? `${shown.slice(0, 39)}…` : shown })
        : undefined;
    // A chart of values has one kind for all its rows (pie, gauge, …), chosen above them.
    const kind = seriesKind(row.entry);
    const name = typeof row.entry.name === "string" ? row.entry.name : "";
    // A name the field cannot show (a live value) is set in YAML: the field says so and is not editable.
    const yamlName = row.entry.name !== null && typeof row.entry.name === "object";
    const values = dataValues(row.ref, !this.items, this._config.defaults ?? {});
    const entities: string[] = Array.isArray(row.ref.ha_entity) ? row.ref.ha_entity : [row.ref.ha_entity];
    const stack = !this.items && STACK_KINDS.includes(kind);
    const data = { entity: entities, name, ...(this.items ? {} : { type: kind }), ...(stack ? { stack: row.entry.stack !== undefined } : {}), ...(color ? { color } : {}), ...formValues(this.hass, values, this._config.defaults ?? {}) };
    const helper = (field: string): string | undefined => {
      if (field === "color") return otherColor;
      if (field === "entity") return localize(this.hass, this.items ? "value.entity.helper" : "series.entity.helper");
      if (field === "name" && yamlName) return localize(this.hass, "span.yaml");
      if (field === "source" && values.attribute) return localize(this.hass, "data.source.attribute");
      if (field === "group_every" && values.group_func === "range" && isShape(values)) return localize(this.hass, "data.group_every.range_helper");
      if (field === "group_every" && isShape(values)) return localize(this.hass, "data.group_every.shape_helper");
      if (field === "group_every" && values.pivot) return localize(this.hass, "data.group_every.pivot_helper");
      return DATA_HELPERS[field] ? localize(this.hass, DATA_HELPERS[field]) : undefined;
    };
    // Stacks of their own name (several stacks in one chart) are named.
    const stackName = row.entry.stack !== undefined && row.entry.stack !== STACK ? ` (${String(row.entry.stack)})` : "";
    const first = entities[0];
    // Collapsed, the row says what it shows: its name (or the entity's), the entities and how it is drawn (or reduced).
    const friendly = this.hass.states?.[first]?.attributes?.friendly_name;
    const header = name || (typeof friendly === "string" && entities.length === 1 ? friendly : entities.join(", "));
    const how = this.items
      ? values.reduce !== "last" && typeof values.reduce === "string"
        ? text(this.hass, `reduce.${values.reduce}`, values.reduce)
        : ""
      : [typeName(this.hass, kind), row.entry.stack !== undefined ? localize(this.hass, "series.stacked") + stackName : ""].filter(Boolean).join(", ");
    const secondary = [header === entities.join(", ") ? "" : entities.join(", "), how].filter(Boolean).join(" · ");
    return html`<ha-expansion-panel
      class="row"
      outlined
      .expanded=${this.open.has(row.index)}
      .header=${header}
      .secondary=${secondary}
      @expanded-changed=${(ev: CustomEvent) => this.toggled(row.index, ev)}
    >
      <span slot="leading-icon" class="dot" style="background: ${this.rowColor(row, color)}"></span>
      <div slot="icons">${this.rowButtons(row.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${data}
          .schema=${seriesSchema(this.items ? undefined : kindOptions(this.hass, row.ref.x !== undefined ? X_KINDS : SERIES_KINDS, kind, row.ref.x === undefined), stack, dataSchema(this.hass, values, first, this._config.defaults ?? {}), yamlName)}
          .computeLabel=${(s: { name: string }) => (SERIES_LABELS[s.name] ? localize(this.hass, SERIES_LABELS[s.name]) : s.name)}
          .computeHelper=${(s: { name: string }) => helper(s.name)}
          @value-changed=${(ev: CustomEvent) => this.seriesChanged(row, ev)}
        ></ha-form>
        ${color
          ? html`<div class="row-actions"><button type="button" class="reset-color" @click=${() => this.resetColor(row)}>${localize(this.hass, "series.color_reset")}</button></div>`
          : nothing}
      </div>
    </ha-expansion-panel>`;
  }

  /**
   * A row without an entity of its own: values written in YAML (bars over categories, a fixed pie slice), or a sankey,
   * radar or treemap with its entities deeper in its data. It is a row like the others, with what applies without an
   * entity: name, how it is drawn, color and stacking; a fixed number of a pie slice or gauge needle too.
   */
  private renderCustomRow(row: SeriesRow) {
    const entry = row.entry;
    // A sankey, radar or treemap: entities in YAML; drawn as another kind it would lose its shape.
    const deep = !this.items && JSON.stringify(entry).includes('"ha_entity"');
    const kind = this.items ? undefined : seriesKind(entry);
    const current = entry.itemStyle?.color;
    const color = hexToRgb(current);
    const yamlName = entry.name !== null && typeof entry.name === "object";
    const name = typeof entry.name === "string" ? entry.name : "";
    // A fixed number of a slice or needle (5, or {value: 5, name}): a field of its own.
    const number = this.items ? (typeof row.raw === "number" ? row.raw : typeof entry.value === "number" ? entry.value : undefined) : undefined;
    const kinds = kind === undefined || deep ? undefined : kindOptions(this.hass, CUSTOM_KINDS, kind, false);
    const stack = kind !== undefined && !deep && STACK_KINDS.includes(kind);
    const schema = [
      { type: "grid", name: "", column_min_width: "120px", schema: [{ name: "name", selector: { text: {} }, ...(yamlName ? { disabled: true } : {}) }, ...(kinds ? [{ name: "type", selector: { select: { mode: "dropdown", options: kinds } } }] : []), { name: "color", selector: { color_rgb: {} } }] },
      ...(stack ? [{ name: "stack", selector: { boolean: {} } }] : []),
      ...(number !== undefined ? [{ name: "value", selector: { number: { mode: "box", step: "any" } } }] : []),
    ];
    const data = { name, ...(kinds ? { type: kind } : {}), ...(stack ? { stack: entry.stack !== undefined } : {}), ...(color ? { color } : {}), ...(number !== undefined ? { value: number } : {}) };
    const what = deep ? localize(this.hass, "series.custom_deep") : localize(this.hass, "series.custom");
    const header = name || (deep && kind ? typeName(this.hass, kind) : what);
    const stackName = entry.stack !== undefined && entry.stack !== STACK ? ` (${String(entry.stack)})` : "";
    const how = kind ? [typeName(this.hass, kind), entry.stack !== undefined ? localize(this.hass, "series.stacked") + stackName : ""].filter(Boolean).join(", ") : "";
    const secondary = [header === what ? "" : what, how].filter(Boolean).join(" · ");
    const note = number !== undefined ? "" : localize(this.hass, deep ? "series.custom_deep_note" : this.items ? "value.custom_note" : "series.custom_note");
    return html`<ha-expansion-panel
      class="row custom"
      outlined
      .expanded=${this.open.has(row.index)}
      .header=${header}
      .secondary=${secondary}
      @expanded-changed=${(ev: CustomEvent) => this.toggled(row.index, ev)}
    >
      <span slot="leading-icon" class="dot" style="background: ${this.rowColor(row, color)}"></span>
      <div slot="icons">${this.rowButtons(row.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${data}
          .schema=${schema}
          .computeLabel=${(s: { name: string }) => (SERIES_LABELS[s.name] ? localize(this.hass, SERIES_LABELS[s.name]) : s.name)}
          .computeHelper=${(s: { name: string }) => (s.name === "name" && yamlName ? localize(this.hass, "span.yaml") : s.name === "stack" ? localize(this.hass, "series.stack.helper") : undefined)}
          @value-changed=${(ev: CustomEvent) => this.customChanged(row, ev)}
        ></ha-form>
        <p class="note custom-note" ?hidden=${!note}>${note}</p>
      </div>
    </ha-expansion-panel>`;
  }

  /** Writes the fields of a row without an entity: name, kind, color, stacking, a fixed number. */
  private customChanged(row: SeriesRow, ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value as { name?: string; type?: string; color?: number[]; stack?: boolean; value?: number };
    const entry = row.entry;
    const nameChanged = !(entry.name !== null && typeof entry.name === "object") && "name" in value && (value.name ?? "") !== (typeof entry.name === "string" ? entry.name : "");
    const same = value.color && JSON.stringify(hexToRgb(entry.itemStyle?.color)) === JSON.stringify(value.color.map(Math.round));
    const color = value.color && !same ? rgbToHex(value.color) : undefined;
    // A bare number (a slice written as 5) becomes {value: 5, …} once it has a name or color.
    let out: Record<string, any> = typeof row.raw === "number" ? { value: row.raw } : { ...entry };
    if (nameChanged && value.name) out.name = value.name;
    else if (nameChanged) delete out.name;
    if (color) out.itemStyle = { ...(out.itemStyle ?? {}), color };
    if (this.items) {
      if (typeof value.value === "number" && Number.isFinite(value.value)) out.value = value.value;
      // Still only a number: it stays a plain number.
      this.setItem(row.index, Object.keys(out).length === 1 && typeof out.value === "number" ? out.value : out);
      return;
    }
    if (value.type && value.type !== seriesKind(entry)) out = withKind(out, value.type);
    if ("stack" in value && Boolean(value.stack) !== (entry.stack !== undefined)) {
      if (value.stack) out.stack = this.sharedStack ?? STACK;
      else delete out.stack;
    }
    this.setRows(this.series.map((s, i) => (i === row.index ? out : s)));
  }

  /**
   * The color a row is drawn in, for the dot in its header: its own (also var() or a name, which CSS can show), else
   * the palette color ECharts gives it by position (echarts.color, or ECharts' own).
   */
  private rowColor(row: SeriesRow, picked: number[] | undefined): string {
    if (picked) return rgbToHex(picked);
    const own = row.entry.itemStyle?.color ?? row.entry.color;
    if (typeof own === "string" && !own.startsWith("EVAL:")) return own;
    const set = this._config.echarts?.color;
    const palette = Array.isArray(set) && set.length && set.every((c) => typeof c === "string") ? (set as string[]) : ECHARTS_PALETTE;
    return palette[row.index % palette.length];
  }

  /** Remembers which rows are open, so they stay open while their fields change the config. */
  private toggled(index: number, ev: CustomEvent): void {
    // "More" inside the row is a panel too: its event is not the row's.
    if (ev.target !== ev.currentTarget) return;
    ev.stopPropagation();
    if (ev.detail?.expanded) this.open.add(index);
    else this.open.delete(index);
  }

  /**
   * Move up, move down and remove, in the header of a row. The order is the legend's, the drawing order (the last on
   * top), the palette colors and the order of pie slices. A click must not also open or close the row.
   */
  private rowButtons(index: number) {
    const count = this.rows.length;
    const button = (cls: string, label: TextKey, path: string, action: () => void, disabled = false) =>
      html`<ha-icon-button
        class=${cls}
        .label=${localize(this.hass, label)}
        .path=${path}
        .disabled=${disabled}
        @click=${(ev: Event) => {
          ev.stopPropagation();
          action();
        }}
        @keydown=${(ev: KeyboardEvent) => {
          // Enter and space on the button are its click, not the panel's open/close.
          if (ev.key === "Enter" || ev.key === " ") ev.stopPropagation();
        }}
      ></ha-icon-button>`;
    // With HA's drag and drop the handle moves rows; the buttons are for where HA has not loaded it.
    const buttons = count > 1 && !this.sortable
      ? [
          button("up", "series.up", MDI_ARROW_UP, () => this.moveRow(index, -1), index === 0),
          button("down", "series.down", MDI_ARROW_DOWN, () => this.moveRow(index, 1), index === count - 1),
        ]
      : [];
    buttons.push(button("remove", this.items ? "series.remove_item" : "series.remove", MDI_DELETE, () => this.removeRow(index)));
    return buttons;
  }

  /** Moves a row by `delta` places (the rows between shift by one); open rows stay open where they went. */
  private moveRow(index: number, delta: number): void {
    const rows = this.items ? [...this.itemList] : [...this.series];
    const to = index + delta;
    if (delta === 0 || to < 0 || to >= rows.length) return;
    rows.splice(to, 0, ...rows.splice(index, 1));
    const moved = (i: number) => (i === index ? to : delta > 0 && i > index && i <= to ? i - 1 : delta < 0 && i >= to && i < index ? i + 1 : i);
    this.open = new Set([...this.open].map(moved));
    this.setRows(rows);
  }

  /** Writes the picker values into the series (or the item): the entity into its data reference (other keys stay). */
  private seriesChanged(row: SeriesRow, ev: CustomEvent): void {
    ev.stopPropagation();
    const value = ev.detail.value as { entity?: string | string[]; name?: string; type?: string; color?: number[] } & Record<string, unknown>;
    if (!this.items && value.type && this.changeKind(row, value.type)) return;
    const defaults = this._config.defaults ?? {};
    const shown = dataValues(row.ref!, !this.items, defaults);
    // The picker takes several entities (combined); one stays a plain entity. A cleared field keeps the entity:
    // without one the row could only be edited in YAML (remove it instead).
    const picked = [value.entity ?? []].flat().filter((e): e is string => typeof e === "string" && e !== "");
    const entity = !picked.length ? row.ref!.ha_entity : picked.length === 1 ? picked[0] : picked;
    const ref = applyDataValues({ ...row.ref, ha_entity: entity }, shown, configValues(this.hass, shown, value, defaults), defaults);
    // The name only changes when its field did: a name the field cannot show (a live value) stays.
    const oldName = typeof row.entry.name === "string" ? row.entry.name : "";
    const nameChanged = !(row.entry.name !== null && typeof row.entry.name === "object") && "name" in value && (value.name ?? "") !== oldName;
    // One entity left: nothing to combine. A difference needs exactly two.
    if (!Array.isArray(entity)) delete ref.combine;
    else if (ref.combine === "diff" && entity.length !== 2) delete ref.combine;
    // A color only changes when the picker sent a different one: colors the picker cannot show (var(), EVAL) stay,
    // and so does the spelling of an unchanged one (Dodgerblue does not turn into #1e90ff).
    const before = row.entry.itemStyle?.color;
    const same = value.color && JSON.stringify(hexToRgb(before)) === JSON.stringify(value.color.map(Math.round));
    const color = value.color && !same ? rgbToHex(value.color) : undefined;
    if (this.items) {
      // A name or color goes next to the reference, which cannot hold them: the item becomes {value: reference, …}.
      const bare = isRef(row.entry);
      const own: Record<string, any> = bare ? { value: ref } : { ...row.entry, value: ref };
      if (nameChanged && value.name) own.name = value.name;
      else if (nameChanged) delete own.name;
      if (color) own.itemStyle = { ...(own.itemStyle ?? {}), color };
      this.setItem(row.index, own);
      return;
    }
    let entry: Record<string, any> = { ...row.entry, data: ref };
    if (color) entry.itemStyle = { ...(entry.itemStyle ?? {}), color };
    if (nameChanged && value.name) entry.name = value.name;
    else if (nameChanged) delete entry.name;
    const oldKind = seriesKind(row.entry);
    if (value.type && value.type !== oldKind) entry = withKind(entry, value.type);
    // A heatmap has axes of its own (days and hours as categories): axes set for a time axis would not fit it, and
    // its axes and color scale would not fit a chart over time.
    const axesGo = value.type !== undefined && value.type !== oldKind && (value.type === "heatmap" || oldKind === "heatmap");
    // Stacking on: the stack of the other stacked series (stacked bars, stacked areas); off: on its own.
    if ("stack" in value && Boolean(value.stack) !== (row.entry.stack !== undefined)) {
      if (value.stack) entry.stack = this.sharedStack ?? STACK;
      else delete entry.stack;
    }
    const series = this.series.map((s, i) => (i === row.index ? entry : s));
    if (axesGo) {
      const echarts: Record<string, any> = { ...(this._config.echarts ?? {}), series };
      withoutAxes(echarts);
      this.setOptions(echarts);
    } else this.setRows(series);
  }

  /**
   * A new "Draw as" that changes the whole chart: to a chart of values (every series becomes an item), between
   * charts of values, or back to time series (every item becomes a series). False for a change of one series.
   */
  private changeKind(row: SeriesRow | undefined, kind: string): boolean {
    const toValues = CHART_KINDS.includes(kind);
    if (!this.items && !toValues) return false;
    const current = this.items ? seriesKind(this.series[0]) : seriesKind(row!.entry);
    if (kind === current) return false;
    let series: Record<string, any>[];
    if (this.items && toValues) series = [valueSeries(this.series[0], kind, this.itemList), ...this.series.slice(1)];
    else if (this.items) series = toTimeSeries(this.series, kind);
    else series = toValueChart(this.series, kind);
    const echarts: Record<string, any> = { ...(this._config.echarts ?? {}), series };
    if (!this.items) withoutAxes(echarts);
    if (kind === "gauge" && series[0].max === undefined && series[0].min === undefined) {
      // Only needles that show the current state: a sum or average over the span can be far bigger than it.
      const refs = (series[0].data as unknown[])
        .map((item: any) => (isRef(item) ? item : item?.value))
        .filter(isRef)
        .filter((r) => (r.reduce ?? "last") === "last");
      const states = refs.flatMap((r) => {
        // An attribute's value, without the entity's unit (which is the state's).
        const attribute = r.attribute ?? this._config.defaults?.attribute;
        const own = [r.ha_entity].flat().map((e: string) => {
          const state = this.hass?.states?.[e];
          return attribute === undefined || !state ? state : { state: String(state.attributes?.[attribute]), attributes: {} };
        });
        // A sum of several entities: the needle shows the sum, so the scale is for that.
        if (!Array.isArray(r.ha_entity) || (r.combine ?? "sum") !== "sum") return own;
        const sum = own.reduce((total, s) => total + Number(s?.state), 0);
        return Number.isFinite(sum) ? [{ state: String(sum), attributes: own[0]?.attributes }] : [];
      });
      const scale = gaugeScale(states);
      series[0] = { ...series[0], ...scale };
    }
    this.setOptions(echarts);
    return true;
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
  private setItem(index: number, item: unknown): void {
    const data = [...this.itemList];
    const own = item as Record<string, any>;
    data[index] = own && typeof own === "object" && Object.keys(own).length === 1 && isRef(own.value) ? own.value : item;
    this.setRows(data);
  }

  /** Like HA's own editors: picking an entity in the empty field below the list adds a series for it. */
  private addPicked(ev: CustomEvent): void {
    ev.stopPropagation();
    const entity = ev.detail?.value?.entity;
    if (typeof entity !== "string" || !entity) return;
    this.addData = {};
    this.requestUpdate();
    this.addRow(entity);
  }

  private addRow(entity: string): void {
    const ref = { ha_entity: entity };
    if (this.items) {
      const data = this.itemList;
      this.open.add(data.length);
      this.setRows([...data, ref]);
      return;
    }
    this.open.add(this.series.length);
    // Drawn like the others when they are all drawn the same way.
    const kind = this.commonKind;
    // x/y pairs: a new series pairs with the x values the others use.
    const x = this.series.find((s) => isRef(s?.data) && s.data.x !== undefined)?.data.x;
    const added = withKind({ data: x !== undefined ? { ...ref, x } : ref }, x !== undefined && !X_TYPES.includes(kind) ? "scatter" : kind);
    // Into the stack when all the others are stacked on one (stacked bars stay stacked bars).
    const stackable = this.series.filter((s) => s && typeof s === "object" && STACK_KINDS.includes(seriesKind(s)));
    const stack = stackable.every((s) => s.stack !== undefined) ? this.sharedStack : undefined;
    if (stack !== undefined && STACK_KINDS.includes(kind)) added.stack = stack;
    this.setRows([...this.series, added]);
  }

  private removeRow(index: number): void {
    const rows = this.items ? [...this.itemList] : [...this.series];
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
    this._yamlInvalid = false;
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
    // Half-typed YAML: nothing to apply yet. The form still works, so the field warns that its changes replace it.
    this._yamlInvalid = ev.detail.isValid === false;
    if (this._yamlInvalid) return;
    this.emit({ ...this._config, echarts: ev.detail.value ?? {} });
  }

  private emit(config: Record<string, any>): void {
    try {
      const valid = validateConfig(config);
      // The references too, as the card checks them: else only the preview would say what is wrong.
      checkShapes(valid.echarts, findRefs(valid.echarts, valid.defaults));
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
    /* Right where the editor opens: the message also stays below the YAML field it often comes from. */
    .error-top {
      margin: 0 0 8px;
    }
    .error-top[hidden],
    .warning[hidden] {
      display: none;
    }
    .warning {
      color: var(--warning-color, #ffa600);
      margin: 4px 0 0;
    }
    .item {
      display: flex;
      align-items: flex-start;
      gap: 4px;
    }
    .item > .row {
      flex: 1;
      min-width: 0;
    }
    /* Like the handles of HA's own sortable lists. */
    .handle {
      cursor: move;
      padding: 12px 4px 0 0;
      color: var(--secondary-text-color);
      user-select: none;
      touch-action: none;
      border-radius: 4px;
    }
    .handle:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .kind {
      display: block;
      margin-bottom: 8px;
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
      padding-top: 8px;
    }
    .body ha-form {
      display: block;
      min-width: 0;
    }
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
    /* Under the fields, on the side of the color field: a text button says what it resets. */
    .row-actions {
      display: flex;
      justify-content: flex-end;
    }
    .paste-actions {
      margin-top: -4px;
    }
    .paste-dialog {
      width: min(640px, calc(100vw - 32px));
      max-height: calc(100vh - 32px);
      box-sizing: border-box;
      padding: 24px;
      border: none;
      border-radius: var(--ha-dialog-border-radius, 24px);
      background: var(--mdc-theme-surface, var(--card-background-color, #fff));
      color: var(--primary-text-color);
      box-shadow: var(--ha-card-box-shadow, 0 8px 32px rgba(0, 0, 0, 0.3));
    }
    .paste-dialog::backdrop {
      background: rgba(0, 0, 0, 0.32);
    }
    .paste-dialog h2 {
      margin: 0 0 8px;
      font-size: 22px;
      font-weight: 400;
    }
    .paste-intro {
      margin: 0 0 16px;
      color: var(--secondary-text-color);
    }
    .paste-buttons {
      display: flex;
      gap: 8px;
      margin-top: 16px;
    }
    .paste-spacer {
      flex: 1;
    }
    .text-button:disabled {
      opacity: 0.38;
      cursor: default;
    }
    .filled-button {
      border: none;
      border-radius: 20px;
      padding: 8px 20px;
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      background: var(--primary-color);
      color: var(--text-primary-color, #fff);
      cursor: pointer;
    }
    .filled-button:disabled {
      opacity: 0.38;
      cursor: default;
    }
    .filled-button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .paste-dialog textarea {
      box-sizing: border-box;
      width: 100%;
      font-family: var(--code-font-family, monospace);
      font-size: 13px;
      padding: 8px;
      border: 1px solid var(--divider-color);
      border-radius: 4px;
      background: var(--card-background-color, transparent);
      color: var(--primary-text-color);
      resize: vertical;
    }
    .paste-error[hidden] {
      display: none;
    }
    .reset-color,
    .text-button {
      background: none;
      border: none;
      border-radius: 4px;
      padding: 6px 8px;
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      color: var(--primary-color);
      cursor: pointer;
    }
    .reset-color:hover,
    .reset-color:focus-visible,
    .text-button:hover,
    .text-button:focus-visible {
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.08);
      outline: none;
    }
    .add {
      display: block;
      margin-bottom: 8px;
    }
  `;
}

if (!customElements.get(`${CARD_TAG}-editor`)) customElements.define(`${CARD_TAG}-editor`, HassEChartsNativeCardEditor);
