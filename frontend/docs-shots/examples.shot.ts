// Writes docs/images/examples/<name>-dark.png and -light.png for every examples/*.yaml (the gallery in
// examples/README.md), rendered with the mock hass.

import { readdirSync, readFileSync } from "node:fs";
import { test } from "@playwright/test";
import { parse } from "yaml";
import { shoot } from "./shoot";

const DIR = new URL("../../examples/", import.meta.url);
const examples = readdirSync(DIR).filter((f) => f.endsWith(".yaml"));

for (const file of examples) {
  const name = file.replace(/\.yaml$/, "");
  const config = parse(readFileSync(new URL(file, DIR), "utf8"));
  for (const theme of ["dark", "light"] as const) {
    test(`example ${name} ${theme}`, ({ page }) => shoot(page, config, theme, `../docs/images/examples/${name}-${theme}.png`));
  }
}
