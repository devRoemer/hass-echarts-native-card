import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CARD_DIR = resolve(__dirname, "../custom_components/hass_echarts_native_card/frontend");
const ECHARTS_BUNDLE = resolve(__dirname, "node_modules/echarts/dist/echarts.min.js");

/** Serves the same URLs the integration registers, so ?bundle=1 loads the card exactly like Home Assistant. */
function integrationPaths(): Plugin {
  return {
    name: "integration-paths",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        let file: string | undefined;
        if (path.startsWith("/hass_echarts_native_card/card/")) file = resolve(CARD_DIR, path.slice("/hass_echarts_native_card/card/".length));
        else if (/^\/hass_echarts_native_card\/echarts\/echarts-[^/]+\.js$/.test(path)) file = ECHARTS_BUNDLE;
        if (!file) return next();
        try {
          const body = readFileSync(file);
          res.setHeader("Content-Type", "text/javascript");
          res.end(body);
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}

// Dev harness: dev/index.html with a mock hass.
export default defineConfig({
  root: "dev",
  plugins: [integrationPaths()],
  server: { port: 5178, strictPort: true, fs: { allow: [".."] } },
  build: { target: "es2022" },
  oxc: { target: "es2022" },
  optimizeDeps: { rolldownOptions: { transform: { target: "es2022" } } },
});
