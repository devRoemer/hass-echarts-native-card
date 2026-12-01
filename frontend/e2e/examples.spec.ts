// Every examples/*.yaml renders without errors.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { parse } from "yaml";
import { expectNoErrors, inspect, mount, openHarness, settle } from "./helpers";

const EXAMPLES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../examples");
const examples = readdirSync(EXAMPLES_DIR).filter((f) => f.endsWith(".yaml"));

for (const file of examples) {
  test(`example ${file} renders`, async ({ page }) => {
    const errors = await openHarness(page);
    const config = parse(readFileSync(resolve(EXAMPLES_DIR, file), "utf8"));
    const { index, error } = await mount(page, config);
    expect(error).toBeUndefined();
    await settle(page, index);
    const info = await inspect(page, index);
    expect(info.fatal).toBeFalsy();
    expect(info.warnings).toEqual([]);
    expect(info.series.length).toBeGreaterThan(0);
    expect(info.text).not.toContain("NaN");
    expectNoErrors(errors);
  });
}
