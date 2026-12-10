// Things that must agree across files: versions, URLs between Python and TypeScript, docs vs. code, translations.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { validateConfig } from "../src/config";
import { checkShapes, findRefs } from "../src/refs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const INTEGRATION = "custom_components/hass_echarts_native_card";
const pyConst = (name: string) => new RegExp(`^${name}: Final = (.+)$`, "m").exec(read(`${INTEGRATION}/const.py`))![1];

describe("versions", () => {
  it("package.json, card, const.py and manifest agree", () => {
    const version = JSON.parse(read("frontend/package.json")).version;
    expect(/CARD_VERSION = "([^"]+)"/.exec(read("frontend/src/card.ts"))![1]).toBe(version);
    expect(pyConst("CARD_VERSION")).toBe(`"${version}"`);
    expect(JSON.parse(read(`${INTEGRATION}/manifest.json`)).version).toBe(version);
  });
});

describe("integration URLs", () => {
  it("the card loads ECharts from where the integration serves it", () => {
    const loader = read("frontend/src/echarts-loader.ts");
    const tsDir = /INTEGRATION_ECHARTS_DIR = "([^"]+)"/.exec(loader)![1];
    expect(pyConst("URL_BASE")).toBe('"/hass_echarts_native_card"');
    expect(pyConst("ECHARTS_URL")).toBe('f"{URL_BASE}/echarts"');
    expect(tsDir).toBe("/hass_echarts_native_card/echarts");
    // echarts_package.bundle_name: f"{ECHARTS_FILE_PREFIX}{version}.js"
    expect(pyConst("ECHARTS_FILE_PREFIX")).toBe('"echarts-"');
    expect(loader).toContain("/echarts-${encodeURIComponent(version)}.js");
  });
  it("the build writes the file name the integration registers", () => {
    expect(pyConst("CARD_FILE")).toBe('"hass-echarts-native-card.js"');
    expect(read("frontend/vite.config.ts")).toContain('fileName: () => "hass-echarts-native-card.js"');
  });
});

describe("translations", () => {
  it("translations/en.json equals strings.json", () => {
    expect(JSON.parse(read(`${INTEGRATION}/translations/en.json`))).toEqual(JSON.parse(read(`${INTEGRATION}/strings.json`)));
  });
  it("every translation has the keys and placeholders of strings.json", () => {
    // key path → placeholders ({license_url}) of every string
    const shape = (o: unknown, path = ""): Record<string, string[]> =>
      typeof o === "string"
        ? { [path]: [...o.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() }
        : Object.assign({}, ...Object.entries(o as object).map(([k, v]) => shape(v, `${path}.${k}`)));
    const base = shape(JSON.parse(read(`${INTEGRATION}/strings.json`)));
    for (const lang of ["de"]) expect(shape(JSON.parse(read(`${INTEGRATION}/translations/${lang}.json`))), lang).toEqual(base);
  });
});

describe("documentation", () => {
  // Line endings as checked out (CRLF with core.autocrlf on Windows): the patterns below expect \n.
  const readme = read("README.md").replace(/\r\n/g, "\n");
  const yamlBlocks = [...readme.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]);

  // The cards whose pictures the wiki shows (the wiki pages show the same YAML).
  const wikiShots: Record<string, unknown> = parse(read("frontend/docs-shots/wiki-shots.yaml"));

  it("every full card in the README and every wiki picture's card is a valid config", () => {
    const cards = [...yamlBlocks.map((b) => parse(b)).filter((c) => c?.type === "custom:hass-echarts-native-card"), ...Object.values(wikiShots)];
    expect(cards.length).toBeGreaterThanOrEqual(10);
    for (const card of cards) {
      const config = validateConfig(card as Record<string, unknown>);
      checkShapes(config.echarts, findRefs(config.echarts, config.defaults));
    }
  });

  it("every picture rendered from YAML exists, and every picture has its YAML (npm run docs:screenshot)", () => {
    const shots = [...[...readme.matchAll(/<!-- shot: ([\w-]+) -->\n```yaml\n/g)].map((m) => m[1]), ...Object.keys(wikiShots)];
    for (const name of shots) {
      for (const theme of ["dark", "light"]) expect(existsSync(resolve(ROOT, `docs/images/readme/${name}-${theme}.png`)), `${name}-${theme}.png`).toBe(true);
    }
    const pictures = readdirSync(resolve(ROOT, "docs/images/readme")).map((f) => f.replace(/-(dark|light)\.png$/, ""));
    for (const name of pictures) expect(shots, `docs/images/readme/${name}`).toContain(name);
  });

  it("every example is in the gallery with its pictures and a description (npm run docs:screenshot)", () => {
    const gallery = read("examples/README.md");
    for (const file of readdirSync(resolve(ROOT, "examples")).filter((f) => f.endsWith(".yaml"))) {
      const name = file.replace(/\.yaml$/, "");
      expect(read(`examples/${file}`), `${file} starts with a comment`).toMatch(/^# \S/);
      expect(gallery, `${file} in examples/README.md`).toContain(`](${file})`);
      for (const theme of ["dark", "light"]) {
        expect(existsSync(resolve(ROOT, `docs/images/examples/${name}-${theme}.png`)), `${name}-${theme}.png`).toBe(true);
        expect(gallery).toContain(`../docs/images/examples/${name}-${theme}.png`);
      }
    }
  });

  it("every example is a valid config", () => {
    const files = readdirSync(resolve(ROOT, "examples")).filter((f) => f.endsWith(".yaml"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const config = validateConfig(parse(read(`examples/${f}`)));
      checkShapes(config.echarts, findRefs(config.echarts, config.defaults));
    }
  });
});
