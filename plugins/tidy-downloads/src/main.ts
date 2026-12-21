import { paths, readText, readBase64, stat, exists, rename, watch, changed } from "ardia/fs";
import { list as listTabs, updated as tabUpdated, closed as tabClosed } from "ardia/tabs";
import { call } from "ardia/browser";
import { fetch } from "ardia/net";
import { command, notify } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import { get, set } from "ardia/storage";
import { readSharedAiPrefs, writeSharedAiPrefs } from "./shared-prefs";
import {
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_URL,
  buildLlmRenamePayload,
  extractSnapshotSnippet,
  findBestTab,
  imageMimeForFilename,
  parseLlmFilenameResponse,
  shouldTidyEntry,
  splitExt,
  splitPath,
  suggestCleanFilename,
  tryInstantCleanFilename,
} from "./tidy";
import type { DownloadEntry, LanguageMode, RenameRecord, TabContext } from "./tidy";

const AUTO_KEY = "autoRename";
const LLM_ENABLED_KEY = "llmEnabled";
const CONTENT_ENABLED_KEY = "contentEnabled";
const VISION_ENABLED_KEY = "visionEnabled";
const LANGUAGE_MODE_KEY = "languageMode";
const LLM_URL_KEY = "llmUrl";
const LLM_MODEL_KEY = "llmModel";
const LLM_API_KEY = "llmApiKey";
const SEEN_KEY = "seenDownloadIds";
const HISTORY_KEY = "renameHistory";
const MAX_SEEN = 200;
const MAX_HISTORY = 30;
const SNAPSHOT_TTL_MS = 60 * 1000;
const MAX_VISION_BYTES = 5 * 1024 * 1024;
const LLM_CONCURRENCY = 2;

type CachedSnippet = { url: string; title: string; snippet: string; at: number };
type ResolvedDownload = { entry: DownloadEntry; suggested: string | null; usedAi: boolean };

const snippetCache = new Map<string, CachedSnippet>();
let busy = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let downloadsJsonPath = "";

try {
  tabUpdated.on((t: { id?: string; url?: string; title?: string }) => {
    if (!t?.id) return;
    const prev = snippetCache.get(t.id);
    if (prev && (prev.url !== t.url || prev.title !== t.title)) snippetCache.delete(t.id);
  });
  tabClosed.on((e: { id?: string } | string) => {
    const id = typeof e === "string" ? e : e?.id;
    if (id) snippetCache.delete(id);
  });
} catch {}

async function readBoolSetting(key: string, fallback = true): Promise<boolean> {
  const val = await get(key);
  return val === undefined || val === null ? fallback : Boolean(val);
}

async function getLanguageMode(): Promise<LanguageMode> {
  const shared = await readSharedAiPrefs();
  if (shared.languageMode === "english" || shared.languageMode === "original") {
    return shared.languageMode;
  }
  return (await get(LANGUAGE_MODE_KEY)) === "english" ? "english" : "original";
}

async function getSeenIds(): Promise<string[]> {
  const val = await get(SEEN_KEY);
  return Array.isArray(val) ? val.filter((x): x is string => typeof x === "string") : [];
}

async function saveSeenIds(ids: string[]): Promise<void> {
  await set(SEEN_KEY, ids.slice(-MAX_SEEN));
}

async function getHistory(): Promise<RenameRecord[]> {
  const val = await get(HISTORY_KEY);
  return Array.isArray(val) ? (val as RenameRecord[]) : [];
}

async function pushHistoryBatch(records: RenameRecord[]): Promise<void> {
  if (records.length === 0) return;
  const history = await getHistory();
  history.push(...records);
  await set(HISTORY_KEY, history.slice(-MAX_HISTORY));
}

async function fetchDownloads(): Promise<DownloadEntry[]> {
  try {
    const res = (await call("downloads.list", { state: "finished", limit: 25 })) as {
      items?: DownloadEntry[];
    };
    if (res && Array.isArray(res.items)) return res.items;
  } catch {}

  if (!downloadsJsonPath) return [];
  try {
    const parsed = JSON.parse(await readText(downloadsJsonPath)) as { downloads?: DownloadEntry[] };
    return Array.isArray(parsed?.downloads)
      ? parsed.downloads.filter((d) => d && d.state === "finished")
      : [];
  } catch {
    return [];
  }
}

function isTabSnapshottable(tab: TabContext | null): tab is TabContext {
  return Boolean(tab && !tab.private && !tab.discarded && !tab.asleep && !tab.unloaded);
}

function getFreshCachedSnippet(tab: TabContext, now: number): string | null {
  const cached = snippetCache.get(tab.id);
  if (!cached || now - cached.at >= SNAPSHOT_TTL_MS) return null;
  return cached.url === tab.url && cached.title === tab.title ? cached.snippet : null;
}

async function fetchPageSnippetForDownload(
  entry: DownloadEntry,
  tabs: TabContext[],
  contentEnabled: boolean,
): Promise<string> {
  if (!contentEnabled) return "";
  const best = findBestTab(entry.url || "", tabs);
  if (!isTabSnapshottable(best)) return "";

  const now = Date.now();
  const cached = getFreshCachedSnippet(best, now);
  if (cached !== null) return cached;

  try {
    const snap = await call("tabs.snapshot", {
      tab: best.id,
      maxRefs: 30,
      maxTextBytes: 1600,
      interactiveOnly: false,
      wholePage: true,
      occlusion: false,
    });
    const snippet = extractSnapshotSnippet(snap, 160);
    if (snippetCache.size >= 32) {
      const oldest = snippetCache.keys().next().value;
      if (oldest) snippetCache.delete(oldest);
    }
    snippetCache.set(best.id, { url: best.url, title: best.title, snippet, at: now });
    return snippet;
  } catch {
    return "";
  }
}

type LlmConfig = {
  enabled: boolean;
  contentEnabled: boolean;
  visionEnabled: boolean;
  languageMode: LanguageMode;
  url: string;
  model: string;
  headers: Record<string, string>;
};

async function loadLlmConfig(): Promise<LlmConfig> {
  const [enabled, contentEnabled, visionEnabled, languageMode, shared, customUrl, customModel, apiKey] =
    await Promise.all([
      readBoolSetting(LLM_ENABLED_KEY),
      readBoolSetting(CONTENT_ENABLED_KEY),
      readBoolSetting(VISION_ENABLED_KEY),
      getLanguageMode(),
      readSharedAiPrefs(),
      get(LLM_URL_KEY),
      get(LLM_MODEL_KEY),
      get(LLM_API_KEY),
    ]);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (typeof apiKey === "string" && apiKey.trim()) {
    headers["Authorization"] = `Bearer ${apiKey.trim()}`;
  }
  return {
    enabled,
    contentEnabled,
    visionEnabled,
    languageMode,
    url:
      typeof customUrl === "string" && customUrl.trim()
        ? customUrl.trim()
        : shared.llmUrl || DEFAULT_LLM_URL,
    model:
      typeof customModel === "string" && customModel.trim()
        ? customModel.trim()
        : shared.llmModel || DEFAULT_LLM_MODEL,
    headers,
  };
}

async function loadImageDataUrl(
  entry: DownloadEntry,
  visionEnabled: boolean,
): Promise<string | null> {
  if (!visionEnabled || !entry.path) return null;
  const mime = imageMimeForFilename(entry.path);
  if (!mime) return null;
  try {
    const info = await stat(entry.path);
    if (!info || info.size <= 0 || info.size > MAX_VISION_BYTES) return null;
    const b64 = await readBase64(entry.path);
    return b64 ? `data:${mime};base64,${b64}` : null;
  } catch {
    return null;
  }
}

async function queryLlmRename(
  entry: DownloadEntry,
  tabs: TabContext[],
  cfg: LlmConfig,
  snippet: string,
  imageDataUrl: string | null,
): Promise<string | null> {
  const resp = (await fetch(cfg.url, {
    method: "POST",
    headers: cfg.headers,
    timeoutMs: imageDataUrl ? 12000 : 8000,
    body: JSON.stringify(
      buildLlmRenamePayload(entry, tabs, cfg.model, {
        pageSnippet: snippet,
        languageMode: cfg.languageMode,
        imageDataUrl,
      }),
    ),
  })) as { status: number; body?: string };

  if (resp && resp.status >= 200 && resp.status < 300 && resp.body) {
    return parseLlmFilenameResponse(resp.body, entry);
  }
  return null;
}

async function resolveWithLlm(
  entry: DownloadEntry,
  tabs: TabContext[],
  cfg: LlmConfig,
): Promise<string | null> {
  const [snippet, imageDataUrl] = await Promise.all([
    fetchPageSnippetForDownload(entry, tabs, cfg.contentEnabled),
    loadImageDataUrl(entry, cfg.visionEnabled),
  ]);
  try {
    const first = await queryLlmRename(entry, tabs, cfg, snippet, imageDataUrl);
    if (first) return first;
    if (imageDataUrl) {
      return await queryLlmRename(entry, tabs, cfg, snippet, null);
    }
  } catch (err) {
    console.warn("[tidy-downloads] tiny LLM fallback to heuristic:", String(err));
  }
  return null;
}

async function resolveSuggestedName(
  entry: DownloadEntry,
  tabs: TabContext[],
  cfg: LlmConfig,
): Promise<{ suggested: string | null; usedAi: boolean }> {
  const instant = tryInstantCleanFilename(entry, cfg.languageMode);
  if (instant) return { suggested: instant, usedAi: false };

  if (cfg.enabled) {
    const llmName = await resolveWithLlm(entry, tabs, cfg);
    if (llmName) return { suggested: llmName, usedAi: true };
  }

  return { suggested: suggestCleanFilename(entry, tabs), usedAi: false };
}

async function uniqueDestPath(dir: string, filename: string): Promise<string> {
  const { stem, ext } = splitExt(filename);
  const prefix = dir ? `${dir}/` : "";
  const baseCandidate = `${prefix}${filename}`;
  if (!(await exists(baseCandidate))) return baseCandidate;

  for (let i = 2; i <= 50; i++) {
    const candidate = `${prefix}${stem}-${i}${ext}`;
    if (!(await exists(candidate))) return candidate;
  }
  return `${prefix}${stem}-${Date.now()}${ext}`;
}

async function collectCandidates(
  targets: DownloadEntry[],
  seen: Set<string>,
  languageMode: LanguageMode,
): Promise<DownloadEntry[]> {
  const candidates: DownloadEntry[] = [];
  for (const entry of targets) {
    if (entry.id) seen.add(entry.id);
    if (entry.path && shouldTidyEntry(entry, languageMode) && (await exists(entry.path))) {
      candidates.push(entry);
    }
  }
  return candidates;
}

async function resolveInBatches(
  candidates: DownloadEntry[],
  tabs: TabContext[],
  cfg: LlmConfig,
): Promise<ResolvedDownload[]> {
  const resolved: ResolvedDownload[] = [];
  for (let i = 0; i < candidates.length; i += LLM_CONCURRENCY) {
    const slice = candidates.slice(i, i + LLM_CONCURRENCY);
    const batch = await Promise.all(slice.map((entry) => resolveSuggestedName(entry, tabs, cfg)));
    for (let j = 0; j < slice.length; j++) {
      resolved.push({ entry: slice[j], ...batch[j] });
    }
  }
  return resolved;
}

async function applyRenames(
  resolved: ResolvedDownload[],
): Promise<{ records: RenameRecord[]; aiCount: number; lastSummary: string }> {
  const records: RenameRecord[] = [];
  let aiCount = 0;
  let lastSummary = "";

  for (const { entry, suggested, usedAi } of resolved) {
    if (!suggested) continue;
    const { dir, base } = splitPath(entry.path);
    const dest = await uniqueDestPath(dir, suggested);
    if (dest === entry.path) continue;

    try {
      await rename(entry.path, dest);
      const { base: newBase } = splitPath(dest);
      records.push({ id: entry.id, from: entry.path, to: dest, at: Date.now() });
      if (usedAi) aiCount++;
      lastSummary = `${base} → ${newBase}`;
    } catch (err) {
      console.warn("[tidy-downloads] rename failed:", String(err));
    }
  }

  return { records, aiCount, lastSummary };
}

async function notifyRenameSummary(
  count: number,
  aiCount: number,
  lastSummary: string,
  manual: boolean,
): Promise<void> {
  const tag = aiCount > 0 ? " (AI)" : "";
  if (count === 1) {
    await notify(`Tidy Downloads${tag}`, lastSummary);
  } else if (count > 1) {
    await notify(`Tidy Downloads${tag}`, `Renamed ${count} downloads (latest: ${lastSummary})`);
  } else if (manual) {
    await notify("Tidy Downloads", "Recent downloads already look clean.");
  }
}

async function processDownloads(options: { manual: boolean }): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    if (!options.manual && !(await readBoolSetting(AUTO_KEY))) return;

    const [entries, seenList, cfg] = await Promise.all([
      fetchDownloads(),
      getSeenIds(),
      loadLlmConfig(),
    ]);
    const seen = new Set(seenList);

    if (!options.manual && seen.size === 0 && entries.length > 0) {
      await saveSeenIds(entries.map((e) => e.id).filter(Boolean));
      return;
    }

    const targets = options.manual
      ? entries.slice(0, 10)
      : entries.filter((e) => e.id && !seen.has(e.id));
    const candidates = await collectCandidates(targets, seen, cfg.languageMode);

    if (candidates.length === 0) {
      await saveSeenIds(Array.from(seen));
      if (options.manual) await notify("Tidy Downloads", "Recent downloads already look clean.");
      return;
    }

    const tabs = listTabs() as unknown as TabContext[];
    const resolved = await resolveInBatches(candidates, tabs, cfg);
    const { records, aiCount, lastSummary } = await applyRenames(resolved);

    await Promise.all([saveSeenIds(Array.from(seen)), pushHistoryBatch(records)]);
    await notifyRenameSummary(records.length, aiCount, lastSummary, options.manual);
  } finally {
    busy = false;
  }
}

async function undoLastRename(): Promise<void> {
  const history = await getHistory();
  if (history.length === 0) {
    await notify("Tidy Downloads", "Nothing to undo.");
    return;
  }
  const last = history.pop()!;
  if (!(await exists(last.to))) {
    await set(HISTORY_KEY, history);
    await notify("Tidy Downloads", "File no longer exists at its renamed path.");
    return;
  }
  if (await exists(last.from)) {
    await notify("Tidy Downloads", "Cannot undo: a file already exists at the original name.");
    return;
  }
  await rename(last.to, last.from);
  await set(HISTORY_KEY, history);
  await notify("Tidy Downloads", `Restored ${splitPath(last.from).base}`);
}

async function toggleSetting(key: string, onMsg: string, offMsg: string): Promise<void> {
  const next = !(await readBoolSetting(key));
  await set(key, next);
  await notify("Tidy Downloads", next ? onMsg : offMsg);
}

async function toggleLanguage(): Promise<void> {
  const next: LanguageMode = (await getLanguageMode()) === "english" ? "original" : "english";
  await Promise.all([set(LANGUAGE_MODE_KEY, next), writeSharedAiPrefs({ languageMode: next })]);
  await notify(
    "Tidy Downloads",
    next === "english"
      ? "Language: English (synced across AI plugins)."
      : "Language: Original (synced across AI plugins).",
  );
}

const COMMAND_HANDLERS: Record<string, () => Promise<void>> = {
  "tidy-downloads.run": () => processDownloads({ manual: true }),
  "tidy-downloads.undo": undoLastRename,
  "tidy-downloads.toggle": () =>
    toggleSetting(AUTO_KEY, "Auto-rename enabled.", "Auto-rename paused."),
  "tidy-downloads.toggle-llm": () =>
    toggleSetting(
      LLM_ENABLED_KEY,
      "Tiny LLM naming enabled.",
      "Tiny LLM naming disabled (heuristic only).",
    ),
  "tidy-downloads.toggle-content": () =>
    toggleSetting(
      CONTENT_ENABLED_KEY,
      "Page content context enabled.",
      "Page content context disabled (title & URL only).",
    ),
  "tidy-downloads.toggle-vision": () =>
    toggleSetting(
      VISION_ENABLED_KEY,
      "Image vision naming enabled (inspects downloaded images).",
      "Image vision naming disabled (text & page context only).",
    ),
  "tidy-downloads.toggle-language": toggleLanguage,
};

function handleCommand(id: string): void {
  const handler = COMMAND_HANDLERS[id];
  if (handler) handler().catch((e) => console.error("[tidy-downloads]", e));
}

command.on((e: { command: string }) => handleCommand(e.command));
fired.on((e: { command: string }) => handleCommand(e.command));

try {
  const p = paths();
  if (p.dataDir) {
    downloadsJsonPath = `${p.dataDir}/downloads.json`;
    processDownloads({ manual: false }).catch(() => {});
    watch(downloadsJsonPath)
      .then((watchId: number) => {
        changed.on((event: { id: number; kind: string }) => {
          if (event.id !== watchId) return;
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            processDownloads({ manual: false }).catch((e) => console.error("[tidy-downloads]", e));
          }, 500);
        });
      })
      .catch((e: unknown) => console.warn("[tidy-downloads] watch unavailable:", String(e)));
  }
} catch (e) {
  console.error("[tidy-downloads] init failed:", String(e));
}
