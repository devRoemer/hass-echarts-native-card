import { defaultEChartsUrl, echartsVersionOf, loadECharts, setIntegrationEChartsVersion } from "./echarts-loader";
import { CARD_TAG, CARD_VERSION, HassEChartsNativeCard } from "./card";

// The integration loads this module as …/hass-echarts-native-card.js?v=…&echarts=<version>.
setIntegrationEChartsVersion(echartsVersionOf(import.meta.url));

// With the integration, start fetching ECharts right away instead of when the first card renders.
if (defaultEChartsUrl()) loadECharts().catch(() => undefined);

declare global {
  interface Window {
    customCards?: { type: string; name: string; description: string; preview?: boolean; documentationURL?: string }[];
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, HassEChartsNativeCard);
  window.customCards = window.customCards ?? [];
  window.customCards.push({
    type: CARD_TAG,
    name: "ECharts Native Card",
    description: "ECharts options 1:1, fed with Home Assistant data",
    preview: true,
  });
  console.info(`%c hass-echarts-native-card %c ${CARD_VERSION} `, "background:#1e88e5;color:#fff", "background:#424242;color:#fff");
}
