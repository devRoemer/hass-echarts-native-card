// Live demo: the card and its real editor in a page that looks and works like a Home Assistant dashboard.
// Data comes from the dev page's mock hass (dev/mock-hass.ts): simulated sensors, live updates, history and statistics.

import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "./ha-elements";
import "./card-host";
import "./dialogs";

// The card picks up window.echarts, like it does with the integration's ECharts build.
(window as any).echarts = await import("echarts");
await import("../src/index");
await customElements.whenDefined("hass-echarts-native-card");
await import("./app");
document.body.appendChild(document.createElement("demo-app"));
document.getElementById("boot")?.remove();
