// Texts of the card's own UI (editor, warnings, ECharts toolbox) in the HA language. HA's translation files only reach integrations, so
// the card brings its own. Messages that quote config keys stay English, like the YAML they refer to.

import type { HomeAssistant } from "./types";

const EN = {
  "option.span": "Span (e.g. 24h, 7d)",
  "option.span.helper": "Aligned spans like {start: day} can be set in YAML.",
  "option.refresh": "Refresh (live, manual or a duration)",
  "option.time_zone": "Time zone",
  "time_zone.auto": "Like my profile",
  "time_zone.local": "Browser",
  "time_zone.server": "Server",
  "chart.type": "Chart type",
  "series.title": "Series",
  "series.entity": "Entity",
  "series.name": "Name (optional)",
  "series.type": "Draw as",
  "series.add": "Add series",
  "series.remove": "Remove series",
  "series.no_ref": "Series {n}: no ha_entity – edit it in YAML below.",
  "series.like_chart": "{type} (like the chart)",
  "type.line": "Line",
  "type.area": "Area",
  "type.bar": "Bars",
  "type.scatter": "Points",
  "type.custom": "Range",
  "type.boxplot": "Box plot",
  "type.candlestick": "Candlesticks",
  "type.heatmap": "Heatmap",
  "type.pie": "Pie",
  "type.donut": "Donut",
  "type.mixed": "Mixed",
  "echarts.title": "ECharts options",
  "echarts.docs": "docs",
  "echarts.hint": "Use ha_entity where ECharts expects data or a value.",
  "editor.title": "Title",
  "series.color": "Color",
  "series.color_other": "Other: {value}",
  "warn.entity_missing": "entity {entity} not found",
  "warn.echarts_missing": "ECharts is not installed. Add the hass-echarts-native-card integration (Settings → Devices & services) or set echarts_url.",
  "warn.echarts_not_defined": "{url} did not define window.echarts",
  "warn.echarts_url_ignored": "echarts_url {url} ignored: ECharts was already loaded from {loaded} (one version per page)",
  "toolbox.zoom": "Zoom into selection",
  "toolbox.back": "Undo zoom",
  "toolbox.restore": "Reset zoom",
  "toolbox.saveAsImage": "Download image",
};

export type TextKey = keyof typeof EN;

const DE: Record<TextKey, string> = {
  "option.span": "Zeitraum (z. B. 24h, 7d)",
  "option.span.helper": "Ausgerichtete Zeiträume wie {start: day} gehen im YAML.",
  "option.refresh": "Aktualisierung (live, manual oder eine Dauer)",
  "option.time_zone": "Zeitzone",
  "time_zone.auto": "Wie in meinem Profil",
  "time_zone.local": "Browser",
  "time_zone.server": "Server",
  "chart.type": "Diagrammtyp",
  "series.title": "Datenreihen",
  "series.entity": "Entität",
  "series.name": "Name (optional)",
  "series.type": "Darstellen als",
  "series.add": "Datenreihe hinzufügen",
  "series.remove": "Datenreihe entfernen",
  "series.no_ref": "Datenreihe {n}: kein ha_entity – im YAML unten bearbeiten.",
  "series.like_chart": "{type} (wie Diagramm)",
  "type.line": "Linie",
  "type.area": "Fläche",
  "type.bar": "Balken",
  "type.scatter": "Punkte",
  "type.custom": "Bereich",
  "type.boxplot": "Boxplot",
  "type.candlestick": "Kerzen",
  "type.heatmap": "Heatmap",
  "type.pie": "Kuchen",
  "type.donut": "Ring",
  "type.mixed": "Gemischt",
  "echarts.title": "ECharts-Optionen",
  "echarts.docs": "Doku",
  "echarts.hint": "ha_entity steht überall, wo ECharts Daten oder einen Wert erwartet.",
  "editor.title": "Titel",
  "series.color": "Farbe",
  "series.color_other": "Andere: {value}",
  "warn.entity_missing": "Entität {entity} nicht gefunden",
  "warn.echarts_missing": "ECharts ist nicht installiert. Füge die Integration hass-echarts-native-card hinzu (Einstellungen → Geräte & Dienste) oder setze echarts_url.",
  "warn.echarts_not_defined": "{url} hat kein window.echarts bereitgestellt",
  "warn.echarts_url_ignored": "echarts_url {url} wird ignoriert: ECharts wurde schon von {loaded} geladen (eine Version pro Seite)",
  "toolbox.zoom": "Auswahl vergrößern",
  "toolbox.back": "Zoom rückgängig",
  "toolbox.restore": "Zoom zurücksetzen",
  "toolbox.saveAsImage": "Bild herunterladen",
};

export const TEXTS: Record<string, Record<TextKey, string>> = { en: EN, de: DE };

/** The text in the HA language (de-CH → de), English otherwise; {name} is replaced from `vars`. */
export function localize(hass: HomeAssistant | undefined, key: TextKey, vars: Record<string, string | number> = {}): string {
  const lang = (hass?.locale?.language ?? hass?.language ?? "en").split("-")[0];
  const text = (TEXTS[lang] ?? EN)[key] ?? EN[key];
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** ECharts' toolbox texts (locale.toolbox) in the HA language. */
export function toolboxTexts(hass: HomeAssistant | undefined): Record<string, unknown> {
  return {
    dataZoom: { title: { zoom: localize(hass, "toolbox.zoom"), back: localize(hass, "toolbox.back") } },
    restore: { title: localize(hass, "toolbox.restore") },
    saveAsImage: { title: localize(hass, "toolbox.saveAsImage") },
  };
}

/** Whether a text exists for a key (chart types without a name show their ECharts name). */
export const hasText = (key: string): key is TextKey => key in EN;
