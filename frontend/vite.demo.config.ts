import { defineConfig } from "vite";

// Live demo (demo/): a static site for GitHub Pages. `npm run demo` serves it, `npm run demo:build` writes demo-dist/.
export default defineConfig({
  root: "demo",
  base: "./",
  server: { port: 5180, strictPort: true, fs: { allow: [".."] } },
  build: { target: "es2022", outDir: "../demo-dist", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  oxc: { target: "es2022" },
  optimizeDeps: { rolldownOptions: { transform: { target: "es2022" } } },
});
