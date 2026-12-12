// Loads ECharts at runtime. It comes from the integration, `echarts_url` or the page.

declare global {
  interface Window {
    echarts?: any;
  }
}

/** Folder the integration serves the installed ECharts versions from, one file per version. Must match const.py. */
export const INTEGRATION_ECHARTS_DIR = "/hass_echarts_native_card/echarts";

/** URL of one installed version: each version has its own file, so a URL never changes its content. */
export const integrationEChartsUrl = (version: string): string => `${INTEGRATION_ECHARTS_DIR}/echarts-${encodeURIComponent(version)}.js`;

let loading: Promise<any> | undefined;
let loadedFrom: string | undefined;

/**
 * The ECharts version the integration installed, passed as ?echarts=… on the card's module URL. The entry module
 * reads it from its own URL: this module sits in a chunk whose URL carries no query.
 */
let integrationVersion: string | undefined;

/** The ?echarts=… of a module URL (undefined without one). */
export function echartsVersionOf(moduleUrl: string): string | undefined {
  try {
    return new URL(moduleUrl).searchParams.get("echarts") ?? undefined;
  } catch {
    return undefined;
  }
}

export function setIntegrationEChartsVersion(version: string | undefined): void {
  integrationVersion = version;
}

export function defaultEChartsUrl(): string | undefined {
  return integrationVersion ? integrationEChartsUrl(integrationVersion) : undefined;
}

function injectScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      // A retry adds a new script element.
      script.remove();
      reject(new EChartsLoadError("load_failed", `could not load ECharts from ${url}`, url));
    };
    document.head.appendChild(script);
  });
}

/**
 * Loads an ECharts build and returns it, leaving a `window.echarts` another card relies on in place. The build sets
 * the global while it runs; the load event fires right after, in the same task, so the other card's ECharts is back
 * before any other code runs, and is never missing while ours loads.
 */
async function loadScriptKeepingGlobal(url: string): Promise<any> {
  const previous = window.echarts;
  await injectScript(url);
  const ours = window.echarts;
  if (previous) window.echarts = previous;
  if (!ours || ours === previous) throw new EChartsLoadError("not_defined", `${url} did not define window.echarts`, url);
  return ours;
}

/** Loading failed in a way the card explains in the HA language. */
export class EChartsLoadError extends Error {
  constructor(
    readonly code: "missing" | "not_defined" | "load_failed",
    message: string,
    readonly url?: string,
  ) {
    super(message);
  }
}

export interface LoadResult {
  echarts: any;
  /** Set when this card asked for a different URL than the one already loaded: its echarts_url and where ECharts came from. */
  ignored?: { url: string; loaded: string };
}

export async function loadECharts(echartsUrl?: string): Promise<LoadResult> {
  const wanted = echartsUrl ?? defaultEChartsUrl();
  if (!loading) {
    // echarts_url, then the integration's version; an ECharts some other card put on the page is only the
    // fallback, so the version the user picked is the one in use.
    if (wanted) {
      loadedFrom = wanted;
      loading = loadScriptKeepingGlobal(wanted);
      loading.catch(() => {
        loading = undefined;
        loadedFrom = undefined;
      });
    } else if (window.echarts) {
      loading = Promise.resolve(window.echarts);
      loadedFrom = "page";
    } else {
      throw new EChartsLoadError(
        "missing",
        "ECharts is not installed. Add the hass-echarts-native-card integration (Settings → Devices & services) or set echarts_url.",
      );
    }
  }
  const echarts = await loading;
  const ignored = echartsUrl && loadedFrom !== "page" && loadedFrom !== echartsUrl ? { url: echartsUrl, loaded: loadedFrom! } : undefined;
  return { echarts, ignored };
}
