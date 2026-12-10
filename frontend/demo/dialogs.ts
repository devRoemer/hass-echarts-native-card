// The dialogs of the dashboard: "Add to dashboard" (card picker), the card's "Edit" dialog with the real card editor
// and live preview, and a small more-info dialog for tap and hold actions.

import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { mdiClose, mdiCodeBraces, mdiFormTextbox, mdiHelpCircleOutline, mdiMagnify } from "@mdi/js";
import { CARD_TAG, CARD_TYPE, type CardConfig } from "./card-host";
import { entityIcon, icon } from "./ha-elements";
import { t } from "./i18n";
import type { HassEntity, HomeAssistant } from "../src/types";

const HELP = "https://github.com/devRoemer/hass-echarts-native-card/wiki/The-editor";

export interface Example {
  name: string;
  title: string;
  description: string;
  config: CardConfig;
  image: { light: string; dark: string };
}

/** HA's dialog: rounded surface on a scrim, header with close button, scrolling content, footer with buttons. */
export const dialogStyles = css`
  :host {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
  }
  .scrim {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.32);
    animation: fade 0.15s ease-out;
  }
  .dialog {
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--card-background-color);
    color: var(--primary-text-color);
    border-radius: 24px;
    box-shadow: 0 11px 15px -7px rgba(0, 0, 0, 0.2), 0 24px 38px 3px rgba(0, 0, 0, 0.14), 0 9px 46px 8px rgba(0, 0, 0, 0.12);
    max-height: calc(100vh - 48px);
    max-height: calc(100dvh - 48px);
    width: min(560px, calc(100vw - 32px));
    animation: pop 0.18s ease-out;
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 12px 12px 8px;
    flex: none;
  }
  header h2 {
    flex: 1;
    margin: 0 8px;
    font-size: 22px;
    font-weight: 400;
    line-height: 28px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  header a {
    color: inherit;
  }
  .body {
    overflow: auto;
    padding: 0 24px 24px;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 24px 16px;
    border-top: 1px solid var(--divider-color);
    flex: none;
  }
  .spacer {
    flex: 1;
  }
  .btn {
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: 0.1px;
    height: 40px;
    padding: 0 16px;
    border-radius: 20px;
    border: 0;
    cursor: pointer;
    background: none;
    color: var(--primary-color);
    transition: background 0.15s, box-shadow 0.15s;
  }
  .btn:hover {
    background: rgba(var(--rgb-primary-color), 0.08);
  }
  .btn.filled {
    background: var(--primary-color);
    color: var(--text-primary-color, #fff);
    padding: 0 24px;
  }
  .btn.filled:hover {
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
    background: var(--primary-color);
  }
  .btn:disabled {
    opacity: 0.38;
    cursor: default;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  @media (max-width: 870px) {
    :host .dialog {
      width: 100vw;
      height: 100vh;
      height: 100dvh;
      max-height: none;
      border-radius: 0;
    }
  }
`;

abstract class DemoDialog extends LitElement {
  static override properties = { hass: { attribute: false }, lang: {} };
  declare hass: HomeAssistant;
  declare lang: string;

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.defaultPrevented) this.cancel();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
  }

  protected cancel(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }

  protected header(title: string, extra: unknown = nothing) {
    return html`<header>
      <ha-icon-button .path=${mdiClose} .label=${t(this.lang, "close")} @click=${() => this.cancel()}></ha-icon-button>
      <h2>${title}</h2>
      ${extra}
    </header>`;
  }
}

/** HA's hui-dialog-edit-card: the card's own editor (or YAML) on the left, the live card on the right. */
export class DemoEditDialog extends DemoDialog {
  static override properties = {
    ...DemoDialog.properties,
    config: { attribute: false },
    _config: { state: true },
    _code: { state: true },
    _yamlError: { state: true },
    _editor: { state: true },
  };
  declare config: CardConfig;
  declare _config: CardConfig;
  declare _code: boolean;
  declare _yamlError: boolean;
  declare _editor?: HTMLElement & { hass: HomeAssistant; setConfig(c: CardConfig): void };

  constructor() {
    super();
    this._code = false;
    this._yamlError = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this._config = this.config;
    this.loadEditor();
  }

  private async loadEditor(): Promise<void> {
    const Card = customElements.get(CARD_TAG) as any;
    const editor = await Card.getConfigElement();
    editor.hass = this.hass;
    editor.setConfig(this._config);
    editor.addEventListener("config-changed", (e: CustomEvent) => {
      e.stopPropagation();
      this._config = e.detail.config;
      // Like HA's element editor: the new config goes back into the editor.
      editor.setConfig(this._config);
    });
    this._editor = editor;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && this._editor) this._editor.hass = this.hass;
  }

  private toggleCode(): void {
    if (this._code) {
      if (this._yamlError) return;
      this._editor?.setConfig(this._config);
    }
    this._code = !this._code;
    this._yamlError = false;
  }

  private yamlChanged(e: CustomEvent): void {
    e.stopPropagation();
    const { value, isValid } = e.detail;
    if (!isValid || !value || typeof value !== "object" || Array.isArray(value)) {
      this._yamlError = true;
      return;
    }
    this._yamlError = false;
    this._config = value;
  }

  private save(): void {
    this.dispatchEvent(new CustomEvent("save", { detail: { config: this._config } }));
  }

  protected override render() {
    const lang = this.lang;
    return html`
      <div class="scrim" @click=${() => this.cancel()}></div>
      <div class="dialog" role="dialog" aria-modal="true" aria-label=${t(lang, "config_title")}>
        ${this.header(
          t(lang, "config_title"),
          html`<a href=${HELP} target="_blank" rel="noreferrer"><ha-icon-button .path=${mdiHelpCircleOutline} .label=${t(lang, "help")}></ha-icon-button></a>`,
        )}
        <div class="content">
          <div class="editor">
            ${this._code
              ? html`<ha-yaml-editor .hass=${this.hass} .defaultValue=${this._config} @value-changed=${this.yamlChanged}></ha-yaml-editor>
                  ${this._yamlError ? html`<p class="error">${t(lang, "yaml_invalid")}</p>` : nothing}`
              : (this._editor ?? html`<div class="loading"></div>`)}
          </div>
          <div class="preview">
            <demo-card .errorTitle=${t(lang, "config_error")} .hass=${this.hass} .config=${this._config}></demo-card>
          </div>
        </div>
        <footer>
          <button class="btn wide" @click=${this.toggleCode} ?disabled=${this._code && this._yamlError}>
            ${t(lang, this._code ? "show_visual" : "show_code")}
          </button>
          <ha-icon-button
            class="narrow"
            .path=${this._code ? mdiFormTextbox : mdiCodeBraces}
            .label=${t(lang, this._code ? "show_visual" : "show_code")}
            .disabled=${this._code && this._yamlError}
            @click=${this.toggleCode}
          ></ha-icon-button>
          <span class="spacer"></span>
          <button class="btn" @click=${() => this.cancel()}>${t(lang, "cancel")}</button>
          <button class="btn filled" @click=${this.save} ?disabled=${this._yamlError}>${t(lang, "save")}</button>
        </footer>
      </div>
    `;
  }

  static override styles = [
    dialogStyles,
    css`
      .dialog {
        width: min(1100px, calc(100vw - 48px));
        height: min(860px, calc(100vh - 48px));
      }
      .content {
        flex: 1;
        min-height: 0;
        display: flex;
        border-top: 1px solid var(--divider-color);
      }
      .editor {
        flex: 1 1 0;
        min-width: 0;
        overflow: auto;
        padding: 16px 24px 24px;
      }
      .preview {
        flex: 1 1 0;
        min-width: 0;
        overflow: auto;
        padding: 24px;
        background: var(--primary-background-color);
        border-left: 1px solid var(--divider-color);
      }
      .preview demo-card {
        max-width: 560px;
        margin: 0 auto;
      }
      .error {
        color: var(--error-color);
        margin: 8px 0 0;
      }
      .loading {
        height: 200px;
      }
      .narrow {
        display: none;
        color: var(--primary-color);
      }
      @media (max-width: 870px) {
        .content {
          flex-direction: column;
          overflow: auto;
        }
        .preview {
          order: -1;
        }
        .wide {
          display: none;
        }
        .narrow {
          display: inline-flex;
        }
        .editor,
        .preview {
          flex: none;
          overflow: visible;
        }
        .preview {
          border-left: 0;
          border-bottom: 1px solid var(--divider-color);
          padding: 16px;
        }
        footer {
          padding: 8px 12px 12px;
        }
      }
    `,
  ];
}
if (!customElements.get("demo-edit-dialog")) customElements.define("demo-edit-dialog", DemoEditDialog);

/** HA's "Add to dashboard" dialog: the card in the custom cards section, and the repository's examples to start from. */
export class DemoCardPicker extends DemoDialog {
  static override properties = { ...DemoDialog.properties, examples: { attribute: false }, dark: { type: Boolean }, _filter: { state: true } };
  declare examples: Example[];
  declare dark: boolean;
  declare _filter: string;
  private stub?: CardConfig;

  constructor() {
    super();
    this._filter = "";
  }

  private pick(config: CardConfig): void {
    this.dispatchEvent(new CustomEvent("pick", { detail: { config: structuredClone(config) } }));
  }

  protected override render() {
    const lang = this.lang;
    const Card = customElements.get(CARD_TAG) as any;
    this.stub ??= { type: CARD_TYPE, ...Card.getStubConfig(this.hass) };
    const f = this._filter.trim().toLowerCase();
    const match = (...texts: string[]) => !f || texts.some((x) => x.toLowerCase().includes(f));
    const showCard = match("ECharts Native Card", t(lang, "card_description"));
    const examples = this.examples.filter((e) => match(e.title, e.description, e.name));
    return html`
      <div class="scrim" @click=${() => this.cancel()}></div>
      <div class="dialog" role="dialog" aria-modal="true" aria-label=${t(lang, "picker_title")}>
        ${this.header(t(lang, "picker_title"))}
        <div class="tabs"><span class="tab active">${t(lang, "by_card")}</span></div>
        <div class="body">
          <label class="search">
            ${icon(mdiMagnify)}
            <input
              placeholder=${t(lang, "search_cards")}
              .value=${this._filter}
              @input=${(e: InputEvent) => (this._filter = (e.target as HTMLInputElement).value)}
            />
          </label>
          ${showCard
            ? html`<h3>${t(lang, "custom_cards")}</h3>
                <div class="grid">
                  <button class="tile" @click=${() => this.pick(this.stub!)}>
                    <div class="name">ECharts Native Card</div>
                    <div class="desc">${t(lang, "card_description")}</div>
                    <div class="live"><demo-card .hass=${this.hass} .config=${this.stub}></demo-card></div>
                  </button>
                </div>`
            : nothing}
          ${examples.length
            ? html`<h3>${t(lang, "examples")}</h3>
                <div class="grid">
                  ${examples.map(
                    (e) => html`<button class="tile" @click=${() => this.pick(e.config)}>
                      <div class="name">${e.title}</div>
                      <div class="desc">${e.description}</div>
                      <img src=${this.dark ? e.image.dark : e.image.light} alt="" loading="lazy" />
                    </button>`,
                  )}
                </div>`
            : nothing}
        </div>
      </div>
    `;
  }

  static override styles = [
    dialogStyles,
    css`
      .dialog {
        width: min(1000px, calc(100vw - 48px));
        height: min(860px, calc(100vh - 48px));
      }
      .tabs {
        display: flex;
        padding: 0 24px;
        border-bottom: 1px solid var(--divider-color);
      }
      .tab {
        padding: 12px 16px;
        font-weight: 500;
        font-size: 14px;
      }
      .tab.active {
        color: var(--primary-color);
        box-shadow: inset 0 -3px 0 var(--primary-color);
      }
      .body {
        padding-top: 16px;
      }
      .search {
        display: flex;
        align-items: center;
        gap: 12px;
        height: 56px;
        padding: 0 16px;
        border-radius: 28px;
        background: var(--input-fill-color);
        color: var(--secondary-text-color);
        cursor: text;
      }
      .search input {
        flex: 1;
        border: 0;
        outline: 0;
        background: none;
        font: inherit;
        font-size: 16px;
        color: var(--primary-text-color);
      }
      h3 {
        font-size: 14px;
        font-weight: 500;
        color: var(--secondary-text-color);
        margin: 24px 0 12px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
        gap: 12px;
      }
      .tile {
        all: unset;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px;
        border: 1px solid var(--divider-color);
        border-radius: 12px;
        background: var(--card-background-color);
        cursor: pointer;
        transition: box-shadow 0.15s, border-color 0.15s;
      }
      .tile:hover,
      .tile:focus-visible {
        border-color: var(--primary-color);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
      }
      .name {
        font-size: 16px;
        font-weight: 500;
      }
      .desc {
        font-size: 13px;
        line-height: 18px;
        color: var(--secondary-text-color);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        min-height: 36px;
      }
      .live {
        margin-top: 8px;
        pointer-events: none;
      }
      img {
        margin-top: 8px;
        width: 100%;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
      }
    `,
  ];
}
if (!customElements.get("demo-card-picker")) customElements.define("demo-card-picker", DemoCardPicker);

/** What HA opens for tap_action more-info: name, state and its history (drawn by this card). */
export class DemoMoreInfo extends DemoDialog {
  static override properties = { ...DemoDialog.properties, entityId: {} };
  declare entityId: string;
  private chart?: CardConfig;

  protected override render() {
    const s: HassEntity | undefined = this.hass.states[this.entityId];
    const name = s?.attributes.friendly_name ?? this.entityId;
    const numeric = s && Number.isFinite(Number(s.state));
    this.chart ??= {
      type: CARD_TYPE,
      height: 200,
      echarts: { grid: { top: 16, left: 8, right: 16, bottom: 8 }, series: [{ type: "line", areaStyle: {}, data: { ha_entity: this.entityId } }] },
    };
    const changed = s ? new Date(s.last_changed) : undefined;
    const ago = changed ? Math.round((changed.getTime() - Date.now()) / 60000) : 0;
    const rtf = new Intl.RelativeTimeFormat(this.lang, { numeric: "auto" });
    return html`
      <div class="scrim" @click=${() => this.cancel()}></div>
      <div class="dialog" role="dialog" aria-modal="true" aria-label=${name}>
        ${this.header(name)}
        <div class="body">
          <div class="state">
            <span class="ic">${icon(entityIcon(s), 32)}</span>
            <div>
              <div class="value">${s ? (this.hass.formatEntityState?.(s) ?? s.state) : "—"}</div>
              <div class="sub">${t(this.lang, "last_changed")}: ${Math.abs(ago) < 60 ? rtf.format(ago, "minute") : rtf.format(Math.round(ago / 60), "hour")}</div>
            </div>
          </div>
          ${numeric ? html`<demo-card .hass=${this.hass} .config=${this.chart}></demo-card>` : nothing}
          <p class="hint">${t(this.lang, "more_info_hint")}</p>
        </div>
      </div>
    `;
  }

  static override styles = [
    dialogStyles,
    css`
      .dialog {
        width: min(520px, calc(100vw - 32px));
      }
      .state {
        display: flex;
        align-items: center;
        gap: 16px;
        margin: 8px 0 16px;
      }
      .ic {
        display: grid;
        place-items: center;
        width: 56px;
        height: 56px;
        border-radius: 50%;
        background: rgba(var(--rgb-primary-color), 0.12);
        color: var(--primary-color);
      }
      .value {
        font-size: 32px;
        line-height: 40px;
      }
      .sub,
      .hint {
        color: var(--secondary-text-color);
        font-size: 14px;
      }
      .hint {
        margin: 16px 0 0;
      }
      @media (max-width: 870px) {
        :host .dialog {
          height: auto;
          width: calc(100vw - 32px);
          border-radius: 24px;
        }
      }
    `,
  ];
}
if (!customElements.get("demo-more-info")) customElements.define("demo-more-info", DemoMoreInfo);
