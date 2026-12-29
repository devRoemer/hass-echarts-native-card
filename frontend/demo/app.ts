// The Home Assistant shell around the cards: sidebar, a sections dashboard, edit mode with the card menu, and the
// dialogs. Everything runs in the browser against the mock hass of the dev page (dev/mock-hass.ts).

import { css, html, LitElement, nothing } from "lit";
import { parse } from "yaml";
import {
  mdiBell,
  mdiChartBox,
  mdiCog,
  mdiContentDuplicate,
  mdiDelete,
  mdiDotsVertical,
  mdiFormatListBulletedType,
  mdiGithub,
  mdiHammer,
  mdiLightningBolt,
  mdiMagnify,
  mdiMenu,
  mdiMessageProcessingOutline,
  mdiPencil,
  mdiPlayBoxMultiple,
  mdiPlus,
  mdiRestore,
  mdiTranslate,
  mdiViewDashboard,
  mdiWeatherNight,
  mdiWhiteBalanceSunny,
} from "@mdi/js";
import { MockHass } from "../dev/mock-hass";
import type { HomeAssistant } from "../src/types";
import { CARD_TYPE, type CardConfig } from "./card-host";
import type { Example } from "./dialogs";
import { icon } from "./ha-elements";
import { t, type ShellText } from "./i18n";

const GITHUB = "https://github.com/devRoemer/hass-echarts-native-card";
const STORE = "echarts-native-card-demo:dashboard:v2";
const PREFS = "echarts-native-card-demo:prefs:v1";

// --- The repository's examples (the same files the README gallery is rendered from) -----------------------------

const yamlFiles = import.meta.glob("../../examples/*.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const galleryReadme = Object.values(import.meta.glob("../../examples/README.md", { query: "?raw", import: "default", eager: true }))[0] as string;
const pictures = import.meta.glob("../../docs/images/examples/*.png", { query: "?url", import: "default", eager: true }) as Record<string, string>;

const titles = new Map([...galleryReadme.matchAll(/\*\*\[([^\]]+)\]\(([\w-]+)\.yaml\)\*\*/g)].map((m) => [m[2], m[1]]));
const picture = (name: string, theme: string) => Object.entries(pictures).find(([p]) => p.endsWith(`/${name}-${theme}.png`))?.[1] ?? "";

export const EXAMPLES: Example[] = Object.entries(yamlFiles)
  .map(([path, text]) => {
    const name = path.split("/").pop()!.replace(/\.yaml$/, "");
    const description = (text.match(/^#\s*(.+)$/m)?.[1] ?? "").trim();
    return { name, title: titles.get(name) ?? name, description, config: parse(text) as CardConfig, image: { light: picture(name, "light"), dark: picture(name, "dark") } };
  })
  .sort((a, b) => [...titles.keys()].indexOf(a.name) - [...titles.keys()].indexOf(b.name));

const example = (name: string): CardConfig => structuredClone(EXAMPLES.find((e) => e.name === name)?.config ?? { type: CARD_TYPE });

// --- Dashboard -----------------------------------------------------------------------------------------------------

interface Section {
  title: string;
  cards: CardConfig[];
}

/** A small card to start editing from: the README's second step. */
// A heading between the cards of a section, like Home Assistant's heading card.
const HEADING_TYPE = "heading";

const STARTER: CardConfig = {
  type: CARD_TYPE,
  echarts: {
    title: { text: "Temperatures" },
    series: [
      { type: "line", name: "Living room", data: { ha_entity: "sensor.living_room_temperature" } },
      { type: "line", name: "Outdoor", itemStyle: { color: "#29b6f6" }, data: { ha_entity: "sensor.outdoor_temperature" } },
    ],
  },
};

function defaultDashboard(): Section[] {
  // Every example exactly once, in the groups and the order of the gallery (examples/README.md); a section holds one
  // or two groups, so that the three columns come out about the same height.
  const cards = (...names: string[]) => names.map((name) => example(name));
  const heading = (text: string): CardConfig => ({ type: HEADING_TYPE, heading: text });
  return [
    {
      title: "Over time",
      cards: [
        structuredClone(STARTER),
        ...cards(
          "temperature-with-setpoint",
          "min-max-band",
          "temperature-humidity-zoom",
          "temperature-with-window-grids",
          "electricity-price-steps",
          "mini-graph",
          "weather-forecast",
          "wind-forecast-arrows",
        ),
      ],
    },
    {
      title: "Per hour, day or month",
      cards: [
        ...cards("energy-per-hour", "pv-strings-stacked", "electricity-prices", "cop-and-temperature-per-month", "heat-from-electricity-and-environment"),
        heading("At a glance"),
        ...cards("humidity-gauge", "room-temperatures-radar", "waste-collection"),
      ],
    },
    {
      title: "Shares and flows",
      cards: [
        ...cards("donut-current-values", "device-power-nested-pie", "device-power-treemap", "power-flow-sankey", "device-power-funnel"),
        heading("Patterns and spread"),
        ...cards("power-heatmap", "cop-over-outdoor-temperature", "temperature-per-day-boxplot", "temperature-candlesticks"),
      ],
    },
  ];
}

/** Fingerprint of the default dashboard (FNV-1a of its JSON). */
const DEFAULTS = (() => {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(defaultDashboard())) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(36);
})();

const load = <T>(key: string): T | undefined => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
};
const store = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: the demo still works, it just forgets */
  }
};

interface Prefs {
  dark?: boolean;
  lang?: string;
  toastSeen?: boolean;
}

// --- Theme (HA's default theme variables) ---------------------------------------------------------------------------

const THEMES: Record<"light" | "dark", Record<string, string>> = {
  light: {
    "--primary-color": "#009ac7",
    "--rgb-primary-color": "0, 154, 199",
    "--text-primary-color": "#ffffff",
    "--primary-text-color": "#141414",
    "--rgb-primary-text-color": "20, 20, 20",
    "--secondary-text-color": "#5e5e5e",
    "--divider-color": "#e0e0e0",
    "--card-background-color": "#ffffff",
    "--primary-background-color": "#f2f4f9",
    "--sidebar-background-color": "#ffffff",
    "--sidebar-selected-color": "#009ac7",
    "--state-icon-color": "#44739e",
    "--warning-color": "#ffa600",
    "--error-color": "#db4437",
    "--rgb-warning-color": "255, 166, 0",
    "--rgb-error-color": "219, 68, 55",
    "--input-fill-color": "#f5f5f5",
    "--input-hover-fill-color": "#ececec",
    "--input-idle-line-color": "rgba(0, 0, 0, 0.42)",
    "--input-hover-line-color": "rgba(0, 0, 0, 0.87)",
    "--code-editor-background-color": "#fafafa",
    "--code-editor-gutter-color": "#f0f0f0",
    "--codemirror-property": "#1565c0",
    "--codemirror-string": "#2e7d32",
    "--codemirror-number": "#c2185b",
    "--codemirror-keyword": "#6a1b9a",
    "--codemirror-comment": "#8a8a8a",
    "color-scheme": "light",
  },
  dark: {
    "--primary-color": "#009ac7",
    "--rgb-primary-color": "0, 154, 199",
    "--text-primary-color": "#ffffff",
    "--primary-text-color": "#e1e1e1",
    "--rgb-primary-text-color": "225, 225, 225",
    "--secondary-text-color": "#9b9b9b",
    "--divider-color": "rgba(225, 225, 225, 0.12)",
    "--card-background-color": "#1c1c1c",
    "--primary-background-color": "#111111",
    "--sidebar-background-color": "#1c1c1c",
    "--sidebar-selected-color": "#2cbdeb",
    "--state-icon-color": "#7fb4e8",
    "--warning-color": "#ffa600",
    "--error-color": "#ef5350",
    "--rgb-warning-color": "255, 166, 0",
    "--rgb-error-color": "239, 83, 80",
    "--input-fill-color": "#262626",
    "--input-hover-fill-color": "#2e2e2e",
    "--input-idle-line-color": "rgba(255, 255, 255, 0.42)",
    "--input-hover-line-color": "rgba(255, 255, 255, 0.87)",
    "--code-editor-background-color": "#161616",
    "--code-editor-gutter-color": "#1e1e1e",
    "--codemirror-property": "#82b1ff",
    "--codemirror-string": "#a5d6a7",
    "--codemirror-number": "#f48fb1",
    "--codemirror-keyword": "#ce93d8",
    "--codemirror-comment": "#7a7a7a",
    "color-scheme": "dark",
  },
};

function applyTheme(dark: boolean): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(THEMES[dark ? "dark" : "light"])) root.style.setProperty(k, v);
  root.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111111" : "#f2f4f9");
}

type Dialog =
  | { kind: "edit"; section: number; index?: number; config: CardConfig }
  | { kind: "picker"; section: number }
  | { kind: "more-info"; entity: string };

const SIDEBAR: [string, ShellText][] = [
  [mdiViewDashboard, "overview"],
  [mdiLightningBolt, "energy"],
  [mdiFormatListBulletedType, "logbook"],
  [mdiChartBox, "history"],
  [mdiPlayBoxMultiple, "media"],
];

class DemoApp extends LitElement {
  static override properties = {
    _hass: { state: true },
    _sections: { state: true },
    _edit: { state: true },
    _dark: { state: true },
    _lang: { state: true },
    _narrow: { state: true },
    _drawer: { state: true },
    _menu: { state: true },
    _cardMenu: { state: true },
    _dialog: { state: true },
    _toast: { state: true },
  };
  declare _hass: HomeAssistant;
  declare _sections: Section[];
  declare _edit: boolean;
  declare _dark: boolean;
  declare _lang: string;
  declare _narrow: boolean;
  declare _drawer: boolean;
  declare _menu: boolean;
  declare _cardMenu?: { section: number; index: number; x: number; y: number };
  declare _dialog?: Dialog;
  declare _toast?: string;

  private mock: MockHass;
  private prefs: Prefs;
  private media = matchMedia("(max-width: 870px)");

  constructor() {
    super();
    this.prefs = load<Prefs>(PREFS) ?? {};
    const params = new URLSearchParams(location.search);
    this._dark = params.has("dark") ? params.get("dark") !== "0" : (this.prefs.dark ?? matchMedia("(prefers-color-scheme: dark)").matches);
    this._lang = params.get("lang") ?? this.prefs.lang ?? (navigator.language.startsWith("de") ? "de" : "en");
    // A saved dashboard only counts while the default cards are the same: a changed example replaces it.
    const saved = load<{ defaults: string; sections: Section[] }>(STORE);
    this._sections = saved?.defaults === DEFAULTS && Array.isArray(saved.sections) ? saved.sections : defaultDashboard();
    this._edit = false;
    this._drawer = false;
    this._menu = false;
    this._narrow = this.media.matches;
    this.media.addEventListener("change", () => (this._narrow = this.media.matches));
    applyTheme(this._dark);
    document.documentElement.lang = this._lang;
    this.mock = new MockHass({ darkMode: this._dark, language: this._lang });
    this._hass = this.mock.hass;
    this.mock.onUpdate((h) => (this._hass = h));
    if (!this.prefs.toastSeen) this._toast = t(this._lang, "toast");
    // tap_action and hold_action of the cards, like the HA frontend handles them.
    window.addEventListener("hass-action", (e) => this.onAction(e as CustomEvent));
    window.addEventListener("pointerdown", (e) => {
      const path = e.composedPath();
      if (this._menu && !path.some((n) => (n as HTMLElement).classList?.contains("menu-anchor"))) this._menu = false;
      if (this._cardMenu && !path.some((n) => (n as HTMLElement).classList?.contains("card-menu"))) this._cardMenu = undefined;
    });
  }

  private savePrefs(p: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...p };
    store(PREFS, this.prefs);
  }

  private setSections(sections: Section[]): void {
    this._sections = sections;
    store(STORE, { defaults: DEFAULTS, sections });
  }

  private onAction(e: CustomEvent): void {
    const { config, action } = e.detail ?? {};
    const a = config?.[`${action}_action`] ?? { action: "more-info" };
    if (a.action === "more-info" && config?.entity) this._dialog = { kind: "more-info", entity: config.entity };
    else if (a.action === "navigate") this.toast(`navigate → ${a.navigation_path ?? ""}`);
    else if (a.action === "url") this.toast(`url → ${a.url_path ?? ""}`);
    else if (a.action && a.action !== "none") this.toast(`${a.action}${config?.entity ? ` → ${config.entity}` : ""}`);
  }

  private toast(text: string): void {
    this._toast = text;
    window.setTimeout(() => {
      if (this._toast === text) this._toast = undefined;
    }, 4000);
  }

  private toggleDark(): void {
    this._dark = !this._dark;
    applyTheme(this._dark);
    this.mock.set({ darkMode: this._dark });
    this.savePrefs({ dark: this._dark });
    this._menu = false;
  }

  private toggleLang(): void {
    this._lang = this._lang === "de" ? "en" : "de";
    document.documentElement.lang = this._lang;
    this.mock.set({ language: this._lang });
    this.savePrefs({ lang: this._lang });
    this._menu = false;
  }

  private reset(): void {
    this.setSections(defaultDashboard());
    this._menu = false;
    this._edit = false;
  }

  private saveCard(config: CardConfig): void {
    const d = this._dialog;
    if (d?.kind !== "edit") return;
    const sections = structuredClone(this._sections);
    const cards = sections[d.section].cards;
    if (d.index === undefined) cards.push(config);
    else cards[d.index] = config;
    this.setSections(sections);
    this._dialog = undefined;
  }

  private cardAction(kind: "edit" | "duplicate" | "delete"): void {
    const m = this._cardMenu;
    this._cardMenu = undefined;
    if (!m) return;
    const sections = structuredClone(this._sections);
    const cards = sections[m.section].cards;
    if (kind === "edit") this._dialog = { kind: "edit", section: m.section, index: m.index, config: cards[m.index] };
    else if (kind === "duplicate") {
      cards.splice(m.index + 1, 0, structuredClone(cards[m.index]));
      this.setSections(sections);
    } else {
      cards.splice(m.index, 1);
      this.setSections(sections);
    }
  }

  protected override render() {
    const lang = this._lang;
    const sidebar = !this._narrow || this._drawer;
    return html`
      ${sidebar ? this.renderSidebar() : nothing}
      ${this._narrow && this._drawer ? html`<div class="drawer-scrim" @click=${() => (this._drawer = false)}></div>` : nothing}
      <div class="main">
        ${this.renderToolbar()}
        <div class="view ${this._edit ? "editing" : ""}">
          ${this._sections.map((s, si) => this.renderSection(s, si))}
        </div>
      </div>
      ${this._cardMenu
        ? html`<div class="popup card-menu" style="top:${this._cardMenu.y}px;left:${this._cardMenu.x}px">
            <button @click=${() => this.cardAction("edit")}>${icon(mdiPencil)}${t(lang, "edit")}</button>
            <button @click=${() => this.cardAction("duplicate")}>${icon(mdiContentDuplicate)}${t(lang, "duplicate")}</button>
            <button class="danger" @click=${() => this.cardAction("delete")}>${icon(mdiDelete)}${t(lang, "delete")}</button>
          </div>`
        : nothing}
      ${this.renderDialog()}
      ${this._toast
        ? html`<div class="toast" role="status">
            <span>${this._toast}</span>
            <button
              @click=${() => {
                this._toast = undefined;
                this.savePrefs({ toastSeen: true });
              }}
            >
              ${t(lang, "got_it")}
            </button>
          </div>`
        : nothing}
    `;
  }

  private renderSidebar() {
    const lang = this._lang;
    return html`<aside class="sidebar ${this._narrow ? "drawer" : ""}">
      <div class="brand">
        <ha-icon-button .path=${mdiMenu} .label=${"Menu"} @click=${() => (this._drawer = false)} ?hidden=${!this._narrow}></ha-icon-button>
        <span>Home Assistant</span>
      </div>
      <nav>
        ${SIDEBAR.map(([path, key], i) => html`<div class="nav ${i === 0 ? "selected" : ""}" aria-current=${i === 0 ? "page" : "false"}>${icon(path)}<span>${t(lang, key)}</span></div>`)}
      </nav>
      <div class="grow"></div>
      <nav>
        <div class="nav">${icon(mdiHammer)}<span>${t(lang, "devtools")}</span></div>
        <div class="nav">${icon(mdiCog)}<span>${t(lang, "settings")}</span></div>
        <div class="nav">${icon(mdiBell)}<span>${t(lang, "notifications")}</span></div>
        <div class="nav profile"><span class="avatar">D</span><span>Demo</span></div>
      </nav>
    </aside>`;
  }

  private renderToolbar() {
    const lang = this._lang;
    if (this._edit) {
      return html`<div class="toolbar edit">
        <h1>${t(lang, "edit_dashboard")}</h1>
        <button class="done" @click=${() => (this._edit = false)}>${t(lang, "done")}</button>
      </div>`;
    }
    return html`<div class="toolbar">
      ${this._narrow ? html`<ha-icon-button .path=${mdiMenu} .label=${"Menu"} @click=${() => (this._drawer = true)}></ha-icon-button>` : nothing}
      <h1>${t(lang, "home")}</h1>
      <a class="badge" href=${GITHUB} target="_blank" rel="noreferrer" title=${t(lang, "github")}>${icon(mdiGithub, 18)}ECharts Native Card · ${t(lang, "demo_badge")}</a>
      <ha-icon-button class="inert" .path=${mdiMagnify} .label=${t(lang, "search")}></ha-icon-button>
      <ha-icon-button class="inert" .path=${mdiMessageProcessingOutline} .label=${t(lang, "assist")}></ha-icon-button>
      <ha-icon-button class="pencil" .path=${mdiPencil} .label=${t(lang, "edit_dashboard")} @click=${() => (this._edit = true)}></ha-icon-button>
      <span class="menu-anchor">
        <ha-icon-button .path=${mdiDotsVertical} .label=${t(lang, "more")} @click=${() => (this._menu = !this._menu)}></ha-icon-button>
        ${this._menu
          ? html`<div class="popup toolbar-menu">
              <button @click=${() => this.toggleDark()}>${icon(this._dark ? mdiWhiteBalanceSunny : mdiWeatherNight)}${t(lang, this._dark ? "light" : "dark")}</button>
              <button @click=${() => this.toggleLang()}>${icon(mdiTranslate)}${t(lang, "language")}</button>
              <button @click=${() => this.reset()}>${icon(mdiRestore)}${t(lang, "reset")}</button>
              <a href=${GITHUB} target="_blank" rel="noreferrer">${icon(mdiGithub)}${t(lang, "github")}</a>
            </div>`
          : nothing}
      </span>
    </div>`;
  }

  private renderSection(section: Section, si: number) {
    const lang = this._lang;
    return html`<section class="section">
      <div class="heading">${section.title}</div>
      ${section.cards.map((config, ci) =>
        config.type === HEADING_TYPE
          ? html`<div class="heading">${config.heading}</div>`
          : html`<div class="card-wrap">
          <demo-card .errorTitle=${t(lang, "config_error")} .hass=${this._hass} .config=${config}></demo-card>
          ${this._edit
            ? html`<div class="overlay" @click=${() => (this._dialog = { kind: "edit", section: si, index: ci, config })}>
                <div class="overlay-actions card-menu">
                  <ha-icon-button
                    .path=${mdiDotsVertical}
                    .label=${t(lang, "more")}
                    @click=${(e: MouseEvent) => {
                      e.stopPropagation();
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      this._cardMenu = { section: si, index: ci, x: Math.min(r.right - 200, window.innerWidth - 216), y: r.bottom + 4 };
                    }}
                  ></ha-icon-button>
                </div>
                <div class="overlay-edit">${icon(mdiPencil, 18)}${t(lang, "edit")}</div>
              </div>`
            : nothing}
        </div>`,
      )}
      ${this._edit
        ? html`<button class="add" @click=${() => (this._dialog = { kind: "picker", section: si })}>${icon(mdiPlus)}${t(lang, "add_card")}</button>`
        : nothing}
    </section>`;
  }

  private renderDialog() {
    const d = this._dialog;
    if (!d) return nothing;
    const close = () => (this._dialog = undefined);
    if (d.kind === "picker") {
      return html`<demo-card-picker
        .hass=${this._hass}
        .lang=${this._lang}
        .examples=${EXAMPLES}
        ?dark=${this._dark}
        @closed=${close}
        @pick=${(e: CustomEvent) => (this._dialog = { kind: "edit", section: d.section, config: e.detail.config })}
      ></demo-card-picker>`;
    }
    if (d.kind === "more-info") {
      return html`<demo-more-info .hass=${this._hass} .lang=${this._lang} .entityId=${d.entity} @closed=${close}></demo-more-info>`;
    }
    return html`<demo-edit-dialog
      .hass=${this._hass}
      .lang=${this._lang}
      .config=${d.config}
      @closed=${close}
      @save=${(e: CustomEvent) => this.saveCard(e.detail.config)}
    ></demo-edit-dialog>`;
  }

  static override styles = css`
    :host {
      display: flex;
      min-height: 100vh;
      min-height: 100dvh;
      background: var(--primary-background-color);
      color: var(--primary-text-color);
    }
    [hidden] {
      display: none !important;
    }
    .sidebar {
      position: sticky;
      top: 0;
      height: 100vh;
      height: 100dvh;
      width: 256px;
      flex: none;
      display: flex;
      flex-direction: column;
      background: var(--sidebar-background-color);
      border-right: 1px solid var(--divider-color);
      box-sizing: border-box;
      z-index: 20;
    }
    .sidebar.drawer {
      position: fixed;
      left: 0;
      top: 0;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
      animation: slide 0.18s ease-out;
    }
    @keyframes slide {
      from {
        transform: translateX(-100%);
      }
    }
    .drawer-scrim {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.32);
      z-index: 19;
    }
    .brand {
      height: 56px;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 0 12px 0 20px;
      font-size: 20px;
      border-bottom: 1px solid var(--divider-color);
      flex: none;
    }
    .sidebar.drawer .brand {
      padding-left: 8px;
    }
    nav {
      padding: 4px 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .grow {
      flex: 1;
    }
    .nav {
      display: flex;
      align-items: center;
      gap: 20px;
      height: 40px;
      padding: 0 12px;
      border-radius: 20px;
      font-size: 14px;
      font-weight: 500;
      color: var(--primary-text-color);
      cursor: default;
    }
    .nav .icon {
      color: var(--secondary-text-color);
    }
    .nav.selected {
      color: var(--sidebar-selected-color);
      background: rgba(var(--rgb-primary-color), 0.12);
    }
    .nav.selected .icon {
      color: var(--sidebar-selected-color);
    }
    .profile {
      border-top: 1px solid var(--divider-color);
      border-radius: 0;
      height: 56px;
      margin: 4px -8px 0;
      padding: 0 20px;
    }
    .avatar {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
      background: var(--primary-color);
      color: #fff;
    }
    .main {
      flex: 1;
      min-width: 0;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      height: 56px;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 0 8px 0 16px;
      background: var(--primary-background-color);
      color: var(--primary-text-color);
    }
    .toolbar h1 {
      font-size: 20px;
      font-weight: 400;
      margin: 0 8px 0 4px;
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .toolbar.edit {
      background: var(--card-background-color);
      border-bottom: 1px solid var(--divider-color);
      padding-right: 16px;
    }
    .done {
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      height: 36px;
      padding: 0 20px;
      border-radius: 18px;
      border: 0;
      background: var(--primary-color);
      color: #fff;
      cursor: pointer;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 12px;
      border-radius: 14px;
      font-size: 12px;
      font-weight: 500;
      color: var(--primary-color);
      background: rgba(var(--rgb-primary-color), 0.12);
      text-decoration: none;
      white-space: nowrap;
      margin-right: 8px;
    }
    .inert {
      opacity: 0.6;
    }
    .menu-anchor {
      position: relative;
    }
    .popup {
      position: absolute;
      z-index: 50;
      min-width: 220px;
      padding: 8px 0;
      border-radius: 8px;
      background: var(--card-background-color);
      color: var(--primary-text-color);
      box-shadow: 0 5px 5px -3px rgba(0, 0, 0, 0.2), 0 8px 10px 1px rgba(0, 0, 0, 0.14), 0 3px 14px 2px rgba(0, 0, 0, 0.12);
    }
    .toolbar-menu {
      right: 0;
      top: 44px;
    }
    .card-menu.popup {
      position: fixed;
      width: 200px;
      min-width: 0;
    }
    .popup button,
    .popup a {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: 16px;
      width: 100%;
      height: 48px;
      padding: 0 16px;
      font-size: 15px;
      cursor: pointer;
    }
    .popup .icon {
      color: var(--secondary-text-color);
    }
    .popup button:hover,
    .popup a:hover,
    .popup button:focus-visible,
    .popup a:focus-visible {
      background: rgba(var(--rgb-primary-text-color), 0.06);
    }
    .popup .danger,
    .popup .danger .icon {
      color: var(--error-color);
    }
    .view {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
      gap: 32px 16px;
      align-items: start;
      padding: 8px 16px 48px;
      max-width: 1680px;
      margin: 0 auto;
    }
    .section {
      display: flex;
      flex-direction: column;
      gap: 8px;
      border-radius: 16px;
      transition: box-shadow 0.15s, padding 0.15s;
    }
    .editing .section {
      padding: 8px;
      box-shadow: inset 0 0 0 2px var(--divider-color);
    }
    .heading {
      font-size: 18px;
      font-weight: 500;
      padding: 12px 4px 4px;
    }
    .card-wrap {
      position: relative;
    }
    .overlay {
      position: absolute;
      inset: 0;
      border-radius: 12px;
      cursor: pointer;
      box-shadow: inset 0 0 0 2px transparent;
      transition: box-shadow 0.15s, background 0.15s;
      background: rgba(var(--rgb-primary-text-color), 0.02);
    }
    .overlay:hover {
      box-shadow: inset 0 0 0 2px var(--primary-color);
      background: rgba(var(--rgb-primary-color), 0.04);
    }
    .overlay-actions {
      position: absolute;
      top: 6px;
      right: 6px;
      border-radius: 20px;
      background: var(--card-background-color);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
    }
    .overlay-edit {
      position: absolute;
      left: 50%;
      bottom: 12px;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: 16px;
      font-size: 13px;
      font-weight: 500;
      background: var(--primary-color);
      color: #fff;
      opacity: 0;
      transition: opacity 0.15s;
      pointer-events: none;
    }
    .overlay:hover .overlay-edit {
      opacity: 1;
    }
    .add {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      height: 56px;
      border-radius: 12px;
      border: 2px dashed var(--divider-color);
      color: var(--primary-color);
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s;
    }
    .add:hover,
    .add:focus-visible {
      background: rgba(var(--rgb-primary-color), 0.06);
      border-color: var(--primary-color);
    }
    .toast {
      position: fixed;
      left: 50%;
      bottom: 16px;
      transform: translateX(-50%);
      z-index: 200;
      display: flex;
      align-items: center;
      gap: 16px;
      max-width: min(640px, calc(100vw - 32px));
      box-sizing: border-box;
      padding: 8px 8px 8px 16px;
      border-radius: 8px;
      background: #323232;
      color: #f1f1f1;
      font-size: 14px;
      line-height: 20px;
      box-shadow: 0 3px 5px -1px rgba(0, 0, 0, 0.2), 0 6px 10px 0 rgba(0, 0, 0, 0.14);
    }
    .toast button {
      all: unset;
      cursor: pointer;
      color: #4fc3f7;
      font-weight: 500;
      padding: 8px 12px;
      border-radius: 4px;
      white-space: nowrap;
    }
    @media (max-width: 870px) {
      .badge {
        display: none;
      }
      .view {
        padding: 8px 8px 48px;
      }
    }
  `;
}
if (!customElements.get("demo-app")) customElements.define("demo-app", DemoApp);

// For the browser console and tests.
(window as any).__demo = { examples: EXAMPLES };
