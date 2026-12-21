import { paths, readText, writeText } from "ardia/fs";

export type SharedAiPrefs = {
  languageMode?: "original" | "english";
  namingStyle?: "concise" | "with-site" | "minimal";
  llmUrl?: string;
  llmModel?: string;
};

function resolvePrefsPath(): string | null {
  try {
    const p = paths();
    if (p.homeDir) return `${p.homeDir}/.config/ardia/ardia-ai-prefs.json`;
    if (p.configDir) return `${p.configDir}/ardia-ai-prefs.json`;
  } catch {}
  return null;
}

export async function readSharedAiPrefs(): Promise<SharedAiPrefs> {
  const filePath = resolvePrefsPath();
  if (!filePath) return {};
  try {
    const raw = await readText(filePath);
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as SharedAiPrefs)
      : {};
  } catch {
    return {};
  }
}

export async function writeSharedAiPrefs(patch: SharedAiPrefs): Promise<void> {
  const filePath = resolvePrefsPath();
  if (!filePath) return;
  try {
    const current = await readSharedAiPrefs();
    const merged: SharedAiPrefs = { ...current, ...patch };
    await writeText(filePath, `${JSON.stringify(merged, null, 2)}\n`);
  } catch {}
}
