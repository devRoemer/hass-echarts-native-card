// Writes docs/images/readme/<name>-dark.png and -light.png for every README YAML block marked `<!-- shot: name -->`,
// so the pictures always show exactly the YAML next to them (rendered with the mock hass).

import { readFileSync } from "node:fs";
import { test } from "@playwright/test";
import { parse } from "yaml";
import { shoot } from "./shoot";

const README = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
export const SHOTS = [...README.matchAll(/<!-- shot: ([\w-]+) -->\n```yaml\n([\s\S]*?)```/g)].map((m) => ({ name: m[1], config: parse(m[2]) }));

for (const { name, config } of SHOTS) {
  for (const theme of ["dark", "light"] as const) {
    test(`${name} ${theme}`, ({ page }) => shoot(page, config, theme, `../docs/images/readme/${name}-${theme}.png`));
  }
}
