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
    // Labels of pies and sankeys: in the text color without ECharts' dark text and white outline, which blur on a
    // dark card.
    pie: { label: { color: text, textBorderWidth: 0 } },
    sankey: { label: { color: text, textBorderWidth: 0 } },
    // Boxes filled with the card's color, not ECharts' white (a white block on a dark card).
    boxplot: { itemStyle: { color: card } },
    categoryAxis: axis,
    valueAxis: axis,
    timeAxis: axis,
    logAxis: axis,
  };
}

/**
 * Replaces each var(--x[, fallback]) in `text` with the computed value of --x, else the fallback. The fallback may
 * contain brackets and further var(): var(--a, rgb(1, 2, 3)), var(--a, var(--b, #fff)).
 */
export function replaceCssVars(text: string, lookup: (name: string) => string): string {
  let out = "";
  let i = 0;
  for (let at = text.indexOf("var(", i); at !== -1; at = text.indexOf("var(", i)) {
    // The closing bracket of this var(), past the brackets of its fallback.
    let depth = 0;
    let comma = -1;
    let end = -1;
    for (let j = at + 3; j < text.length; j++) {
      const c = text[j];
      if (c === "(") depth++;
      else if (c === ")" && --depth === 0) {
        end = j;
        break;
      } else if (c === "," && depth === 1 && comma === -1) comma = j;
    }
    if (end === -1) break;
    const name = text.slice(at + 4, comma === -1 ? end : comma).trim();
    const fallback = comma === -1 ? "" : text.slice(comma + 1, end).trim();
    out += text.slice(i, at) + (lookup(name).trim() || (fallback && replaceCssVars(fallback, lookup)));
    i = end + 1;
  }
  return out + text.slice(i);
}

/** Replaces var(--x[, fallback]) in all strings of `options` with the computed value. */
export function resolveCssVars(options: unknown, el: Element): unknown {
  const css = getComputedStyle(el);
  const lookup = (name: string) => (name.startsWith("--") ? css.getPropertyValue(name) : "");
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (!value.includes("var(")) return value;
      return replaceCssVars(value, lookup);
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
