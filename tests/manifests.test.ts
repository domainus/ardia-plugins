import { describe, expect, test } from "bun:test";
import { resolve } from "path";
import { validateAllPlugins } from "../scripts/validate-manifests";

const ROOT = resolve(import.meta.dir, "..");

describe("Manifest v3 validation", () => {
  test("all plugins pass Manifest v3 structural checks", () => {
    const { checked, issues } = validateAllPlugins(ROOT);
    expect(checked).toEqual(["mutagen-sync-status", "tidy-downloads", "topic-tidy-tabs"]);
    expect(issues).toEqual([]);
  });
});
