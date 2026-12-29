/// <reference types="vitest/config" />
import { defineConfig, transformWithEsbuild } from "vite";

export default defineConfig({
  plugins: [
    {
      // Vite keeps whitespace in ES library builds; the card HACS ships is fully minified (licenses kept).
      name: "minify-card",
      apply: "build",
      // generateBundle runs after Vite's own minify step, which would re-add the whitespace.
      async generateBundle(_options, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === "chunk") chunk.code = (await transformWithEsbuild(chunk.code, chunk.fileName, { minify: true, target: "es2022", legalComments: "eof" })).code;
        }
      },
    },
  ],
  build: {
    outDir: "../custom_components/hass_echarts_native_card/frontend",
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "hass-echarts-native-card.js",
    },
    rollupOptions: {
      output: {
        // The editor is a chunk of its own, loaded only when a card is edited. Everything else the card needs is in
        // one "core" chunk that the entry and the editor both import by its hashed file name: the editor must not
        // import the entry itself, which HA loads with ?v=…&echarts=… (another URL would run it a second time).
        // Hashed names keep browsers from using an outdated chunk (the integration serves them with long caching).
        chunkFileNames: "hass-echarts-native-card-[name]-[hash].js",
        manualChunks: (id) => (/\/src\/(index|editor|json)\.ts$/.test(id) ? undefined : "core"),
      },
    },
  },
  test: {
    environment: "node",
    // The browser's zone is Berlin everywhere (CI runs in UTC): ECharts' ticks and the card's own ticks depend on it.
    env: { TZ: "Europe/Berlin" },
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**"],
      // The element, actions and registration are covered by the Playwright tests in a real browser.
      exclude: ["src/card.ts", "src/actions.ts", "src/index.ts", "src/types.ts"],
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 85 },
    },
  },
});
