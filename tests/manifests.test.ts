import { describe, expect, test } from "bun:test";
import { readdirSync } from "fs";
import { resolve } from "path";
import { validateAllPlugins } from "../scripts/validate-manifests";

const ROOT = resolve(import.meta.dir, "..");

describe("Manifest v3 validation", () => {
  test("all plugins pass Manifest v3 structural checks", () => {
    const expected = readdirSync(resolve(ROOT, "plugins"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const { checked, issues } = validateAllPlugins(ROOT);
    expect(checked).toEqual(expected);
    expect(checked.length).toBeGreaterThanOrEqual(4);
    expect(issues).toEqual([]);
  });
});
