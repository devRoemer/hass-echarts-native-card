// Holds one card the way HA's hui-card does: creates it, sets config and hass, sizes it like the sections view
// (rows of 56 px, 8 px gap) and shows HA's error card when the config is rejected.

import { stringify } from "yaml";
import type { HomeAssistant } from "../src/types";

export const CARD_TYPE = "custom:hass-echarts-native-card";
export const CARD_TAG = "hass-echarts-native-card";
export type CardConfig = Record<string, any>;

const ROW = 56;
const GAP = 8;
const MDI_ALERT = "M13,13H11V7H13M13,17H11V15H13M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z";

export class DemoCard extends HTMLElement {
  private _config?: CardConfig;
  private _hass?: HomeAssistant;
  private card?: any;
  /** Title of the error card (in the language of the shell). */
  errorTitle = "Configuration error";

  connectedCallback(): void {
    this.style.display = "block";
  }

  set hass(hass: HomeAssistant | undefined) {
    this._hass = hass;
    if (this.card && hass) this.card.hass = hass;
  }

  get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  set config(config: CardConfig | undefined) {
    if (config === this._config) return;
    this._config = config;
    this.build();
  }

  get config(): CardConfig | undefined {
    return this._config;
  }

  private build(): void {
    const config = this._config;
    if (!config) return;
    try {
      if (config.type !== CARD_TYPE) throw new Error(`Custom element doesn't exist: ${String(config.type ?? "").replace(/^custom:/, "")}`);
      const fresh = !this.card;
      const card = this.card ?? document.createElement(CARD_TAG);
      card.setConfig(config);
      if (fresh) {
        if (this._hass) card.hass = this._hass;
        this.replaceChildren(card);
        this.card = card;
      }
      this.size();
    } catch (e) {
      this.card?.remove();
      this.card = undefined;
      this.style.height = "";
      this.showError((e as Error).message, config);
    }
  }

  /** Like the sections view: a number of rows from getGridOptions, or the card's own height for "auto". */
  private size(): void {
    const rows = this.card?.getGridOptions?.().rows;
    if (typeof rows === "number") {
      this.style.height = `${rows * ROW + (rows - 1) * GAP}px`;
      this.card.style.height = "100%";
    } else {
      this.style.height = "";
      this.card.style.height = "";
    }
  }

  /** HA's error card: what went wrong and the config it came from. */
  private showError(message: string, config: CardConfig): void {
    const box = document.createElement("div");
    Object.assign(box.style, {
      boxSizing: "border-box",
      padding: "16px",
      borderRadius: "12px",
      border: "1px solid var(--error-color)",
      background: "rgba(var(--rgb-error-color), 0.12)",
      color: "var(--primary-text-color)",
      fontSize: "14px",
    });
    box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--error-color);margin-bottom:4px"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="${MDI_ALERT}"></path></svg><b></b></div><div class="msg"></div><pre style="margin:8px 0 0;max-height:200px;overflow:auto;font-size:12px;opacity:.8"></pre>`;
    box.querySelector("b")!.textContent = this.errorTitle;
    box.querySelector(".msg")!.textContent = message;
    box.querySelector("pre")!.textContent = stringify(config, { lineWidth: 0 });
    this.replaceChildren(box);
  }
}
if (!customElements.get("demo-card")) customElements.define("demo-card", DemoCard);
