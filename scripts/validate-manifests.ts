import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";

const ALLOWED_CAPABILITIES = new Set([
  "process",
  "fs",
  "net",
  "tabs",
  "browser",
  "state",
  "engine",
  "ardiaData",
  "fullAccess",
  "cdp",
  "secrets",
  "clipboard",
  "worker",
  "shortcuts",
  "chrome",
  "uiOverrides",
  "windowRoot",
  "tabViewport",
  "webview",
  "privateWindows",
  "extensions",
  "scripts",
  "programs",
  "storage",
  "theme",
]);

const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface ValidationIssue {
  plugin: string;
  message: string;
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === "string" && val.trim().length > 0;
}

function validateManifestCapabilities(
  plugin: string,
  caps: unknown,
  issues: ValidationIssue[],
): void {
  if (!caps || typeof caps !== "object" || Array.isArray(caps)) {
    issues.push({ plugin, message: "capabilities must be an object" });
    return;
  }
  for (const key of Object.keys(caps as Record<string, unknown>)) {
    if (!ALLOWED_CAPABILITIES.has(key)) {
      issues.push({ plugin, message: `unknown capability: ${key}` });
    }
  }
}

function validateCommands(
  plugin: string,
  commands: unknown,
  issues: ValidationIssue[],
): Set<string> {
  const commandIds = new Set<string>();
  if (!Array.isArray(commands)) return commandIds;

  for (const cmd of commands) {
    const entry = (cmd ?? {}) as { id?: unknown; title?: unknown };
    if (!isNonEmptyString(entry.id) || !isNonEmptyString(entry.title)) {
      issues.push({ plugin, message: "command must have non-empty id and title" });
      continue;
    }
    if (commandIds.has(entry.id)) {
      issues.push({ plugin, message: `duplicate command id: ${entry.id}` });
    }
    commandIds.add(entry.id);
  }
  return commandIds;
}

function validateShortcuts(
  plugin: string,
  shortcuts: unknown,
  commandIds: Set<string>,
  issues: ValidationIssue[],
): void {
  if (!Array.isArray(shortcuts)) return;
  for (const sc of shortcuts) {
    const entry = (sc ?? {}) as { command?: unknown; keys?: unknown };
    if (typeof entry.command !== "string" || !commandIds.has(entry.command)) {
      issues.push({
        plugin,
        message: `shortcut references unknown command: ${String(entry.command)}`,
      });
    }
    if (!isNonEmptyString(entry.keys)) {
      issues.push({ plugin, message: `shortcut for ${String(entry.command)} missing keys` });
    }
  }
}

function validateSlots(
  plugin: string,
  pluginDir: string,
  slots: unknown,
  issues: ValidationIssue[],
): void {
  if (!Array.isArray(slots)) return;
  for (const slot of slots) {
    const entry = (slot ?? {}) as { slot?: unknown; view?: unknown };
    if (!isNonEmptyString(entry.slot)) {
      issues.push({ plugin, message: "slot missing name" });
    }
    if (typeof entry.view !== "string" || !existsSync(join(pluginDir, entry.view))) {
      issues.push({ plugin, message: `slot view file missing: ${String(entry.view)}` });
    }
  }
}

function validateContributes(
  plugin: string,
  pluginDir: string,
  contributes: Record<string, unknown> | undefined,
  issues: ValidationIssue[],
): void {
  if (!contributes) return;
  const commandIds = validateCommands(plugin, contributes.commands, issues);
  validateShortcuts(plugin, contributes.shortcuts, commandIds, issues);
  validateSlots(plugin, pluginDir, contributes.slots, issues);
}

function validateIdentityFields(
  folderName: string,
  manifest: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  if (manifest.manifest !== 3) {
    issues.push({
      plugin: folderName,
      message: `expected manifest: 3, got ${String(manifest.manifest)}`,
    });
  }
  if (manifest.id !== folderName || !ID_RE.test(folderName)) {
    issues.push({
      plugin: folderName,
      message: `id "${String(manifest.id)}" must match kebab-case folder "${folderName}"`,
    });
  }
  if (!isNonEmptyString(manifest.name)) {
    issues.push({ plugin: folderName, message: "missing plugin name" });
  }
  if (typeof manifest.version !== "string" || !SEMVER_RE.test(manifest.version)) {
    issues.push({ plugin: folderName, message: `invalid semver version: ${String(manifest.version)}` });
  }
  if (typeof manifest.description !== "string" || manifest.description.trim().length < 10) {
    issues.push({ plugin: folderName, message: "description must be at least 10 characters" });
  } else if (Buffer.byteLength(manifest.description, "utf8") > 300) {
    issues.push({
      plugin: folderName,
      message: `description must be at most 300 UTF-8 bytes (got ${Buffer.byteLength(manifest.description, "utf8")})`,
    });
  }
}

function validateEntrypoints(
  folderName: string,
  pluginDir: string,
  manifest: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  const hasMain = isNonEmptyString(manifest.main);
  const contributes = manifest.contributes as Record<string, unknown> | undefined;
  const hasUi =
    (Array.isArray(contributes?.slots) && contributes.slots.length > 0) ||
    (Array.isArray(contributes?.docks) && contributes.docks.length > 0);

  if (!hasMain && !hasUi) {
    issues.push({ plugin: folderName, message: "plugin must declare main, slots, or docks" });
  }
  if (hasMain && !existsSync(join(pluginDir, manifest.main as string))) {
    issues.push({ plugin: folderName, message: `main entry missing: ${String(manifest.main)}` });
  }
}

export function validatePluginDir(pluginDir: string, folderName: string): ValidationIssue[] {
  const manifestPath = join(pluginDir, "plugin.json");
  if (!existsSync(manifestPath)) {
    return [{ plugin: folderName, message: "missing plugin.json" }];
  }

  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  } catch (err) {
    return [{ plugin: folderName, message: `invalid JSON: ${String(err)}` }];
  }

  const issues: ValidationIssue[] = [];
  validateIdentityFields(folderName, manifest, issues);
  validateEntrypoints(folderName, pluginDir, manifest, issues);
  validateManifestCapabilities(folderName, manifest.capabilities, issues);
  validateContributes(
    folderName,
    pluginDir,
    manifest.contributes as Record<string, unknown> | undefined,
    issues,
  );
  return issues;
}

export function validateAllPlugins(rootDir: string): { checked: string[]; issues: ValidationIssue[] } {
  const pluginsRoot = join(rootDir, "plugins");
  const entries = readdirSync(pluginsRoot)
    .filter((name) => statSync(join(pluginsRoot, name)).isDirectory())
    .sort();

  const issues: ValidationIssue[] = [];
  for (const name of entries) {
    issues.push(...validatePluginDir(join(pluginsRoot, name), name));
  }
  return { checked: entries, issues };
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const { checked, issues } = validateAllPlugins(root);
  if (issues.length > 0) {
    for (const issue of issues) {
      console.error(`❌ [${issue.plugin}] ${issue.message}`);
    }
    process.exit(1);
  }
  console.log(`✅ Validated ${checked.length} Manifest v3 plugins: ${checked.join(", ")}`);
}
