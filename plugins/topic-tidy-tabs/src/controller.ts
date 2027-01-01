import {
  list as listTabs,
  active as activeTab,
  opened as tabOpened,
  updated as tabUpdated,
  closed as tabClosed,
  activeChanged as tabActiveChanged,
} from "ardia/tabs";
import { call } from "ardia/browser";
import { fetch } from "ardia/net";
import { notify } from "ardia/chrome";
import { get, set } from "ardia/storage";
import { callArdiaApply, callArdiaWorkspace } from "./ardia-cli";
import { readSharedAiPrefs, writeSharedAiPrefs } from "./shared-prefs";
import {
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_URL,
  buildLlmTabClusterPayload,
  canonicalizeExistingFolders,
  classifyHeuristic,
  extractSnapshotSnippet,
  extractWorkspaceFolders,
  parseLlmClusterResponse,
  planTidyActions,
} from "./classify";
import type {
  DuplicateFolderMerge,
  ExistingFolder,
  LanguageMode,
  LooseTab,
  TidyPlan,
  TopicCluster,
} from "./classify";

const UNDO_KEY = "lastCreatedGroupIds";
const AUTO_ENABLED_KEY = "autoEnabled";
const LLM_ENABLED_KEY = "llmEnabled";
const CONTENT_ENABLED_KEY = "contentEnabled";
const LANGUAGE_MODE_KEY = "languageMode";
const LLM_URL_KEY = "llmUrl";
const LLM_MODEL_KEY = "llmModel";
const LLM_API_KEY = "llmApiKey";

const MAX_SNAPSHOT_TABS = 20;
const SNAPSHOT_BATCH_SIZE = 6;
const SNAPSHOT_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 64;

const AUTO_MIN_LOOSE_TABS = 6;
const AUTO_IDLE_MS = 90 * 1000;
const AUTO_COOLDOWN_MS = 5 * 60 * 1000;

export type TidyUiState = {
  running: boolean;
  looseCount: number;
  canUndo: boolean;
};

type CachedSnippet = { url: string; title: string; snippet: string; at: number };
const snippetCache = new Map<string, CachedSnippet>();
const listeners = new Set<(state: TidyUiState) => void>();

let running = false;
let hasUndo = false;
let autoTimer: ReturnType<typeof setTimeout> | null = null;
let lastAutoRunAt = 0;
let lastAutoFingerprint = "";
let eventsWired = false;

function isLooseEligible(tab: LooseTab, targetWindow?: string, targetProfile?: string): boolean {
  if (tab.pinned || tab.groupId || tab.private) return false;
  if (targetWindow && tab.windowId !== targetWindow) return false;
  if (targetProfile && tab.profile !== targetProfile) return false;
  return typeof tab.url === "string" && /^https?:\/\//i.test(tab.url);
}

function resolveActiveScope(): { windowId?: string; profile?: string } {
  try {
    const allTabs = listTabs() as unknown as LooseTab[];
    const current = activeTab() as unknown as LooseTab | null;
    return {
      windowId: current?.windowId ?? allTabs[0]?.windowId,
      profile: current?.profile ?? allTabs[0]?.profile,
    };
  } catch {
    return {};
  }
}

export function getLooseTabs(): LooseTab[] {
  try {
    const allTabs = listTabs() as unknown as LooseTab[];
    const scope = resolveActiveScope();
    return allTabs.filter((t) => isLooseEligible(t, scope.windowId, scope.profile));
  } catch {
    return [];
  }
}

async function fetchExistingFolders(): Promise<ExistingFolder[]> {
  const scope = resolveActiveScope();
  try {
    const params: Record<string, string> = {};
    if (scope.windowId) params.window = scope.windowId;
    if (scope.profile) params.profile = scope.profile;
    const ws = await call("workspace", params);
    const parsed = extractWorkspaceFolders(ws, scope.windowId, scope.profile);
    if (parsed.length > 0) return parsed;
  } catch {}
  try {
    const ws = await callArdiaWorkspace(scope.windowId, scope.profile);
    return extractWorkspaceFolders(ws, scope.windowId, scope.profile);
  } catch {
    return [];
  }
}

export function getUiState(): TidyUiState {
  return { running, looseCount: getLooseTabs().length, canUndo: hasUndo };
}

function emitUiState(): void {
  const snap = getUiState();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {}
  }
}

export function subscribeUi(fn: (state: TidyUiState) => void): () => void {
  listeners.add(fn);
  ensureTabEvents();
  return () => {
    listeners.delete(fn);
  };
}

function looseFingerprint(tabs: LooseTab[]): string {
  return tabs
    .map((t) => `${t.id}:${t.url}`)
    .sort()
    .join("|");
}

export function scheduleAutoCheck(): void {
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    autoTimer = null;
    runTopicTidy({ manual: false }).catch((e) => console.error("[topic-tidy-tabs] auto:", e));
  }, AUTO_IDLE_MS);
}

export function ensureTabEvents(): void {
  if (eventsWired) return;
  eventsWired = true;

  get(UNDO_KEY)
    .then((saved) => {
      const rec = parseUndoRecord(saved);
      hasUndo = rec.createdGroupIds.length > 0 || rec.movedLooseTabIds.length > 0;
      emitUiState();
    })
    .catch(() => {});

  try {
    tabOpened.on(() => {
      emitUiState();
      scheduleAutoCheck();
    });
    tabActiveChanged.on(() => {
      emitUiState();
      scheduleAutoCheck();
    });
    tabUpdated.on((t: { id?: string; url?: string; title?: string }) => {
      if (t?.id) {
        const prev = snippetCache.get(t.id);
        if (prev && (prev.url !== t.url || prev.title !== t.title)) {
          snippetCache.delete(t.id);
          scheduleAutoCheck();
        }
      }
      emitUiState();
    });
    tabClosed.on((e: { id?: string } | string) => {
      const id = typeof e === "string" ? e : e?.id;
      if (id) snippetCache.delete(id);
      emitUiState();
    });
  } catch {}
}

async function readBoolSetting(key: string, defaultValue = true): Promise<boolean> {
  const val = await get(key);
  return val === undefined || val === null ? defaultValue : Boolean(val);
}

async function getLanguageMode(): Promise<LanguageMode> {
  const shared = await readSharedAiPrefs();
  if (shared.languageMode === "english" || shared.languageMode === "original") {
    return shared.languageMode;
  }
  return (await get(LANGUAGE_MODE_KEY)) === "english" ? "english" : "original";
}

function isTabSnapshottable(tab: LooseTab): boolean {
  return !tab.discarded && !tab.asleep && !tab.unloaded && !tab.private;
}

function readFreshSnippet(tab: LooseTab, now: number): string | null {
  const cached = snippetCache.get(tab.id);
  if (!cached || now - cached.at >= SNAPSHOT_TTL_MS) return null;
  return cached.url === tab.url && cached.title === tab.title ? cached.snippet : null;
}

async function fetchTabSnippet(tab: LooseTab): Promise<string> {
  if (!isTabSnapshottable(tab)) return "";
  const now = Date.now();
  const cached = readFreshSnippet(tab, now);
  if (cached !== null) return cached;

  try {
    const snap = await call("tabs.snapshot", {
      tab: tab.id,
      maxRefs: 30,
      maxTextBytes: 1600,
      interactiveOnly: false,
      wholePage: true,
      occlusion: false,
    });
    const snippet = extractSnapshotSnippet(snap, 140);
    if (snippetCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = snippetCache.keys().next().value;
      if (oldestKey) snippetCache.delete(oldestKey);
    }
    snippetCache.set(tab.id, { url: tab.url, title: tab.title, snippet, at: now });
    return snippet;
  } catch {
    return "";
  }
}

async function enrichWithPageContent(tabs: LooseTab[]): Promise<LooseTab[]> {
  if (!(await readBoolSetting(CONTENT_ENABLED_KEY))) return tabs;

  const out: LooseTab[] = tabs.map((t) => ({ ...t }));
  const toFetch: number[] = [];
  const now = Date.now();
  const limit = Math.min(out.length, MAX_SNAPSHOT_TABS);

  for (let i = 0; i < limit; i++) {
    const t = out[i];
    if (!isTabSnapshottable(t)) continue;
    const cached = readFreshSnippet(t, now);
    if (cached !== null) {
      if (cached) t.snippet = cached;
    } else {
      toFetch.push(i);
    }
  }

  for (let i = 0; i < toFetch.length; i += SNAPSHOT_BATCH_SIZE) {
    const batch = toFetch.slice(i, i + SNAPSHOT_BATCH_SIZE);
    await Promise.all(
      batch.map(async (idx) => {
        const snippet = await fetchTabSnippet(out[idx]);
        if (snippet) out[idx].snippet = snippet;
      }),
    );
  }
  return out;
}

async function loadClusterLlmConfig(): Promise<{
  url: string;
  model: string;
  languageMode: LanguageMode;
  headers: Record<string, string>;
}> {
  const [shared, customUrl, customModel, apiKey, languageMode] = await Promise.all([
    readSharedAiPrefs(),
    get(LLM_URL_KEY),
    get(LLM_MODEL_KEY),
    get(LLM_API_KEY),
    getLanguageMode(),
  ]);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (typeof apiKey === "string" && apiKey.trim()) {
    headers["Authorization"] = `Bearer ${apiKey.trim()}`;
  }
  return {
    url:
      typeof customUrl === "string" && customUrl.trim()
        ? customUrl.trim()
        : shared.llmUrl || DEFAULT_LLM_URL,
    model:
      typeof customModel === "string" && customModel.trim()
        ? customModel.trim()
        : shared.llmModel || DEFAULT_LLM_MODEL,
    languageMode,
    headers,
  };
}

async function tryLlmCluster(
  tabs: LooseTab[],
  existingFolders: readonly ExistingFolder[],
): Promise<TopicCluster[] | null> {
  if (!(await readBoolSetting(LLM_ENABLED_KEY))) return null;
  const cfg = await loadClusterLlmConfig();

  try {
    const resp = (await fetch(cfg.url, {
      method: "POST",
      headers: cfg.headers,
      timeoutMs: 8000,
      body: JSON.stringify(
        buildLlmTabClusterPayload(tabs, cfg.model, cfg.languageMode, existingFolders),
      ),
    })) as { status: number; body?: string };

    if (!resp || resp.status < 200 || resp.status >= 300 || !resp.body) return null;
    return parseLlmClusterResponse(resp.body, tabs, existingFolders);
  } catch (err) {
    console.warn("[topic-tidy-tabs] tiny LLM fallback to built-in classifier:", String(err));
    return null;
  }
}

async function selectTabsToTidy(
  manual: boolean,
  hasExistingOrDuplicates: boolean,
): Promise<LooseTab[] | null> {
  if (
    !manual &&
    (!(await readBoolSetting(AUTO_ENABLED_KEY, false)) || Date.now() - lastAutoRunAt < AUTO_COOLDOWN_MS)
  ) {
    return null;
  }

  const loose = getLooseTabs();
  if (manual) {
    if (loose.length < 2 && !hasExistingOrDuplicates) {
      await notify("Topic Tidy Tabs", "Need at least 2 loose unpinned tabs to group.");
      return null;
    }
    return loose;
  }

  if (loose.length < AUTO_MIN_LOOSE_TABS) return null;
  const fp = looseFingerprint(loose);
  if (fp === lastAutoFingerprint) return null;
  lastAutoFingerprint = fp;
  lastAutoRunAt = Date.now();
  return loose;
}

type UndoRecord = {
  createdGroupIds: string[];
  movedLooseTabIds: string[];
};

function parseUndoRecord(raw: unknown): UndoRecord {
  if (Array.isArray(raw)) {
    return {
      createdGroupIds: raw.filter((id): id is string => typeof id === "string" && id.length > 0),
      movedLooseTabIds: [],
    };
  }
  if (!raw || typeof raw !== "object") {
    return { createdGroupIds: [], movedLooseTabIds: [] };
  }
  const obj = raw as { createdGroupIds?: unknown; movedLooseTabIds?: unknown };
  const createdGroupIds = Array.isArray(obj.createdGroupIds)
    ? obj.createdGroupIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  const movedLooseTabIds = Array.isArray(obj.movedLooseTabIds)
    ? obj.movedLooseTabIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  return { createdGroupIds, movedLooseTabIds };
}

async function cleanupEmptyMergedGroups(merges: readonly DuplicateFolderMerge[]): Promise<void> {
  if (merges.length === 0) return;
  const sourceIds = new Set(merges.flatMap((m) => m.sourceGroupIds));
  const after = await fetchExistingFolders();
  const emptyStillPresent = after
    .filter((f) => sourceIds.has(f.id) && f.tabIds.length === 0)
    .map((f) => f.id);
  if (emptyStillPresent.length === 0) return;
  await callArdiaApply(emptyStillPresent.map((group) => ({ op: "group.ungroup", group })));
}

async function applyTidyPlan(
  plan: TidyPlan,
): Promise<{ ok: boolean; createdIds: string[]; movedLooseTabIds: string[]; errorMessage?: string }> {
  const ops: Record<string, unknown>[] = [];
  for (const merge of plan.merges) {
    ops.push({ op: "tab.move", tabs: merge.tabIds, group: merge.targetGroupId });
  }
  for (const add of plan.addToExisting) {
    ops.push({ op: "tab.move", tabs: add.tabIds, group: add.groupId });
  }
  const createStartIdx = ops.length;
  for (const cluster of plan.createNew) {
    ops.push({
      op: "group.create",
      tabs: cluster.tabIds,
      pinned: false,
      name: cluster.name,
      color: cluster.color,
      icon: cluster.icon,
    });
  }

  const reply = await callArdiaApply(ops);
  if (!reply.ok) {
    return { ok: false, createdIds: [], movedLooseTabIds: [], errorMessage: reply.error };
  }

  await cleanupEmptyMergedGroups(plan.merges);

  const createdIds = (reply.results || [])
    .slice(createStartIdx)
    .map((r) => r.group)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const movedLooseTabIds = plan.addToExisting.flatMap((a) => a.tabIds);
  return { ok: true, createdIds, movedLooseTabIds };
}

function summarizePlanMessage(plan: TidyPlan, manual: boolean): string {
  const parts: string[] = [];
  if (plan.merges.length > 0) {
    const dupCount = plan.merges.reduce((acc, m) => acc + m.sourceGroupIds.length, 0);
    const names = plan.merges.map((m) => m.targetName).join(", ");
    parts.push(`Merged ${dupCount} duplicate folder${dupCount === 1 ? "" : "s"} into ${names}`);
  }
  if (plan.addToExisting.length > 0) {
    const addedTabs = plan.addToExisting.reduce((acc, a) => acc + a.tabIds.length, 0);
    const names = plan.addToExisting.map((a) => a.name).join(", ");
    parts.push(`Added ${addedTabs} tab${addedTabs === 1 ? "" : "s"} to ${names}`);
  }
  if (plan.createNew.length > 0) {
    const createdTabs = plan.createNew.reduce((acc, c) => acc + c.tabIds.length, 0);
    const names = plan.createNew.map((c) => c.name).join(", ");
    const verb = manual ? "Grouped" : "Auto-grouped";
    parts.push(`${verb} ${createdTabs} tabs into ${plan.createNew.length} new: ${names}`);
  }
  return parts.join(" · ");
}

function isPlanEmpty(plan: TidyPlan): boolean {
  return (
    plan.merges.length === 0 &&
    plan.addToExisting.length === 0 &&
    plan.createNew.length === 0
  );
}

async function finalizeTidyResult(
  plan: TidyPlan,
  applied: { createdIds: string[]; movedLooseTabIds: string[] },
  usedAi: boolean,
  manual: boolean,
): Promise<void> {
  if (applied.createdIds.length > 0 || applied.movedLooseTabIds.length > 0) {
    hasUndo = true;
    const undoRecord: UndoRecord = {
      createdGroupIds: applied.createdIds,
      movedLooseTabIds: applied.movedLooseTabIds,
    };
    await set(UNDO_KEY, undoRecord);
  }
  lastAutoFingerprint = looseFingerprint(getLooseTabs());
  const tag = usedAi ? " (AI)" : "";
  await notify(`Topic Tidy Tabs${tag}`, summarizePlanMessage(plan, manual));
}

async function buildTidyPlanForTabs(
  loose: LooseTab[],
  existingFolders: readonly ExistingFolder[],
): Promise<{ plan: TidyPlan; usedAi: boolean }> {
  const { canonical } = canonicalizeExistingFolders(existingFolders);
  if (loose.length === 0) {
    return { plan: planTidyActions([], [], existingFolders), usedAi: false };
  }
  const enriched = await enrichWithPageContent(loose);
  const llmClusters = await tryLlmCluster(enriched, canonical);
  const clusters = llmClusters ?? classifyHeuristic(enriched);
  return {
    plan: planTidyActions(clusters, enriched, existingFolders),
    usedAi: Boolean(llmClusters),
  };
}

export async function runTopicTidy(options: { manual: boolean }): Promise<void> {
  if (running) return;
  running = true;
  emitUiState();
  try {
    const existingFolders = await fetchExistingFolders();
    const { merges } = canonicalizeExistingFolders(existingFolders);
    const hasTargets = existingFolders.length > 0 || merges.length > 0;
    const loose = await selectTabsToTidy(options.manual, hasTargets);
    if (!loose) return;

    const { plan, usedAi } = await buildTidyPlanForTabs(loose, existingFolders);
    if (isPlanEmpty(plan)) {
      if (options.manual) {
        await notify("Topic Tidy Tabs", "No related topic groups or duplicate folders found.");
      }
      return;
    }

    const applied = await applyTidyPlan(plan);
    if (!applied.ok) {
      if (options.manual) {
        await notify("Topic Tidy Tabs", applied.errorMessage || "Could not organize topic groups.");
      }
      return;
    }

    await finalizeTidyResult(plan, applied, usedAi, options.manual);
  } catch (err) {
    console.error("[topic-tidy-tabs] error:", err);
    if (options.manual) {
      await notify("Topic Tidy Tabs", `Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    running = false;
    emitUiState();
  }
}

export async function mergeDuplicateFolders(): Promise<void> {
  if (running) return;
  running = true;
  emitUiState();
  try {
    const existingFolders = await fetchExistingFolders();
    const plan = planTidyActions([], [], existingFolders);
    if (plan.merges.length === 0) {
      await notify("Topic Tidy Tabs", "No duplicate folders found in this window.");
      return;
    }
    const applied = await applyTidyPlan(plan);
    if (!applied.ok) {
      await notify("Topic Tidy Tabs", applied.errorMessage || "Could not merge duplicate folders.");
      return;
    }
    await notify("Topic Tidy Tabs", summarizePlanMessage(plan, true));
  } catch (err) {
    console.error("[topic-tidy-tabs] merge error:", err);
    await notify("Topic Tidy Tabs", `Error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    running = false;
    emitUiState();
  }
}

async function ungroupIds(groupIds: string[]): Promise<number> {
  if (groupIds.length === 0) return 0;
  const batchReply = await callArdiaApply(
    groupIds.map((group) => ({ op: "group.ungroup", group })),
  );
  if (batchReply.ok) return groupIds.length;

  const results = await Promise.all(
    groupIds.map(async (group): Promise<number> => {
      const reply = await callArdiaApply([{ op: "group.ungroup", group }]);
      return reply.ok ? 1 : 0;
    }),
  );
  return results.reduce((a, b) => a + b, 0);
}

async function restoreMovedTabs(tabIds: string[]): Promise<number> {
  if (tabIds.length === 0) return 0;
  const batchReply = await callArdiaApply([{ op: "tab.move", tabs: tabIds, group: null }]);
  if (batchReply.ok) return tabIds.length;

  const results = await Promise.all(
    tabIds.map(async (tab): Promise<number> => {
      const reply = await callArdiaApply([{ op: "tab.move", tabs: [tab], group: null }]);
      return reply.ok ? 1 : 0;
    }),
  );
  return results.reduce((a, b) => a + b, 0);
}

export async function undoLastTidy(): Promise<void> {
  const undo = parseUndoRecord(await get(UNDO_KEY));
  if (undo.createdGroupIds.length === 0 && undo.movedLooseTabIds.length === 0) {
    hasUndo = false;
    emitUiState();
    await notify("Topic Tidy Tabs", "Nothing to undo.");
    return;
  }

  const [ungrouped, restoredTabs] = await Promise.all([
    ungroupIds(undo.createdGroupIds),
    restoreMovedTabs(undo.movedLooseTabIds),
  ]);
  lastAutoFingerprint = looseFingerprint(getLooseTabs());
  lastAutoRunAt = Date.now();
  if (autoTimer) {
    clearTimeout(autoTimer);
    autoTimer = null;
  }

  hasUndo = false;
  await set(UNDO_KEY, { createdGroupIds: [], movedLooseTabIds: [] });
  emitUiState();

  const parts: string[] = [];
  if (ungrouped > 0) parts.push(`ungrouped ${ungrouped} topic group${ungrouped === 1 ? "" : "s"}`);
  if (restoredTabs > 0) parts.push(`moved ${restoredTabs} tab${restoredTabs === 1 ? "" : "s"} back out`);
  await notify(
    "Topic Tidy Tabs",
    parts.length > 0 ? `Undid tidy: ${parts.join(" and ")}.` : "No matching tabs or groups remained to undo.",
  );
}

export async function toggleAuto(): Promise<void> {
  const next = !(await readBoolSetting(AUTO_ENABLED_KEY, false));
  await set(AUTO_ENABLED_KEY, next);
  if (!next && autoTimer) {
    clearTimeout(autoTimer);
    autoTimer = null;
  } else if (next) {
    scheduleAutoCheck();
  }
  await notify(
    "Topic Tidy Tabs",
    next ? "Auto-tidy enabled (6+ loose tabs after 90s idle)." : "Auto-tidy paused (manual tidy only).",
  );
}

export async function toggleLlm(): Promise<void> {
  const next = !(await readBoolSetting(LLM_ENABLED_KEY));
  await set(LLM_ENABLED_KEY, next);
  await notify(
    "Topic Tidy Tabs",
    next ? "Tiny LLM grouping enabled." : "Tiny LLM grouping disabled (heuristic only).",
  );
}

export async function toggleContent(): Promise<void> {
  const next = !(await readBoolSetting(CONTENT_ENABLED_KEY));
  await set(CONTENT_ENABLED_KEY, next);
  await notify(
    "Topic Tidy Tabs",
    next ? "Page content reading enabled." : "Page content reading disabled (title & URL only).",
  );
}

export async function toggleLanguage(): Promise<void> {
  const next: LanguageMode = (await getLanguageMode()) === "english" ? "original" : "english";
  await Promise.all([set(LANGUAGE_MODE_KEY, next), writeSharedAiPrefs({ languageMode: next })]);
  await notify(
    "Topic Tidy Tabs",
    next === "english"
      ? "Language: English (synced across AI plugins)."
      : "Language: Original (synced across AI plugins).",
  );
}
