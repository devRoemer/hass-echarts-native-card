// Writes docs/images/readme/<name>-dark.png and -light.png for every README YAML block marked `<!-- shot: name -->`
// and every card of wiki-shots.yaml (the pictures of the wiki), so each picture shows exactly its YAML (mock hass).

import { readFileSync } from "node:fs";
import { test } from "@playwright/test";
import { parse } from "yaml";
import { shoot } from "./shoot";

const README = readFileSync(new URL("../../README.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const WIKI: Record<string, unknown> = parse(readFileSync(new URL("./wiki-shots.yaml", import.meta.url), "utf8"));
export const SHOTS = [
  ...[...README.matchAll(/<!-- shot: ([\w-]+) -->\n```yaml\n([\s\S]*?)```/g)].map((m) => ({ name: m[1], config: parse(m[2]) })),
  ...Object.entries(WIKI).map(([name, config]) => ({ name, config })),
];

for (const { name, config } of SHOTS) {
  for (const theme of ["dark", "light"] as const) {
    test(`${name} ${theme}`, ({ page }) => shoot(page, config, theme, `../docs/images/readme/${name}-${theme}.png`));
  }
}
