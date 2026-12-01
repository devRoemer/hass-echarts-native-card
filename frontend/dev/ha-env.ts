// A small stand-in for the HA frontend around a card: theme variables, <ha-card>, sections grid / masonry / panel
// layouts, `hass` updates and the `hass-action` event. Used by the dev pages and the Playwright tests.

import { MockHass, type MockOptions } from "./mock-hass";

const THEME_LIGHT: Record<string, string> = {
  "--primary-text-color": "#141414",
  "--secondary-text-color": "#5e5e5e",
  "--divider-color": "#e0e0e0",
  "--card-background-color": "#ffffff",
  "--primary-background-color": "#fafafa",
  "--primary-color": "#009ac7",
  "--warning-color": "#ffa600",
  "--error-color": "#db4437",
  "--rgb-warning-color": "255, 166, 0",
  "--rgb-error-color": "219, 68, 55",
};
const THEME_DARK: Record<string, string> = {
  ...THEME_LIGHT,
  "--primary-text-color": "#e1e1e1",
  "--secondary-text-color": "#9b9b9b",
  "--divider-color": "rgba(225, 225, 225, 0.12)",
  "--card-background-color": "#1c1c1c",
  "--primary-background-color": "#111111",
};

/** Same host styles as HA's <ha-card>. */
class HaCard extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      :host {
        background: var(--ha-card-background, var(--card-background-color, white));
        box-shadow: var(--ha-card-box-shadow, none);
        box-sizing: border-box;
        border-radius: var(--ha-card-border-radius, 12px);
        border-width: var(--ha-card-border-width, 1px);
        border-style: solid;
        border-color: var(--ha-card-border-color, var(--divider-color, #e0e0e0));
        color: var(--primary-text-color);
        display: block;
        position: relative;
      }
    </style><slot></slot>`;
  }
}
if (!customElements.get("ha-card")) customElements.define("ha-card", HaCard);

export type Layout = "masonry" | "sections" | "panel";

export interface MountOptions {
  layout?: Layout;
  /** Sections view: grid rows (56 px each, 8 px gap) and columns (of 12). */
  rows?: number;
  columns?: number;
  /** Width of the column the card lives in; "fill" takes the width of the surrounding grid cell. */
  width?: number | "fill";
  title?: string;
}

export interface Mounted {
  el: any;
  wrapper: HTMLElement;
  error?: string;
}

export class HaEnv {
  mock: MockHass;
  actions: unknown[] = [];
  private cards: any[] = [];

  constructor(
    private root: HTMLElement,
    options: MockOptions = {},
  ) {
    this.mock = new MockHass(options);
    this.applyTheme(!!options.darkMode);
    this.mock.onUpdate((h) => this.cards.forEach((c) => (c.hass = h)));
    window.addEventListener("hass-action", (e) => this.actions.push((e as CustomEvent).detail));
  }

  private applyTheme(dark: boolean): void {
    const vars = dark ? THEME_DARK : THEME_LIGHT;
    for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
    document.body.style.background = "var(--primary-background-color)";
    document.body.style.color = "var(--primary-text-color)";
  }

  setDark(dark: boolean): void {
    this.applyTheme(dark);
    this.mock.set({ darkMode: dark });
  }

  /** Creates the card the way HA does: createElement, setConfig, hass, then attach. */
  mount(config: Record<string, unknown>, o: MountOptions = {}): Mounted {
    const layout = o.layout ?? "masonry";
    const section = document.createElement("section");
    section.className = "fixture";
    if (o.title) {
      const h = document.createElement("h3");
      h.textContent = o.title;
      section.appendChild(h);
    }
    const wrapper = document.createElement("div");
    wrapper.dataset.layout = layout;
    const width = o.width === "fill" ? "100%" : `${o.width ?? 480}px`;
    if (layout === "sections") {
      // HA sections: 12 columns, 56 px rows, 8 px gaps; the card fills its grid cell.
      const rows = o.rows ?? 4;
      Object.assign(wrapper.style, {
        display: "grid",
        gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
        gridAutoRows: "56px",
        gap: "8px",
        width,
      });
      const cell = document.createElement("div");
      cell.className = "cell";
      Object.assign(cell.style, { gridColumn: `span ${o.columns ?? 12}`, gridRow: `span ${rows}`, height: "100%" });
      wrapper.appendChild(cell);
    } else if (layout === "panel") {
      Object.assign(wrapper.style, { width, height: "400px", display: "flex", flexDirection: "column" });
    } else {
      Object.assign(wrapper.style, { width, display: "flex", flexDirection: "column", gap: "8px" });
    }
    section.appendChild(wrapper);
    this.root.appendChild(section);

    const el = document.createElement("hass-echarts-native-card") as any;
    try {
      el.setConfig({ type: "custom:hass-echarts-native-card", ...config });
    } catch (e) {
      // HA replaces the card with an error card showing this message.
      const err = document.createElement("div");
      err.className = "config-error";
      err.textContent = (e as Error).message;
      wrapper.appendChild(err);
      return { el: undefined, wrapper, error: (e as Error).message };
    }
    el.hass = this.mock.hass;
    (wrapper.querySelector(".cell") ?? wrapper).appendChild(el);
    if (layout === "panel") el.style.flex = "1";
    this.cards.push(el);
    return { el, wrapper };
  }

  unmount(m: Mounted): void {
    m.el?.remove();
    this.cards = this.cards.filter((c) => c !== m.el);
  }
}
