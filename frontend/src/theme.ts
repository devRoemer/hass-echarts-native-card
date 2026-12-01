// HA theme → an ECharts theme, and resolution of CSS variables (ECharts paints colors itself, where var() does not work).

/**
 * The ECharts theme for the card: text, axes, legend and tooltip in HA colors. A theme sits below the options, so
 * whatever the user sets wins; it covers every axis of a chart, also several x or y axes.
 */
export function echartsTheme(el: Element, darkMode: boolean): Record<string, any> {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const text = v("--primary-text-color", darkMode ? "#e1e1e1" : "#212121");
  const secondary = v("--secondary-text-color", darkMode ? "#9b9b9b" : "#727272");
  const divider = v("--divider-color", darkMode ? "rgba(225,225,225,.12)" : "rgba(0,0,0,.12)");
  const card = v("--ha-card-background", v("--card-background-color", darkMode ? "#1c1c1c" : "#ffffff"));
  const fontFamily = css.fontFamily || "inherit";
  const axis = {
    axisLine: { lineStyle: { color: divider } },
    axisTick: { lineStyle: { color: divider } },
    axisLabel: { color: secondary },
    splitLine: { lineStyle: { color: divider } },
    nameTextStyle: { color: secondary },
  };
  return {
    backgroundColor: "transparent",
    textStyle: { fontFamily, color: secondary },
    // Like the headers of HA's own cards: regular weight in the secondary text color, not ECharts' bold 18 px.
    title: { textStyle: { color: secondary, fontSize: 16, fontWeight: 400 }, subtextStyle: { color: secondary } },
    // Small round markers like HA's own charts, instead of ECharts' 25 px line with a ring.
    legend: {
      icon: "circle",
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 12,
      // Some room to the card's edges, like Apex.
      padding: [5, 20],
      textStyle: { color: text },
      pageTextStyle: { color: secondary },
      pageIconColor: secondary,
      pageIconInactiveColor: divider,
    },
    tooltip: { backgroundColor: card, borderColor: divider, textStyle: { color: text } },
    toolbox: { iconStyle: { borderColor: secondary }, emphasis: { iconStyle: { borderColor: text } } },
    dataZoom: { textStyle: { color: secondary }, borderColor: divider },
    // Radar and gauge bring their own light grays; in HA colors they also fit the dark theme.
    radar: {
      axisName: { color: secondary },
      axisLine: { lineStyle: { color: divider } },
      splitLine: { lineStyle: { color: divider } },
      splitArea: { areaStyle: { color: ["transparent"] } },
    },
    gauge: {
      axisLine: { lineStyle: { color: [[1, divider]] } },
      axisTick: { lineStyle: { color: secondary } },
      splitLine: { lineStyle: { color: secondary } },
      axisLabel: { color: secondary },
      title: { color: secondary },
      detail: { color: text },
    },
    categoryAxis: axis,
    valueAxis: axis,
    timeAxis: axis,
    logAxis: axis,
  };
}

const VAR_RE = /var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g;

/** Replaces var(--x[, fallback]) in all strings of `options` with the computed value. */
export function resolveCssVars(options: unknown, el: Element): unknown {
  const css = getComputedStyle(el);
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (!value.includes("var(")) return value;
      return value.replace(VAR_RE, (_m, name: string, fallback?: string) => css.getPropertyValue(name).trim() || fallback?.trim() || "");
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = walk(v);
      return out;
    }
    return value;
  };
  return walk(options);
}
