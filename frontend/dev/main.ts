// Dev page and Playwright target.
// ?bundle=1 loads the production build the way HA does (module URL with ?echarts=, ECharts fetched from the integration URL).
// Without it, the sources are loaded with HMR and ECharts comes from node_modules.
// ?fixture=<name> mounts a single fixture, ?example=<file name> one of examples/*.yaml; ?empty=1 mounts nothing (tests mount via window.__env).
// ?recording=<name> replays dev/recordings/<name>.json, ?lang=de, ?dark=1, ?tz=server&server_tz=<zone>.

import { parse } from "yaml";
import { FIXTURES } from "./fixtures";
import { SHOWCASE } from "./showcase";
import { HaEnv } from "./ha-env";

const EXAMPLES: Record<string, Record<string, unknown>> = Object.fromEntries(
  Object.entries(import.meta.glob("../../examples/*.yaml", { query: "?raw", import: "default", eager: true })).map(([path, text]) => [
    path.split("/").pop()!.replace(/\.yaml$/, ""),
    parse(text as string),
  ]),
);

const params = new URLSearchParams(location.search);

async function loadCard(): Promise<void> {
  if (params.get("bundle")) {
    // ?noecharts=1 simulates "card loaded without the integration": no ?echarts= on the module URL.
    const url = `/hass_echarts_native_card/card/hass-echarts-native-card.js?v=test${params.get("noecharts") ? "" : "&echarts=dev"}`;
    await import(/* @vite-ignore */ url);
  } else {
    (window as any).echarts = await import("echarts");
    await import("../src/index");
  }
  await customElements.whenDefined("hass-echarts-native-card");
}

await loadCard();

const root = document.getElementById("cards")!;
const recordingName = params.get("recording");
const recording = recordingName ? await (await fetch(`./recordings/${recordingName}.json`)).json() : undefined;
const env = new HaEnv(root, {
  timeZoneMode: (params.get("tz") as "local" | "server") ?? "local",
  serverTimeZone: params.get("server_tz") ?? undefined,
  language: params.get("lang") ?? undefined,
  darkMode: !!params.get("dark"),
  recording,
});
(window as any).__env = env;
(window as any).__fixtures = FIXTURES;
(window as any).__examples = EXAMPLES;

function mountAll(): void {
  root.innerHTML = "";
  if (params.get("showcase")) {
    // The README screenshot: an HA-like sections grid with 12 columns.
    Object.assign(root.style, { display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gap: "12px", width: "1180px", alignItems: "start" });
    for (const c of SHOWCASE) {
      const m = env.mount(c.config, { width: "fill" });
      (m.wrapper.parentElement as HTMLElement).style.gridColumn = `span ${c.columns}`;
    }
    return;
  }
  const example = params.get("example");
  if (example) {
    env.mount(EXAMPLES[example], { title: example, width: Number(params.get("width") ?? 420) });
    return;
  }
  const group = (document.getElementById("group") as HTMLSelectElement | null)?.value;
  const only = params.get("fixture");
  for (const f of FIXTURES) {
    if (only && f.name !== only) continue;
    if (group && f.group !== group) continue;
    env.mount(f.config, { ...f.mount, title: `${f.group}: ${f.name}` });
  }
}

if (!params.get("empty")) mountAll();
document.getElementById("group")?.addEventListener("change", mountAll);
document.getElementById("dark")?.addEventListener("change", (e) => env.setDark((e.target as HTMLInputElement).checked));
(window as any).__ready = true;
