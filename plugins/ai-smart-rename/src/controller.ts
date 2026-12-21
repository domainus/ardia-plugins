import {
  list as listTabs,
  active as activeTab,
  updated as tabUpdated,
  closed as tabClosed,
} from "ardia/tabs";
import { call } from "ardia/browser";
import { fetch } from "ardia/net";
import { notify, registerDock, unregister } from "ardia/chrome";
import { get, set } from "ardia/storage";
import { callArdiaApply, fetchArdiaWorkspace } from "./ardia-cli";
import {
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_URL,
  buildFolderRenamePayload,
  buildSiteRenamePayload,
  extractHtmlMetadataSnippet,
  extractSnapshotSnippet,
  extractSnapshotTitle,
  extractWorkspaceFolders,
  hasNonAscii,
  hostOf,
  isMessySiteTitle,
  isPublicHttpUrl,
  parseRenameResponse,
  shouldCleanFolder,
  suggestHeuristicFolderName,
  suggestHeuristicSiteName,
} from "./rename";
import type { FolderTarget, LanguageMode, SiteTab } from "./rename";

export const LLM_ENABLED_KEY = "llmEnabled";
export const CONTENT_ENABLED_KEY = "contentEnabled";
const LANGUAGE_MODE_KEY = "languageMode";
const LLM_URL_KEY = "llmUrl";
const LLM_MODEL_KEY = "llmModel";
const LLM_API_KEY = "llmApiKey";
const HISTORY_KEY = "renameHistory";
const ORIGINAL_TITLES_KEY = "originalTitles";
const ICON_SLOT_KEY = "iconSlot";

const MAX_HISTORY = 30;
const MAX_ORIGINAL_TITLES = 200;
const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const LLM_CONCURRENCY = 2;

export type IconSlotPosition = "third" | "second" | "hidden";

export type PanelSnapshot = {
  folders: FolderTarget[];
  pinnedTabs: SiteTab[];
  openTabs: SiteTab[];
  languageMode: LanguageMode;
  iconSlot: IconSlotPosition;
  panelOpen: boolean;
  busyId: string | null;
  batchBusy: boolean;
  lastMessage: string | null;
  canUndo: boolean;
};

type RenameUndoEntry = {
  kind: "tab" | "group" | "tileFolder";
  id: string;
  from: string;
  to: string;
};

type UndoBatch = {
  at: number;
  items: RenameUndoEntry[];
};

type LlmConfig = {
  enabled: boolean;
  contentEnabled: boolean;
  languageMode: LanguageMode;
  url: string;
  model: string;
  headers: Record<string, string>;
};

type RawTabGroup = {
  id: string;
  title?: string;
  windowId?: string;
  pinned?: boolean;
  tabIds?: string[];
  tabs?: Array<{ id: string; url: string; title: string; active?: boolean }>;
};

type RawTileFolder = {
  id: string;
  window?: string;
  profile?: string;
  name?: string;
  label?: string;
  tabs?: string[];
};

type CachedSnippet = { url: string; title: string; pageTitle: string; snippet: string; at: number };
type OriginalTitleRecord = { url: string; title: string };
const snippetCache = new Map<string, CachedSnippet>();
const panelListeners = new Set<() => void>();

let busy = false;
let tabEventsWired = false;
let dockHandle: unknown = null;
let panelState: PanelSnapshot = {
  folders: [],
  pinnedTabs: [],
  openTabs: [],
  languageMode: "original",
  iconSlot: "third",
  panelOpen: false,
  busyId: null,
  batchBusy: false,
  lastMessage: null,
  canUndo: false,
};

function emitPanel(): void {
  for (const fn of panelListeners) {
    try {
      fn();
    } catch {}
  }
}

function patchPanel(patch: Partial<PanelSnapshot>): void {
  panelState = { ...panelState, ...patch };
  emitPanel();
}

export function getPanelSnapshot(): PanelSnapshot {
  return panelState;
}

export function subscribePanel(fn: () => void): () => void {
  panelListeners.add(fn);
  return () => {
    panelListeners.delete(fn);
  };
}

export function ensureTabEvents(): void {
  if (tabEventsWired) return;
  tabEventsWired = true;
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
}

async function readBool(key: string, fallback = true): Promise<boolean> {
  const val = await get(key);
  return val === undefined || val === null ? fallback : Boolean(val);
}

async function getLanguageMode(): Promise<LanguageMode> {
  return (await get(LANGUAGE_MODE_KEY)) === "english" ? "english" : "original";
}

async function getIconSlot(): Promise<IconSlotPosition> {
  const raw = await get(ICON_SLOT_KEY);
  if (raw === "second" || raw === "hidden") return raw;
  return "third";
}

export async function loadIconSlotState(): Promise<void> {
  patchPanel({ iconSlot: await getIconSlot() });
}

export async function cycleIconSlot(): Promise<void> {
  const cur = await getIconSlot();
  const next: IconSlotPosition = cur === "third" ? "second" : cur === "second" ? "hidden" : "third";
  await set(ICON_SLOT_KEY, next);
  patchPanel({ iconSlot: next });
  const label =
    next === "third"
      ? "Footer icon: Slot 3 (clear of Sync & Sports)"
      : next === "second"
        ? "Footer icon: Slot 2 (beside Sync)"
        : "Footer icon: Hidden (use ⌘⌥N or Command Bar)";
  await notify("AI Smart Rename", label);
}

async function loadLlmConfig(): Promise<LlmConfig> {
  const [enabled, contentEnabled, languageMode, customUrl, customModel, apiKey] =
    await Promise.all([
      readBool(LLM_ENABLED_KEY),
      readBool(CONTENT_ENABLED_KEY),
      getLanguageMode(),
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
    languageMode,
    url: typeof customUrl === "string" && customUrl.trim() ? customUrl.trim() : DEFAULT_LLM_URL,
    model:
      typeof customModel === "string" && customModel.trim()
        ? customModel.trim()
        : DEFAULT_LLM_MODEL,
    headers,
  };
}

async function readHistory(): Promise<UndoBatch[]> {
  const raw = await get(HISTORY_KEY);
  return Array.isArray(raw) ? (raw as UndoBatch[]) : [];
}

async function pushUndoBatch(items: RenameUndoEntry[]): Promise<void> {
  if (items.length === 0) return;
  const history = await readHistory();
  history.push({ at: Date.now(), items });
  await set(HISTORY_KEY, history.slice(-MAX_HISTORY));
}

function isSnapshottable(tab: SiteTab | null): tab is SiteTab {
  return Boolean(
    tab &&
      !tab.private &&
      !tab.discarded &&
      !tab.asleep &&
      !tab.unloaded &&
      /^https?:\/\//i.test(tab.url || ""),
  );
}

async function readOriginalTitles(): Promise<Record<string, OriginalTitleRecord>> {
  const raw = await get(ORIGINAL_TITLES_KEY);
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, OriginalTitleRecord>)
    : {};
}

async function rememberOriginalTitles(entries: Array<{ id: string; url: string; title: string }>): Promise<void> {
  if (entries.length === 0) return;
  const map = await readOriginalTitles();
  let changed = false;
  for (const e of entries) {
    if (!e.id || !e.title) continue;
    const prev = map[e.id];
    if (!prev || prev.url !== e.url) {
      map[e.id] = { url: e.url, title: e.title };
      changed = true;
    }
  }
  if (!changed) return;
  const keys = Object.keys(map);
  if (keys.length > MAX_ORIGINAL_TITLES) {
    for (const k of keys.slice(0, keys.length - MAX_ORIGINAL_TITLES)) delete map[k];
  }
  await set(ORIGINAL_TITLES_KEY, map);
}

async function resolveOriginalTitleForTab(tab: SiteTab, livePageTitle: string): Promise<string> {
  if (livePageTitle) return livePageTitle;
  const [map, history] = await Promise.all([readOriginalTitles(), readHistory()]);
  const saved = map[tab.id];
  if (saved && saved.url === tab.url && saved.title) return saved.title;
  for (const batch of history) {
    const hit = batch.items.find((i) => i.kind === "tab" && i.id === tab.id && i.from);
    if (hit) return hit.from;
  }
  return tab.title || "";
}

async function fetchPublicHtmlSnippet(url: string): Promise<string> {
  if (!isPublicHttpUrl(url)) return "";
  try {
    const resp = (await fetch(url, {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml" },
      timeoutMs: 3500,
    })) as { status?: number; body?: string };
    if (!resp || !resp.status || resp.status < 200 || resp.status >= 300 || !resp.body) return "";
    return extractHtmlMetadataSnippet(resp.body, 320);
  } catch {
    return "";
  }
}

async function fetchLiveSnapshot(tab: SiteTab): Promise<{ pageTitle: string; snippet: string }> {
  if (!isSnapshottable(tab)) return { pageTitle: "", snippet: "" };
  try {
    const snap = await call("tabs.snapshot", {
      tab: tab.id,
      maxRefs: 220,
      maxTextBytes: 24000,
      interactiveOnly: false,
      wholePage: true,
      occlusion: false,
    });
    return {
      pageTitle: extractSnapshotTitle(snap),
      snippet: extractSnapshotSnippet(snap, 320),
    };
  } catch {
    return { pageTitle: "", snippet: "" };
  }
}

function storeSnippetCache(tab: SiteTab, pageTitle: string, snippet: string, now: number): void {
  if (snippetCache.size >= 48) {
    const oldest = snippetCache.keys().next().value;
    if (oldest) snippetCache.delete(oldest);
  }
  snippetCache.set(tab.id, { url: tab.url, title: tab.title, pageTitle, snippet, at: now });
}

async function getTabContext(
  tab: SiteTab,
  contentEnabled: boolean,
): Promise<{ pageTitle: string; snippet: string }> {
  if (!contentEnabled || !tab || tab.private || !/^https?:\/\//i.test(tab.url || "")) {
    return { pageTitle: "", snippet: "" };
  }
  const now = Date.now();
  const cached = snippetCache.get(tab.id);
  if (cached && now - cached.at < SNAPSHOT_TTL_MS && cached.url === tab.url) {
    return { pageTitle: cached.pageTitle, snippet: cached.snippet };
  }

  const live = await fetchLiveSnapshot(tab);
  let snippet = live.snippet;
  if (snippet.length < 30) {
    const metaSnippet = await fetchPublicHtmlSnippet(tab.url);
    if (metaSnippet.length > snippet.length) snippet = metaSnippet;
  }
  storeSnippetCache(tab, live.pageTitle, snippet, now);
  return { pageTitle: live.pageTitle, snippet };
}

async function queryLlm(
  cfg: LlmConfig,
  payload: Record<string, unknown>,
  maxLen: number,
): Promise<string | null> {
  if (!cfg.enabled) return null;
  try {
    const resp = (await fetch(cfg.url, {
      method: "POST",
      headers: cfg.headers,
      timeoutMs: 8000,
      body: JSON.stringify(payload),
    })) as { status: number; body?: string };
    if (resp && resp.status >= 200 && resp.status < 300 && resp.body) {
      return parseRenameResponse(resp.body, maxLen);
    }
  } catch (err) {
    console.warn("[ai-smart-rename] LLM fallback:", String(err));
  }
  return null;
}

type ApplyOutcome = { ok: boolean; error?: string };

async function applyTabRename(tabId: string, title: string): Promise<ApplyOutcome> {
  const reply = await callArdiaApply([{ op: "tab.rename", tab: tabId, title }]);
  return reply.ok ? { ok: true } : { ok: false, error: reply.error };
}

async function applyGroupRename(
  groupId: string,
  name: string,
  _windowId?: string,
): Promise<ApplyOutcome> {
  const reply = await callArdiaApply([{ op: "group.update", group: groupId, name }]);
  return reply.ok ? { ok: true } : { ok: false, error: reply.error };
}

async function applyTileFolderRename(
  folderId: string,
  name: string,
  windowId?: string,
): Promise<ApplyOutcome> {
  const params: Record<string, unknown> = { folder: folderId, name };
  if (windowId) params.window = windowId;
  try {
    await call("pins.renameFolder", params);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchWorkspaceFolders(
  allTabs: SiteTab[],
  targetWindow?: string,
): Promise<FolderTarget[]> {
  try {
    const ws = await fetchArdiaWorkspace();
    if (!ws) return [];
    return extractWorkspaceFolders(ws, allTabs, targetWindow);
  } catch {
    return [];
  }
}

async function fetchTabGroups(): Promise<RawTabGroup[]> {
  try {
    const res = (await call("tabGroups.list", {})) as { items?: RawTabGroup[] };
    return Array.isArray(res?.items) ? res.items : [];
  } catch {
    return [];
  }
}

async function fetchTileFolders(): Promise<RawTileFolder[]> {
  try {
    const res = await call("pins.folders", {});
    return Array.isArray(res) ? (res as RawTileFolder[]) : [];
  } catch {
    return [];
  }
}

function deriveHostLabel(tabs: SiteTab[]): string {
  const hosts = new Set(tabs.map((t) => hostOf(t.url)).filter(Boolean));
  if (hosts.size !== 1) return "";
  const [host] = Array.from(hosts);
  const root = host.split(".")[0] || "";
  return root ? root[0].toUpperCase() + root.slice(1) : "";
}

function groupTargetsFromRaw(
  groups: RawTabGroup[],
  byId: Map<string, SiteTab>,
  targetWindow?: string,
): FolderTarget[] {
  const targets: FolderTarget[] = [];
  for (const g of groups) {
    if (targetWindow && g.windowId && g.windowId !== targetWindow) continue;
    const tabs: SiteTab[] = (g.tabs || []).map((t) => byId.get(t.id) ?? t);
    if (tabs.length === 0) continue;
    const title = (g.title || "").trim();
    const derived = title ? "" : deriveHostLabel(tabs);
    targets.push({
      kind: "group",
      id: g.id,
      windowId: g.windowId,
      name: title,
      label: title || derived,
      autoNamed: !title && Boolean(derived),
      pinned: Boolean(g.pinned),
      tabs,
    });
  }
  return targets;
}

function tileFolderTargetsFromRaw(
  tileFolders: RawTileFolder[],
  byId: Map<string, SiteTab>,
  targetWindow?: string,
): FolderTarget[] {
  const targets: FolderTarget[] = [];
  for (const f of tileFolders) {
    if (targetWindow && f.window && f.window !== targetWindow) continue;
    const tabs = (f.tabs || []).map((id) => byId.get(id)).filter((t): t is SiteTab => Boolean(t));
    if (tabs.length === 0) continue;
    const name = (f.name || "").trim();
    const label = (f.label || name).trim();
    targets.push({
      kind: "tileFolder",
      id: f.id,
      windowId: f.window,
      name,
      label,
      autoNamed: !name && Boolean(label),
      pinned: true,
      tabs,
    });
  }
  return targets;
}

async function loadFolderTargets(
  allTabs: SiteTab[],
  targetWindow?: string,
): Promise<FolderTarget[]> {
  const [wsFolders, tileFolders] = await Promise.all([
    fetchWorkspaceFolders(allTabs, targetWindow),
    fetchTileFolders(),
  ]);
  const byId = new Map(allTabs.map((t) => [t.id, t]));
  const tiles = tileFolderTargetsFromRaw(tileFolders, byId, targetWindow);
  if (wsFolders.length > 0) return [...wsFolders, ...tiles];

  const groups = await fetchTabGroups();
  return [...groupTargetsFromRaw(groups, byId, targetWindow), ...tiles];
}

export async function refreshPanelData(lastMessage?: string | null): Promise<void> {
  const current = activeTab() as unknown as SiteTab | null;
  const allTabs = listTabs() as unknown as SiteTab[];
  const winId = current?.windowId;
  const [folders, languageMode, iconSlot, history] = await Promise.all([
    loadFolderTargets(allTabs, winId),
    getLanguageMode(),
    getIconSlot(),
    readHistory(),
  ]);

  const winTabs = allTabs.filter((t) => !t.private && (!winId || t.windowId === winId));
  const pinnedTabs = winTabs.filter((t) => Boolean(t.pinned));
  const openTabs = winTabs.filter((t) => !t.pinned);

  patchPanel({
    folders,
    pinnedTabs,
    openTabs,
    languageMode,
    iconSlot,
    canUndo: history.length > 0,
    ...(lastMessage !== undefined ? { lastMessage } : {}),
  });
}

export async function openPanel(): Promise<void> {
  await refreshPanelData();
  if (dockHandle !== null) return;
  dockHandle = await registerDock({
    id: "ai-smart-rename",
    title: "AI Rename",
    edge: "right",
    view: "src/panel.tsx",
  });
  patchPanel({ panelOpen: true });
}

export async function closePanel(): Promise<void> {
  if (dockHandle === null) return;
  const handle = dockHandle;
  dockHandle = null;
  patchPanel({ panelOpen: false });
  try {
    await unregister(handle);
  } catch {}
}

export async function togglePanel(): Promise<void> {
  if (dockHandle !== null) {
    await closePanel();
  } else {
    await openPanel();
  }
}

async function resolveSiteName(
  tab: SiteTab,
  cfg: LlmConfig,
): Promise<{ name: string | null; usedAi: boolean; sourceTitle: string }> {
  const { pageTitle, snippet } = await getTabContext(tab, cfg.contentEnabled);
  const sourceTitle = await resolveOriginalTitleForTab(tab, pageTitle);
  const effectiveTab: SiteTab = { ...tab, title: sourceTitle || tab.title };
  const payload = buildSiteRenamePayload(effectiveTab, cfg.model, {
    pageSnippet: snippet,
    languageMode: cfg.languageMode,
  });
  const aiName = await queryLlm(cfg, payload, 34);
  if (aiName) return { name: aiName, usedAi: true, sourceTitle };
  return { name: suggestHeuristicSiteName(effectiveTab), usedAi: false, sourceTitle };
}

async function resolveFolderName(
  folder: FolderTarget,
  cfg: LlmConfig,
): Promise<{ name: string | null; usedAi: boolean }> {
  const enrichedTabs = await Promise.all(
    folder.tabs.slice(0, 6).map(async (t) => {
      const ctx = await getTabContext(t, cfg.contentEnabled);
      const sourceTitle = await resolveOriginalTitleForTab(t, ctx.pageTitle);
      return { ...t, title: sourceTitle || t.title, snippet: ctx.snippet };
    }),
  );
  const fullTabs = [...enrichedTabs, ...folder.tabs.slice(6)];
  const payload = buildFolderRenamePayload({ ...folder, tabs: fullTabs }, cfg.model, {
    languageMode: cfg.languageMode,
  });
  const aiName = await queryLlm(cfg, payload, 28);
  if (aiName) return { name: aiName, usedAi: true };
  return { name: suggestHeuristicFolderName(folder.tabs), usedAi: false };
}

function findTabTarget(targetTabId?: string | null): SiteTab | null {
  if (targetTabId) {
    const allTabs = listTabs() as unknown as SiteTab[];
    const match = allTabs.find((t) => t.id === targetTabId);
    if (match) return match;
  }
  return activeTab() as unknown as SiteTab | null;
}

async function reportOutcome(title: string, message: string, quiet: boolean): Promise<void> {
  if (dockHandle !== null) {
    await refreshPanelData(message);
  }
  if (!quiet) {
    await notify(title, message);
  }
}

export async function renameTabById(targetTabId?: string | null, quiet = false): Promise<void> {
  const tab = findTabTarget(targetTabId);
  if (!tab || !tab.id) {
    await reportOutcome("AI Smart Rename", "No tab found to rename.", quiet);
    return;
  }

  patchPanel({ busyId: tab.id });
  try {
    const cfg = await loadLlmConfig();
    const { name, usedAi, sourceTitle } = await resolveSiteName(tab, cfg);
    if (!name || name === tab.title) {
      await reportOutcome("AI Smart Rename", "Tab title already looks clean.", quiet);
      return;
    }

    const res = await applyTabRename(tab.id, name);
    if (!res.ok) {
      await reportOutcome("AI Smart Rename", `Rename failed: ${res.error || "unknown error"}`, quiet);
      return;
    }

    await rememberOriginalTitles([{ id: tab.id, url: tab.url, title: sourceTitle || tab.title }]);
    await pushUndoBatch([{ kind: "tab", id: tab.id, from: tab.title || "", to: name }]);
    const tag = usedAi ? " (AI)" : "";
    await reportOutcome(`AI Smart Rename${tag}`, `${tab.title || "Tab"} → ${name}`, quiet);
  } finally {
    patchPanel({ busyId: null });
  }
}

function matchFolderTarget(
  folders: FolderTarget[],
  targetFolderId: string | null | undefined,
  current: SiteTab | null,
): FolderTarget | null {
  if (targetFolderId) {
    const byId = folders.find((f) => f.id === targetFolderId);
    if (byId) return byId;
  }
  if (!current?.id) return null;
  return (
    folders.find((f) => f.id === current.groupId || f.tabs.some((t) => t.id === current.id)) ?? null
  );
}

function applyFolderTargetRename(target: FolderTarget, name: string): Promise<ApplyOutcome> {
  return target.kind === "group"
    ? applyGroupRename(target.id, name, target.windowId)
    : applyTileFolderRename(target.id, name, target.windowId);
}

export async function renameFolderById(
  targetFolderId?: string | null,
  quiet = false,
): Promise<void> {
  const current = activeTab() as unknown as SiteTab | null;
  const allTabs = listTabs() as unknown as SiteTab[];
  const windowFilter = targetFolderId ? undefined : current?.windowId;
  const [folders, cfg] = await Promise.all([
    loadFolderTargets(allTabs, windowFilter),
    loadLlmConfig(),
  ]);
  const target = matchFolderTarget(folders, targetFolderId, current);

  if (!target) {
    await reportOutcome("AI Smart Rename", "No folder or tab group found to rename.", quiet);
    return;
  }

  patchPanel({ busyId: target.id });
  try {
    const { name, usedAi } = await resolveFolderName(target, cfg);
    if (!name || name === target.name) {
      await reportOutcome("AI Smart Rename", "Folder name already looks clean.", quiet);
      return;
    }

    const res = await applyFolderTargetRename(target, name);
    if (!res.ok) {
      await reportOutcome("AI Smart Rename", `Rename failed: ${res.error ?? "rejected"}`, quiet);
      return;
    }

    await pushUndoBatch([{ kind: target.kind, id: target.id, from: target.name, to: name }]);
    const tag = usedAi ? " (AI)" : "";
    const oldLabel = target.label || target.name || "Folder";
    await reportOutcome(`AI Smart Rename${tag}`, `${oldLabel} → ${name}`, quiet);
  } finally {
    patchPanel({ busyId: null });
  }
}

async function mapBatched<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += LLM_CONCURRENCY) {
    const batch = await Promise.all(items.slice(i, i + LLM_CONCURRENCY).map(fn));
    results.push(...batch);
  }
  return results;
}

type TabRenameChange = { tab: SiteTab; name: string; usedAi: boolean; sourceTitle: string };

async function applyTabRenamesBatch(
  changes: TabRenameChange[],
): Promise<{ undoItems: RenameUndoEntry[]; aiCount: number; lastError: string | null }> {
  if (changes.length === 0) return { undoItems: [], aiCount: 0, lastError: null };

  const ops = changes.map((c) => ({ op: "tab.rename", tab: c.tab.id, title: c.name }));
  const batchRes = await callArdiaApply(ops);
  if (batchRes.ok) {
    await rememberOriginalTitles(
      changes.map((c) => ({ id: c.tab.id, url: c.tab.url, title: c.sourceTitle || c.tab.title })),
    );
    return {
      undoItems: changes.map((c) => ({ kind: "tab", id: c.tab.id, from: c.tab.title || "", to: c.name })),
      aiCount: changes.filter((c) => c.usedAi).length,
      lastError: null,
    };
  }

  const undoItems: RenameUndoEntry[] = [];
  const savedOriginals: Array<{ id: string; url: string; title: string }> = [];
  let aiCount = 0;
  let lastError: string | null = batchRes.error ?? null;
  for (const c of changes) {
    const res = await applyTabRename(c.tab.id, c.name);
    if (!res.ok) {
      lastError = res.error ?? lastError;
      continue;
    }
    savedOriginals.push({ id: c.tab.id, url: c.tab.url, title: c.sourceTitle || c.tab.title });
    undoItems.push({ kind: "tab", id: c.tab.id, from: c.tab.title || "", to: c.name });
    if (c.usedAi) aiCount++;
  }
  await rememberOriginalTitles(savedOriginals);
  return { undoItems, aiCount, lastError };
}

export async function renameTabsInFolder(
  targetFolderId?: string | null,
  quiet = false,
): Promise<void> {
  const current = activeTab() as unknown as SiteTab | null;
  const allTabs = listTabs() as unknown as SiteTab[];
  const windowFilter = targetFolderId ? undefined : current?.windowId;
  const [folders, cfg] = await Promise.all([
    loadFolderTargets(allTabs, windowFilter),
    loadLlmConfig(),
  ]);
  const target = matchFolderTarget(folders, targetFolderId, current);
  if (!target) {
    await reportOutcome("AI Smart Rename", "No folder or tab group found.", quiet);
    return;
  }

  const eligible = target.tabs.filter((t) => !t.private).slice(0, 24);
  if (eligible.length === 0) {
    await reportOutcome("AI Smart Rename", "No renameable tabs in this folder.", quiet);
    return;
  }

  patchPanel({ busyId: `${target.id}:tabs` });
  try {
    const resolved = await mapBatched(eligible, async (tab) => ({
      tab,
      ...(await resolveSiteName(tab, cfg)),
    }));
    const changes = resolved.filter(
      (r): r is TabRenameChange => Boolean(r.name && r.name !== r.tab.title),
    );
    const { undoItems, aiCount, lastError } = await applyTabRenamesBatch(changes);
    await pushUndoBatch(undoItems);

    const folderLabel = target.label || target.name || "folder";
    const tag = aiCount > 0 ? " (AI)" : "";
    const msg =
      undoItems.length > 0
        ? `Renamed ${undoItems.length}/${eligible.length} tab${undoItems.length === 1 ? "" : "s"} in ${folderLabel}.`
        : lastError
          ? `Rename failed: ${lastError}`
          : `All tabs in ${folderLabel} already look clean.`;
    await reportOutcome(`AI Smart Rename${tag}`, msg, quiet);
  } finally {
    patchPanel({ busyId: null });
  }
}

async function applyFolderRenames(
  resolved: Array<{ folder: FolderTarget; name: string | null; usedAi: boolean }>,
): Promise<{ undoItems: RenameUndoEntry[]; aiCount: number; lastError: string | null }> {
  const undoItems: RenameUndoEntry[] = [];
  let aiCount = 0;
  let lastError: string | null = null;
  for (const { folder, name, usedAi } of resolved) {
    if (!name || name === folder.name) continue;
    const res =
      folder.kind === "group"
        ? await applyGroupRename(folder.id, name, folder.windowId)
        : await applyTileFolderRename(folder.id, name, folder.windowId);
    if (!res.ok) {
      lastError = res.error ?? lastError;
      continue;
    }
    undoItems.push({ kind: folder.kind, id: folder.id, from: folder.name, to: name });
    if (usedAi) aiCount++;
  }
  return { undoItems, aiCount, lastError };
}

export async function cleanAllFolders(quiet = false): Promise<void> {
  patchPanel({ batchBusy: true });
  try {
    const current = activeTab() as unknown as SiteTab | null;
    const allTabs = listTabs() as unknown as SiteTab[];
    const [allFolders, cfg] = await Promise.all([
      loadFolderTargets(allTabs, current?.windowId),
      loadLlmConfig(),
    ]);

    const folders = allFolders.filter((f) => shouldCleanFolder(f, cfg.languageMode));
    if (folders.length === 0) {
      await reportOutcome("AI Smart Rename", "All folders already have clean names.", quiet);
      return;
    }

    const resolved = await mapBatched(folders, async (folder) => ({
      folder,
      ...(await resolveFolderName(folder, cfg)),
    }));
    const { undoItems, aiCount, lastError } = await applyFolderRenames(resolved);

    await pushUndoBatch(undoItems);
    const tag = aiCount > 0 ? " (AI)" : "";
    const msg =
      undoItems.length > 0
        ? `Renamed ${undoItems.length} folder${undoItems.length === 1 ? "" : "s"}: ${undoItems.map((u) => u.to).join(", ")}`
        : lastError
          ? `Rename failed: ${lastError}`
          : "No folder names needed changes.";
    await reportOutcome(`AI Smart Rename${tag}`, msg, quiet);
  } finally {
    patchPanel({ batchBusy: false });
  }
}

export async function cleanAllPinnedSites(quiet = false): Promise<void> {
  patchPanel({ batchBusy: true });
  try {
    const current = activeTab() as unknown as SiteTab | null;
    const allTabs = listTabs() as unknown as SiteTab[];
    const cfg = await loadLlmConfig();

    const targets = allTabs.filter(
      (t) =>
        t.pinned &&
        !t.private &&
        (!current?.windowId || t.windowId === current.windowId) &&
        (isMessySiteTitle(t.title) || (cfg.languageMode === "english" && hasNonAscii(t.title))),
    );
    if (targets.length === 0) {
      await reportOutcome("AI Smart Rename", "All pinned sites already have clean names.", quiet);
      return;
    }

    const resolved = await mapBatched(targets.slice(0, 12), async (tab) => ({
      tab,
      ...(await resolveSiteName(tab, cfg)),
    }));
    const changes = resolved.filter(
      (r): r is TabRenameChange => Boolean(r.name && r.name !== r.tab.title),
    );
    const { undoItems, aiCount, lastError } = await applyTabRenamesBatch(changes);

    await pushUndoBatch(undoItems);
    const tag = aiCount > 0 ? " (AI)" : "";
    const msg =
      undoItems.length > 0
        ? `Renamed ${undoItems.length} pinned site${undoItems.length === 1 ? "" : "s"}.`
        : lastError
          ? `Rename failed: ${lastError}`
          : "No pinned site names needed changes.";
    await reportOutcome(`AI Smart Rename${tag}`, msg, quiet);
  } finally {
    patchPanel({ batchBusy: false });
  }
}

async function restoreSingleUndoItem(item: RenameUndoEntry): Promise<boolean> {
  const res =
    item.kind === "tab"
      ? await applyTabRename(item.id, item.from)
      : item.kind === "group"
        ? await applyGroupRename(item.id, item.from)
        : await applyTileFolderRename(item.id, item.from);
  return res.ok;
}

async function restoreUndoItems(items: RenameUndoEntry[]): Promise<number> {
  const cliItems = items.filter((i) => i.kind !== "tileFolder");
  const tileItems = items.filter((i) => i.kind === "tileFolder");
  let restored = 0;

  if (cliItems.length > 0) {
    const ops = cliItems.map((i) =>
      i.kind === "tab"
        ? { op: "tab.rename", tab: i.id, title: i.from }
        : { op: "group.update", group: i.id, name: i.from },
    );
    const batch = await callArdiaApply(ops);
    if (batch.ok) {
      restored += cliItems.length;
    } else {
      for (const item of cliItems) {
        if (await restoreSingleUndoItem(item)) restored++;
      }
    }
  }
  for (const item of tileItems) {
    if (await restoreSingleUndoItem(item)) restored++;
  }
  return restored;
}

export async function undoLastRename(quiet = false): Promise<void> {
  const history = await readHistory();
  if (history.length === 0) {
    await reportOutcome("AI Smart Rename", "Nothing to undo.", quiet);
    return;
  }

  const batch = history.pop()!;
  const restored = await restoreUndoItems(batch.items);

  await set(HISTORY_KEY, history);
  const msg =
    restored > 0
      ? `Restored ${restored} previous name${restored === 1 ? "" : "s"}.`
      : "Could not restore previous name(s) (item may have closed).";
  await reportOutcome("AI Smart Rename", msg, quiet);
}

export async function toggleSetting(key: string, onMsg: string, offMsg: string): Promise<void> {
  const next = !(await readBool(key));
  await set(key, next);
  await notify("AI Smart Rename", next ? onMsg : offMsg);
}

export async function toggleLanguage(quiet = false): Promise<void> {
  const next: LanguageMode = (await getLanguageMode()) === "english" ? "original" : "english";
  await set(LANGUAGE_MODE_KEY, next);
  const msg =
    next === "english"
      ? "Language mode: Translate names to English."
      : "Language mode: Keep original language.";
  await reportOutcome("AI Smart Rename", msg, quiet);
}

export async function runExclusive(fn: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } finally {
    busy = false;
  }
}
