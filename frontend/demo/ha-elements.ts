// Stand-ins for the Home Assistant frontend elements the card editor uses: ha-form (with the selectors the editor
// needs), ha-entity-picker, ha-expansion-panel, ha-icon-button, ha-svg-icon, ha-sortable and ha-yaml-editor. They look and behave like HA's own,
// so the real editor (src/editor.ts) runs unchanged in the demo.

import { css, html, LitElement, nothing, type CSSResultGroup, type PropertyValues, type TemplateResult } from "lit";
import { EditorView, basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { indentWithTab } from "@codemirror/commands";
import { keymap } from "@codemirror/view";
import { yaml as yamlLanguage } from "@codemirror/lang-yaml";
import { tags } from "@lezer/highlight";
import { parse, stringify } from "yaml";
import {
  mdiChevronDown,
  mdiClose,
  mdiEye,
  mdiFlash,
  mdiLightningBolt,
  mdiMagnify,
  mdiMenuDown,
  mdiRayVertex,
  mdiThermometer,
  mdiThermostat,
  mdiWaterPercent,
  mdiWeatherSunny,
  mdiWindowClosed,
  mdiWindowOpen,
  mdiToggleSwitchOutline,
  mdiCurrencyEur,
  mdiGauge,
  mdiChip,
  mdiSolarPower,
} from "@mdi/js";
import type { HassEntity, HomeAssistant } from "../src/types";

export const icon = (path: string, size = 24): TemplateResult =>
  html`<svg class="icon" viewBox="0 0 24 24" width=${size} height=${size} aria-hidden="true" fill="currentColor"><path d=${path}></path></svg>`;

/** The icon HA shows for an entity: from its device class, else from its domain. */
export function entityIcon(s: HassEntity | undefined): string {
  if (!s) return mdiEye;
  const [domain] = s.entity_id.split(".");
  const dc = s.attributes.device_class;
  if (domain === "binary_sensor") return dc === "window" ? (s.state === "on" ? mdiWindowOpen : mdiWindowClosed) : mdiToggleSwitchOutline;
  if (domain === "climate") return mdiThermostat;
  if (domain === "weather") return mdiWeatherSunny;
  if (domain === "input_number") return mdiRayVertex;
  if (dc === "temperature" || s.attributes.unit_of_measurement === "°C") return mdiThermometer;
  if (dc === "power" || s.attributes.unit_of_measurement === "W") return s.entity_id.includes("pv") ? mdiSolarPower : mdiFlash;
  if (dc === "energy" || s.attributes.unit_of_measurement === "kWh") return mdiLightningBolt;
  if (s.attributes.unit_of_measurement === "%") return s.entity_id.includes("cpu") ? mdiChip : s.entity_id.includes("humid") ? mdiWaterPercent : mdiGauge;
  if (String(s.attributes.unit_of_measurement ?? "").includes("€")) return mdiCurrencyEur;
  return mdiEye;
}

const fire = (el: HTMLElement, type: string, detail: unknown) =>
  el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

const de = (hass: HomeAssistant | undefined) => hass?.language === "de";

/** HA's filled text field (mwc/md3 look): grey fill, underline, floating label. */
const fieldStyles = css`
  :host {
    display: block;
  }
  .field {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 56px;
    background: var(--input-fill-color);
    border-radius: 4px 4px 0 0;
    box-shadow: inset 0 -1px 0 var(--input-idle-line-color);
    box-sizing: border-box;
    cursor: text;
    transition: background 0.15s, box-shadow 0.15s;
  }
  .field:hover {
    background: var(--input-hover-fill-color);
    box-shadow: inset 0 -1px 0 var(--input-hover-line-color);
  }
  .field.focused,
  .field:focus-within {
    box-shadow: inset 0 -2px 0 var(--primary-color);
  }
  .flabel {
    position: absolute;
    left: 16px;
    right: 44px;
    top: 18px;
    font-size: 16px;
    color: var(--secondary-text-color);
    pointer-events: none;
    transition: top 0.15s, font-size 0.15s, color 0.15s;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .field.lead .flabel {
    left: 52px;
  }
  .field.has-value .flabel,
  .field.focused .flabel,
  .field:focus-within .flabel {
    top: 7px;
    font-size: 12px;
  }
  .field.focused .flabel,
  .field:focus-within .flabel {
    color: var(--primary-color);
  }
  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: none;
    font: inherit;
    font-size: 16px;
    color: var(--primary-text-color);
    padding: 22px 16px 6px;
    height: 56px;
    box-sizing: border-box;
  }
  input[type="number"]::-webkit-inner-spin-button {
    opacity: 0.5;
  }
  .value {
    flex: 1;
    min-width: 0;
    padding: 22px 16px 6px;
    font-size: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--primary-text-color);
  }
  .suffix {
    color: var(--secondary-text-color);
    padding: 14px 12px 0 0;
  }
  .trail {
    color: var(--secondary-text-color);
    display: flex;
    align-items: center;
    padding-right: 8px;
    gap: 2px;
  }
  .trail button {
    border: 0;
    background: none;
    color: inherit;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    cursor: pointer;
    padding: 0;
  }
  .trail button:hover {
    background: rgba(var(--rgb-primary-text-color), 0.08);
  }
  .arrow {
    transition: transform 0.15s;
  }
  .open .arrow {
    transform: rotate(180deg);
  }
  .helper {
    font-size: 12px;
    line-height: 16px;
    color: var(--secondary-text-color);
    padding: 4px 16px 0;
  }
  .menu {
    position: fixed;
    z-index: 1000;
    max-height: 320px;
    overflow: auto;
    background: var(--card-background-color);
    color: var(--primary-text-color);
    border-radius: 8px;
    box-shadow: 0 5px 5px -3px rgba(0, 0, 0, 0.2), 0 8px 10px 1px rgba(0, 0, 0, 0.14), 0 3px 14px 2px rgba(0, 0, 0, 0.12);
    padding: 8px 0;
    box-sizing: border-box;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 48px;
    padding: 6px 16px;
    box-sizing: border-box;
    cursor: pointer;
    font-size: 16px;
  }
  .item.active {
    background: rgba(var(--rgb-primary-text-color), 0.06);
  }
  .item.selected {
    color: var(--primary-color);
    background: rgba(var(--rgb-primary-color), 0.12);
  }
  .item .two {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .item .two span,
  .item .one {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .item .sec {
    font-size: 14px;
    color: var(--secondary-text-color);
  }
  .item .state {
    font-size: 14px;
    color: var(--secondary-text-color);
    white-space: nowrap;
  }
  .empty {
    padding: 12px 16px;
    color: var(--secondary-text-color);
  }
  .icon {
    flex: none;
  }
  .lead-icon {
    position: absolute;
    left: 16px;
    top: 16px;
    color: var(--state-icon-color);
    display: flex;
  }
`;

/** A field with a popup list under it: places the list at the field and closes it on a click elsewhere. */
abstract class PopupField extends LitElement {
  static override properties = { _open: { state: true }, _active: { state: true } };
  declare _open: boolean;
  declare _active: number;
  private raf = 0;

  constructor() {
    super();
    this._open = false;
    this._active = -1;
  }

  private outside = (e: Event) => {
    if (this._open && !e.composedPath().includes(this)) this.close();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("pointerdown", this.outside, true);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("pointerdown", this.outside, true);
    cancelAnimationFrame(this.raf);
  }

  protected openMenu(): void {
    if (this._open) return;
    this._open = true;
    this._active = -1;
    const follow = () => {
      this.place();
      if (this._open) this.raf = requestAnimationFrame(follow);
    };
    this.updateComplete.then(follow);
  }

  protected close(): void {
    this._open = false;
    cancelAnimationFrame(this.raf);
  }

  /** The list follows the field (the dialog scrolls) and opens upwards when there is no room below. */
  private place(): void {
    const field = this.renderRoot.querySelector(".field") as HTMLElement | null;
    const menu = this.renderRoot.querySelector(".menu") as HTMLElement | null;
    if (!field || !menu) return;
    const r = field.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const height = Math.min(menu.scrollHeight, 320);
    menu.style.left = `${r.left}px`;
    menu.style.width = `${Math.max(r.width, 200)}px`;
    if (below < height && r.top > below) {
      menu.style.top = "";
      menu.style.bottom = `${window.innerHeight - r.top}px`;
      menu.style.maxHeight = `${Math.min(320, r.top - 8)}px`;
    } else {
      menu.style.bottom = "";
      menu.style.top = `${r.bottom}px`;
      menu.style.maxHeight = `${Math.max(120, Math.min(320, below))}px`;
    }
  }

  /** Arrow keys, Enter and Escape on the list; `count` items, `pick(i)` takes one. */
  protected keys(e: KeyboardEvent, count: number, pick: (i: number) => void): void {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!this._open) this.openMenu();
      const step = e.key === "ArrowDown" ? 1 : -1;
      this._active = count ? (this._active + step + count) % count : -1;
      this.updateComplete.then(() => this.renderRoot.querySelector(".item.active")?.scrollIntoView({ block: "nearest" }));
    } else if (e.key === "Enter") {
      if (this._open && this._active >= 0 && this._active < count) {
        e.preventDefault();
        pick(this._active);
      }
    } else if (e.key === "Escape" && this._open) {
      e.stopPropagation();
      this.close();
    }
  }

  static override styles: CSSResultGroup = fieldStyles;
}

export interface SelectOption {
  value: string;
  label: string;
}

/** ha-select / ha-combo-box: a dropdown, or with `custom` a field that also takes typed values. */
class DemoSelect extends PopupField {
  static override properties = {
    ...PopupField.properties,
    label: {},
    value: {},
    options: { attribute: false },
    custom: { type: Boolean },
    helper: {},
    _typed: { state: true },
  };
  declare label: string;
  declare value: string | undefined;
  declare options: SelectOption[];
  declare custom: boolean;
  declare helper?: string;
  /** Text typed into a custom field and not taken yet; undefined while nothing is typed. */
  declare _typed?: string;

  private get display(): string {
    if (this.value === undefined || this.value === null) return "";
    return this.options?.find((o) => o.value === this.value)?.label ?? String(this.value);
  }

  private get shown(): SelectOption[] {
    const filter = this._typed?.trim().toLowerCase();
    const options = this.options ?? [];
    return filter ? options.filter((o) => o.label.toLowerCase().includes(filter) || o.value.toLowerCase().includes(filter)) : options;
  }

  private pick(o: SelectOption): void {
    this._typed = undefined;
    this.close();
    if (o.value !== this.value) fire(this, "change-value", { value: o.value });
  }

  /** A typed value: the option with that label, else the text as it is. */
  private commitTyped(): void {
    if (this._typed === undefined) return;
    const text = this._typed.trim();
    this._typed = undefined;
    const match = this.options?.find((o) => o.label.toLowerCase() === text.toLowerCase());
    const value = match ? match.value : text;
    if (value !== this.value) fire(this, "change-value", { value });
  }

  protected override render() {
    const display = this.display;
    const items = this.shown;
    const hasValue = display !== "" || this._typed !== undefined;
    return html`
      <div
        class="field ${hasValue ? "has-value" : ""} ${this._open ? "open focused" : ""}"
        style=${this.custom ? "" : "cursor:pointer"}
        tabindex=${this.custom ? "-1" : "0"}
        @click=${() => {
          if (this.custom) this.renderRoot.querySelector("input")?.focus();
          if (this._open && !this.custom) this.close();
          else this.openMenu();
        }}
        @keydown=${(e: KeyboardEvent) => {
          if (!this.custom && (e.key === " " || (e.key === "Enter" && !this._open))) {
            e.preventDefault();
            this.openMenu();
            return;
          }
          this.keys(e, items.length, (i) => this.pick(items[i]));
        }}
      >
        <span class="flabel">${this.label}</span>
        ${this.custom
          ? html`<input
              .value=${this._typed ?? display}
              @input=${(e: InputEvent) => {
                this._typed = (e.target as HTMLInputElement).value;
                this.openMenu();
              }}
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === "Enter" && (this._active < 0 || !this._open)) {
                  e.preventDefault();
                  this.close();
                  this.commitTyped();
                }
              }}
              @blur=${() => this.commitTyped()}
            />`
          : html`<div class="value">${display}</div>`}
        <span class="trail"><span class="arrow">${icon(mdiMenuDown)}</span></span>
      </div>
      ${this.helper ? html`<div class="helper">${this.helper}</div>` : nothing}
      ${this._open && items.length
        ? html`<div class="menu" role="listbox">
            ${items.map(
              (o, i) =>
                html`<div
                  class="item ${o.value === this.value ? "selected" : ""} ${i === this._active ? "active" : ""}"
                  role="option"
                  @pointerdown=${(e: Event) => e.preventDefault()}
                  @click=${(e: Event) => {
                    e.stopPropagation();
                    this.pick(o);
                  }}
                >
                  <span class="one">${o.label}</span>
                </div>`,
            )}
          </div>`
        : nothing}
    `;
  }
}
if (!customElements.get("demo-select")) customElements.define("demo-select", DemoSelect);

/** ha-entity-picker: the picked entity with icon and name; the list searches names and IDs. */
export class HaEntityPicker extends PopupField {
  static override properties = {
    ...PopupField.properties,
    hass: { attribute: false },
    value: {},
    label: {},
    helper: {},
    _search: { state: true },
  };
  declare hass: HomeAssistant;
  declare value: string | undefined;
  declare label: string;
  declare helper?: string;
  declare _search: string;

  constructor() {
    super();
    this._search = "";
  }

  private get found(): HassEntity[] {
    const words = this._search.toLowerCase().split(/\s+/).filter(Boolean);
    const all = Object.values(this.hass?.states ?? {});
    const name = (s: HassEntity) => String(s.attributes.friendly_name ?? s.entity_id);
    return all
      .filter((s) => words.every((w) => `${name(s)} ${s.entity_id}`.toLowerCase().includes(w)))
      .sort((a, b) => name(a).localeCompare(name(b)))
      .slice(0, 200);
  }

  private pick(id: string): void {
    this.close();
    this._search = "";
    if (id !== this.value) fire(this, "value-changed", { value: id });
  }

  protected override openMenu(): void {
    super.openMenu();
    this.updateComplete.then(() => (this.renderRoot.querySelector(".menu input") as HTMLInputElement | null)?.focus());
  }

  protected override render() {
    const s = this.value ? this.hass?.states[this.value] : undefined;
    const list = this._open ? this.found : [];
    const state = (e: HassEntity) => (this.hass.formatEntityState ? this.hass.formatEntityState(e) : e.state);
    return html`
      <div
        class="field ${this.value ? "has-value lead" : ""} ${this._open ? "open focused" : ""}"
        style="cursor:pointer"
        tabindex="0"
        @click=${() => (this._open ? this.close() : this.openMenu())}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            this.openMenu();
          }
        }}
      >
        ${this.value ? html`<span class="lead-icon">${icon(entityIcon(s))}</span>` : nothing}
        <span class="flabel">${this.label}</span>
        ${this.value
          ? html`<div class="value" style="padding-left:52px">
              ${s?.attributes.friendly_name ?? this.value}
              <span style="color:var(--secondary-text-color);font-size:14px"> · ${this.value}</span>
            </div>`
          : html`<div class="value"></div>`}
        <span class="trail">
          ${this.value
            ? html`<button
                aria-label=${de(this.hass) ? "Leeren" : "Clear"}
                @click=${(e: Event) => {
                  e.stopPropagation();
                  this.close();
                  fire(this, "value-changed", { value: "" });
                }}
              >
                ${icon(mdiClose, 20)}
              </button>`
            : nothing}
          <span class="arrow">${icon(mdiMenuDown)}</span>
        </span>
      </div>
      ${this.helper ? html`<div class="helper">${this.helper}</div>` : nothing}
      ${this._open
        ? html`<div class="menu" style="padding-top:0">
            <div class="search">
              ${icon(mdiMagnify, 20)}
              <input
                placeholder=${de(this.hass) ? "Entität suchen" : "Search entities"}
                .value=${this._search}
                @input=${(e: InputEvent) => {
                  this._search = (e.target as HTMLInputElement).value;
                  this._active = -1;
                }}
                @keydown=${(e: KeyboardEvent) => {
                  // Enter without a highlighted entry takes the first match, like HA's picker.
                  if (e.key === "Enter" && this._active < 0 && list.length) {
                    e.preventDefault();
                    this.pick(list[0].entity_id);
                    return;
                  }
                  this.keys(e, list.length, (i) => this.pick(list[i].entity_id));
                }}
              />
            </div>
            ${list.length
              ? list.map(
                  (e, i) => html`<div
                    class="item ${e.entity_id === this.value ? "selected" : ""} ${i === this._active ? "active" : ""}"
                    @pointerdown=${(ev: Event) => ev.preventDefault()}
                    @click=${(ev: Event) => {
                      ev.stopPropagation();
                      this.pick(e.entity_id);
                    }}
                  >
                    <span style="color:var(--state-icon-color);display:flex">${icon(entityIcon(e))}</span>
                    <span class="two"><span>${e.attributes.friendly_name ?? e.entity_id}</span><span class="sec">${e.entity_id}</span></span>
                    <span class="state">${state(e)}</span>
                  </div>`,
                )
              : html`<div class="empty">${de(this.hass) ? "Keine passenden Entitäten" : "No matching entities"}</div>`}
          </div>`
        : nothing}
    `;
  }

  static override styles = [
    fieldStyles,
    css`
      .search {
        position: sticky;
        top: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 12px;
        background: var(--card-background-color);
        border-bottom: 1px solid var(--divider-color);
        color: var(--secondary-text-color);
        margin-bottom: 4px;
      }
      .search input {
        padding: 14px 4px;
        height: auto;
      }
    `,
  ];
}
if (!customElements.get("ha-entity-picker")) customElements.define("ha-entity-picker", HaEntityPicker);

/** ha-icon-button: a round button with an MDI path. */
class HaIconButton extends LitElement {
  static override properties = { path: {}, label: {}, disabled: { type: Boolean } };
  declare path: string;
  declare label?: string;
  declare disabled: boolean;

  protected override render() {
    return html`<button aria-label=${this.label ?? ""} title=${this.label ?? ""} ?disabled=${this.disabled}>${icon(this.path)}</button>`;
  }

  static override styles = css`
    :host {
      display: inline-flex;
      color: inherit;
    }
    button {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      border: 0;
      background: none;
      color: inherit;
      display: grid;
      place-items: center;
      cursor: pointer;
      padding: 0;
      transition: background 0.15s;
    }
    button:hover:not(:disabled) {
      background: rgba(var(--rgb-primary-text-color), 0.08);
    }
    /* Like HA's: a disabled button is grayed out. */
    button:disabled {
      color: var(--disabled-text-color, rgba(127, 127, 127, 0.5));
      cursor: default;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
    }
  `;
}
if (!customElements.get("ha-icon-button")) customElements.define("ha-icon-button", HaIconButton);

/** ha-expansion-panel: a header that opens and closes its content. */
class HaExpansionPanel extends LitElement {
  static override properties = {
    header: {},
    secondary: {},
    expanded: { type: Boolean, reflect: true },
    outlined: { type: Boolean, reflect: true },
  };
  declare header?: string;
  declare secondary?: string;
  declare expanded: boolean;
  declare outlined: boolean;

  constructor() {
    super();
    this.expanded = false;
    this.outlined = false;
  }

  private toggle(): void {
    this.expanded = !this.expanded;
    this.dispatchEvent(new CustomEvent("expanded-changed", { detail: { expanded: this.expanded }, bubbles: true }));
  }

  protected override render() {
    return html`
      <div
        class="top"
        role="button"
        tabindex="0"
        aria-expanded=${this.expanded ? "true" : "false"}
        @click=${this.toggle}
        @keydown=${(e: KeyboardEvent) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            this.toggle();
          }
        }}
      >
        <slot name="leading-icon"></slot>
        <div class="summary">
          <div class="header">${this.header}<slot name="header"></slot></div>
          ${this.secondary ? html`<div class="secondary">${this.secondary}</div>` : nothing}
        </div>
        <slot name="icons"></slot>
        <span class="chevron">${icon(mdiChevronDown)}</span>
      </div>
      <div class="container" ?hidden=${!this.expanded}><slot></slot></div>
    `;
  }

  static override styles = css`
    :host {
      display: block;
    }
    :host([outlined]) {
      border: 1px solid var(--divider-color);
      border-radius: 12px;
    }
    .top {
      display: flex;
      align-items: center;
      min-height: 48px;
      padding: 0 8px 0 16px;
      cursor: pointer;
      border-radius: 12px;
      outline: none;
    }
    .top:focus-visible {
      background: rgba(var(--rgb-primary-text-color), 0.06);
    }
    .summary {
      flex: 1;
      min-width: 0;
      padding: 8px 0;
    }
    .header {
      font-size: 16px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .secondary {
      font-size: 14px;
      color: var(--secondary-text-color);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chevron {
      display: flex;
      color: var(--secondary-text-color);
      margin: 0 8px;
      transition: transform 0.15s;
    }
    :host([expanded]) .chevron {
      transform: rotate(180deg);
    }
    .container {
      padding: 0 16px 16px;
    }
    .container[hidden] {
      display: none;
    }
  `;
}
if (!customElements.get("ha-expansion-panel")) customElements.define("ha-expansion-panel", HaExpansionPanel);

/** ha-form schema entries the card editor uses. */
interface SchemaItem {
  name: string;
  type?: "grid" | "expandable";
  required?: boolean;
  flatten?: boolean;
  column_min_width?: string;
  schema?: SchemaItem[];
  selector?: Record<string, any>;
}

const ACTIONS = ["more-info", "toggle", "navigate", "url", "perform-action", "none"];
const ACTION_LABELS: Record<string, [string, string]> = {
  "more-info": ["More info", "Weitere Infos"],
  toggle: ["Toggle", "Umschalten"],
  navigate: ["Navigate", "Navigieren"],
  url: ["URL", "URL"],
  "perform-action": ["Perform action", "Aktion ausführen"],
  none: ["Nothing", "Nichts"],
};

const toHex = (rgb: unknown) =>
  Array.isArray(rgb) && rgb.length === 3 ? "#" + rgb.map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("") : undefined;

/** ha-form: renders a schema of selectors and sends the whole data object on every change. */
class HaForm extends LitElement {
  static override properties = {
    hass: { attribute: false },
    data: { attribute: false },
    schema: { attribute: false },
    computeLabel: { attribute: false },
    computeHelper: { attribute: false },
  };
  declare hass: HomeAssistant;
  declare data: Record<string, any>;
  declare schema: SchemaItem[];
  declare computeLabel?: (s: SchemaItem) => string;
  declare computeHelper?: (s: SchemaItem) => string | undefined;
  /** Open expandables, by name (the form is rendered again on every change). */
  private expandedNames = new Set<string>();

  private set(name: string, value: unknown): void {
    const next = { ...(this.data ?? {}), [name]: value };
    if (value === undefined) delete next[name];
    fire(this, "value-changed", { value: next });
  }

  private label(s: SchemaItem): string {
    const l = this.computeLabel?.(s) ?? s.name;
    return s.required ? `${l}*` : l;
  }

  protected override render() {
    return html`<div class="root">${(this.schema ?? []).map((s) => this.item(s))}</div>`;
  }

  private item(s: SchemaItem): TemplateResult | typeof nothing {
    if (s.type === "grid") {
      return html`<div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(${s.column_min_width ?? "200px"}, 1fr))">
        ${(s.schema ?? []).map((c) => this.item(c))}
      </div>`;
    }
    if (s.type === "expandable") {
      return html`<ha-expansion-panel
        outlined
        .header=${this.computeLabel?.(s) ?? s.name}
        .expanded=${this.expandedNames.has(s.name)}
        @expanded-changed=${(e: CustomEvent) => {
          e.stopPropagation();
          if (e.detail.expanded) this.expandedNames.add(s.name);
          else this.expandedNames.delete(s.name);
        }}
      >
        <div class="root inner">${(s.schema ?? []).map((c) => this.item(c))}</div>
      </ha-expansion-panel>`;
    }
    const sel = s.selector ?? { text: {} };
    const value = this.data?.[s.name];
    const helper = this.computeHelper?.(s);
    const label = this.label(s);

    if ("select" in sel) {
      const options: SelectOption[] = (sel.select.options ?? []).map((o: any) => (typeof o === "string" ? { value: o, label: o } : o));
      return html`<demo-select
        .label=${label}
        .value=${value === undefined ? undefined : String(value)}
        .options=${options}
        .custom=${!!sel.select.custom_value}
        .helper=${helper}
        @change-value=${(e: CustomEvent) => {
          e.stopPropagation();
          this.set(s.name, e.detail.value);
        }}
      ></demo-select>`;
    }
    if ("entity" in sel) {
      if (sel.entity?.multiple) {
        const list: string[] = Array.isArray(value) ? value : value ? [value] : [];
        return html`<div class="multi">
          ${list.map(
            (id, i) => html`<ha-entity-picker
              .hass=${this.hass}
              .label=${label}
              .value=${id}
              @value-changed=${(e: CustomEvent) => {
                e.stopPropagation();
                const next = [...list];
                if (e.detail.value) next[i] = e.detail.value;
                else next.splice(i, 1);
                this.set(s.name, next);
              }}
            ></ha-entity-picker>`,
          )}
          <ha-entity-picker
            .hass=${this.hass}
            .label=${label}
            .value=${""}
            @value-changed=${(e: CustomEvent) => {
              e.stopPropagation();
              if (e.detail.value) this.set(s.name, [...list, e.detail.value]);
              (e.target as HaEntityPicker).value = "";
            }}
          ></ha-entity-picker>
          ${helper ? html`<div class="helper">${helper}</div>` : nothing}
        </div>`;
      }
      return html`<ha-entity-picker
        .hass=${this.hass}
        .label=${label}
        .value=${value ?? ""}
        .helper=${helper}
        @value-changed=${(e: CustomEvent) => {
          e.stopPropagation();
          this.set(s.name, e.detail.value || undefined);
        }}
      ></ha-entity-picker>`;
    }
    if ("boolean" in sel) {
      return html`<label class="boolean">
        <span class="text">${label}${helper ? html`<div class="helper">${helper}</div>` : nothing}</span>
        <input
          type="checkbox"
          .checked=${!!value}
          @change=${(e: Event) => {
            e.stopPropagation();
            this.set(s.name, (e.target as HTMLInputElement).checked);
          }}
        />
      </label>`;
    }
    if ("attribute" in sel) {
      const entity = sel.attribute?.entity_id;
      const attrs = Object.keys(this.hass?.states[entity]?.attributes ?? {}).filter((a) => !["friendly_name", "unit_of_measurement", "device_class", "state_class"].includes(a));
      return html`<demo-select
        .label=${label}
        .value=${value || undefined}
        .options=${[{ value: "", label: "—" }, ...attrs.map((a) => ({ value: a, label: a }))]}
        custom
        .helper=${helper}
        @change-value=${(e: CustomEvent) => {
          e.stopPropagation();
          this.set(s.name, e.detail.value);
        }}
      ></demo-select>`;
    }
    if ("ui_action" in sel) {
      const action = value?.action as string | undefined;
      const lang = de(this.hass) ? 1 : 0;
      const def = sel.ui_action?.default_action ?? "more-info";
      const options = [
        { value: "", label: `${lang ? "Standard" : "Default"} (${ACTION_LABELS[def]?.[lang] ?? def})` },
        ...ACTIONS.map((a) => ({ value: a, label: ACTION_LABELS[a][lang] })),
      ];
      const extra = action === "navigate" ? "navigation_path" : action === "url" ? "url_path" : undefined;
      return html`<div class="stack">
        <demo-select
          .label=${label}
          .value=${action ?? ""}
          .options=${options}
          .helper=${helper}
          @change-value=${(e: CustomEvent) => {
            e.stopPropagation();
            this.set(s.name, e.detail.value ? { action: e.detail.value } : undefined);
          }}
        ></demo-select>
        ${extra
          ? this.textField(extra === "url_path" ? "URL" : lang ? "Navigationspfad" : "Navigation path", value?.[extra] ?? "", (v) =>
              this.set(s.name, { ...value, [extra]: v || undefined }),
            )
          : nothing}
      </div>`;
    }
    if ("color_rgb" in sel) {
      const hex = toHex(value);
      return html`<div>
        <label class="field ${hex ? "has-value" : ""}" style="cursor:pointer">
          <span class="flabel">${label}</span>
          ${hex ? nothing : html`<span class="no-color"></span>`}
          <input
            type="color"
            class="color ${hex ? "" : "unset"}"
            .value=${hex ?? "#000000"}
            @input=${(e: InputEvent) => {
              const h = (e.target as HTMLInputElement).value;
              this.set(s.name, [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
            }}
          />
          <span class="value hex">${hex ?? ""}</span>
        </label>
        ${helper ? html`<div class="helper">${helper}</div>` : nothing}
      </div>`;
    }
    if ("number" in sel) {
      const n = sel.number ?? {};
      return html`<div>
        <label class="field ${value !== undefined && value !== "" ? "has-value" : ""}">
          <span class="flabel">${label}</span>
          <input
            type="number"
            .value=${value === undefined ? "" : String(value)}
            min=${n.min ?? ""}
            max=${n.max ?? ""}
            step=${n.step ?? "any"}
            @input=${(e: InputEvent) => {
              const raw = (e.target as HTMLInputElement).value;
              this.set(s.name, raw === "" ? undefined : Number(raw));
            }}
          />
          ${n.unit_of_measurement ? html`<span class="suffix">${n.unit_of_measurement}</span>` : nothing}
        </label>
        ${helper ? html`<div class="helper">${helper}</div>` : nothing}
      </div>`;
    }
    return html`<div>${this.textField(label, value ?? "", (v) => this.set(s.name, v))}${helper ? html`<div class="helper">${helper}</div>` : nothing}</div>`;
  }

  private textField(label: string, value: string, change: (v: string) => void) {
    return html`<label class="field ${value ? "has-value" : ""}">
      <span class="flabel">${label}</span>
      <input .value=${value} @input=${(e: InputEvent) => change((e.target as HTMLInputElement).value)} />
    </label>`;
  }

  static override styles = [
    fieldStyles,
    css`
      .root {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .root.inner {
        padding-top: 4px;
      }
      .grid {
        display: grid;
        gap: 8px;
        align-items: start;
      }
      .multi,
      .stack {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .color {
        position: absolute;
        right: 12px;
        top: 12px;
        width: 32px;
        height: 32px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: none;
        cursor: pointer;
      }
      .color::-webkit-color-swatch-wrapper {
        padding: 0;
      }
      .color::-webkit-color-swatch {
        border: 1px solid var(--divider-color);
        border-radius: 50%;
      }
      .color::-moz-color-swatch {
        border: 1px solid var(--divider-color);
        border-radius: 50%;
      }
      .color.unset {
        opacity: 0;
      }
      .no-color {
        position: absolute;
        right: 12px;
        top: 12px;
        width: 30px;
        height: 30px;
        border-radius: 50%;
        border: 1px dashed var(--secondary-text-color);
        pointer-events: none;
      }
      .hex {
        padding-right: 56px;
        text-transform: uppercase;
      }
      /* Like HA's boolean selector: the label, its helper below, the switch on the right. */
      .boolean {
        display: flex;
        align-items: center;
        gap: 12px;
        cursor: pointer;
      }
      .boolean .text {
        flex: 1;
        color: var(--primary-text-color);
      }
      .boolean .helper {
        margin: 2px 0 0;
      }
      .boolean input {
        appearance: none;
        width: 36px;
        height: 20px;
        border-radius: 10px;
        background: var(--disabled-text-color, #bdbdbd);
        position: relative;
        cursor: pointer;
        transition: background 0.15s;
        flex: none;
      }
      .boolean input::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #fff;
        transition: left 0.15s;
      }
      .boolean input:checked {
        background: var(--primary-color);
      }
      .boolean input:checked::after {
        left: 18px;
      }
    `,
  ];
}
if (!customElements.get("ha-form")) customElements.define("ha-form", HaForm);

/** ha-svg-icon: an MDI path as an icon. */
class HaSvgIcon extends LitElement {
  static override properties = { path: {} };
  declare path: string;
  protected override render() {
    return icon(this.path ?? "");
  }
  static override styles = css`
    :host {
      display: inline-flex;
    }
  `;
}
if (!customElements.get("ha-svg-icon")) customElements.define("ha-svg-icon", HaSvgIcon);

/**
 * ha-sortable: like HA's (which wraps SortableJS), it sorts the children of its first child by dragging a handle
 * (handle-selector) and fires item-moved {oldIndex, newIndex}; the list itself is re-rendered from the config.
 */
class HaSortable extends HTMLElement {
  private dragged?: HTMLElement;
  private from = -1;
  private to = -1;

  connectedCallback(): void {
    this.addEventListener("pointerdown", this.down);
  }

  disconnectedCallback(): void {
    this.removeEventListener("pointerdown", this.down);
  }

  private items(): HTMLElement[] {
    const selector = this.getAttribute("draggable-selector");
    const list = [...(this.firstElementChild?.children ?? [])] as HTMLElement[];
    return selector ? list.filter((e) => e.matches(selector)) : list;
  }

  private down = (ev: PointerEvent): void => {
    const handle = this.getAttribute("handle-selector");
    // The press may land in the shadow DOM of the handle's icon: look along the whole path.
    const path = ev.composedPath().filter((e): e is Element => e instanceof Element);
    if (handle && !path.some((e) => e.matches(handle))) return;
    const items = this.items();
    const item = items.find((e) => path.includes(e));
    if (!item) return;
    ev.preventDefault();
    this.dragged = item;
    this.from = this.to = items.indexOf(item);
    item.style.opacity = "0.5";
    window.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up, { once: true });
  };

  private move = (ev: PointerEvent): void => {
    const items = this.items();
    // The place under the pointer: before the first item whose middle is below it.
    const at = items.findIndex((e) => ev.clientY < e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2);
    this.to = Math.min(at === -1 ? items.length - 1 : at > this.from ? at - 1 : at, items.length - 1);
    for (const [i, e] of items.entries()) e.style.boxShadow = i === this.to && i !== this.from ? `0 ${i > this.from ? 3 : -3}px 0 var(--primary-color)` : "";
  };

  private up = (): void => {
    window.removeEventListener("pointermove", this.move);
    for (const e of this.items()) e.style.boxShadow = "";
    if (this.dragged) this.dragged.style.opacity = "";
    this.dragged = undefined;
    if (this.to !== this.from && this.to >= 0) {
      this.dispatchEvent(new CustomEvent("item-moved", { detail: { oldIndex: this.from, newIndex: this.to }, bubbles: true, composed: true }));
    }
  };
}
if (!customElements.get("ha-sortable")) customElements.define("ha-sortable", HaSortable);

/** Syntax colors like HA's code editor, from theme variables so they follow dark mode. */
const highlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: "var(--codemirror-property)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--codemirror-string)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--codemirror-number)" },
  { tag: [tags.keyword, tags.typeName, tags.meta], color: "var(--codemirror-keyword)" },
  { tag: [tags.comment, tags.lineComment], color: "var(--codemirror-comment)", fontStyle: "italic" },
  { tag: [tags.punctuation, tags.separator, tags.squareBracket, tags.brace], color: "var(--secondary-text-color)" },
]);

const cmTheme = EditorView.theme({
  "&": { color: "var(--primary-text-color)", backgroundColor: "var(--code-editor-background-color)", fontSize: "14px", borderRadius: "8px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--primary-color)", padding: "8px 0" },
  ".cm-cursor": { borderLeftColor: "var(--primary-color)" },
  ".cm-gutters": {
    backgroundColor: "var(--code-editor-gutter-color)",
    color: "var(--secondary-text-color)",
    border: "none",
    borderRight: "1px solid var(--divider-color)",
    borderRadius: "8px 0 0 8px",
  },
  ".cm-activeLine": { backgroundColor: "rgba(var(--rgb-primary-text-color), 0.04)" },
  ".cm-activeLineGutter": { backgroundColor: "rgba(var(--rgb-primary-text-color), 0.06)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "rgba(var(--rgb-primary-color), 0.25) !important" },
  ".cm-matchingBracket": { backgroundColor: "rgba(var(--rgb-primary-color), 0.2)", outline: "none" },
  ".cm-foldPlaceholder": { backgroundColor: "transparent", border: "none", color: "var(--secondary-text-color)" },
  ".cm-tooltip": { backgroundColor: "var(--card-background-color)", border: "1px solid var(--divider-color)" },
});

/** ha-yaml-editor: CodeMirror with YAML; sends {value, isValid} on every change. */
export class HaYamlEditor extends LitElement {
  static override properties = { hass: { attribute: false }, defaultValue: { attribute: false }, label: {} };
  declare hass?: HomeAssistant;
  declare defaultValue?: unknown;
  declare label?: string;
  private view?: EditorView;
  private quiet = false;

  /** YAML as HA writes it: block style, no line folding; an empty object is an empty editor. */
  static dump(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "object" && !Array.isArray(value) && !Object.keys(value as object).length) return "";
    return stringify(value, { lineWidth: 0, aliasDuplicateObjects: false });
  }

  setValue(value: unknown): void {
    const text = HaYamlEditor.dump(value);
    if (!this.view) {
      this.defaultValue = value;
      return;
    }
    if (this.view.state.doc.toString() === text) return;
    this.quiet = true;
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
    this.quiet = false;
  }

  override focus(): void {
    this.view?.focus();
  }

  protected override render() {
    return html`${this.label ? html`<p class="label">${this.label}</p>` : nothing}<div class="cm"></div>`;
  }

  protected override firstUpdated(_changed: PropertyValues): void {
    this.view = new EditorView({
      root: this.shadowRoot!,
      parent: this.renderRoot.querySelector(".cm") as HTMLElement,
      state: EditorState.create({
        doc: HaYamlEditor.dump(this.defaultValue),
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          yamlLanguage(),
          syntaxHighlighting(highlight),
          cmTheme,
          EditorState.tabSize.of(2),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || this.quiet) return;
            const text = u.state.doc.toString();
            let value: unknown;
            let isValid = true;
            try {
              value = parse(text);
            } catch {
              isValid = false;
            }
            fire(this, "value-changed", { value: isValid ? (value ?? {}) : undefined, isValid });
          }),
        ],
      }),
    });
  }

  static override styles = css`
    :host {
      display: block;
    }
    .label {
      margin: 0 0 4px;
      color: var(--secondary-text-color);
    }
    .cm {
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--divider-color);
    }
  `;
}
if (!customElements.get("ha-yaml-editor")) customElements.define("ha-yaml-editor", HaYamlEditor);

/** ha-card: HA's card surface (default theme: card background, 1 px divider border, 12 px corners). */
class HaCard extends LitElement {
  protected override render() {
    return html`<slot></slot>`;
  }

  static override styles = css`
    :host {
      display: block;
      position: relative;
      box-sizing: border-box;
      background: var(--ha-card-background, var(--card-background-color));
      color: var(--primary-text-color);
      border-radius: var(--ha-card-border-radius, 12px);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color));
      box-shadow: var(--ha-card-box-shadow, none);
      transition: all 0.3s ease-out;
    }
  `;
}
if (!customElements.get("ha-card")) customElements.define("ha-card", HaCard);
