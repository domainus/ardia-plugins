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
import { callArdiaApply } from "./ardia-cli";
import { readSharedAiPrefs, writeSharedAiPrefs } from "./shared-prefs";
import {
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_URL,
  buildLlmTabClusterPayload,
  classifyHeuristic,
  extractSnapshotSnippet,
  parseLlmClusterResponse,
} from "./classify";
import type { LanguageMode, LooseTab, TopicCluster } from "./classify";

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

export function getLooseTabs(): LooseTab[] {
  try {
    const allTabs = listTabs() as unknown as LooseTab[];
    const current = activeTab() as unknown as LooseTab | null;
    const targetWindow = current?.windowId ?? allTabs[0]?.windowId;
    const targetProfile = current?.profile ?? allTabs[0]?.profile;
    return allTabs.filter((t) => isLooseEligible(t, targetWindow, targetProfile));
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
      hasUndo = Array.isArray(saved) && saved.length > 0;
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

async function tryLlmCluster(tabs: LooseTab[]): Promise<TopicCluster[] | null> {
  if (!(await readBoolSetting(LLM_ENABLED_KEY))) return null;
  const cfg = await loadClusterLlmConfig();

  try {
    const resp = (await fetch(cfg.url, {
      method: "POST",
      headers: cfg.headers,
      timeoutMs: 8000,
      body: JSON.stringify(buildLlmTabClusterPayload(tabs, cfg.model, cfg.languageMode)),
    })) as { status: number; body?: string };

    if (!resp || resp.status < 200 || resp.status >= 300 || !resp.body) return null;
    return parseLlmClusterResponse(resp.body, tabs);
  } catch (err) {
    console.warn("[topic-tidy-tabs] tiny LLM fallback to built-in classifier:", String(err));
    return null;
  }
}

async function selectTabsToTidy(manual: boolean): Promise<LooseTab[] | null> {
  if (
    !manual &&
    (!(await readBoolSetting(AUTO_ENABLED_KEY, false)) || Date.now() - lastAutoRunAt < AUTO_COOLDOWN_MS)
  ) {
    return null;
  }

  const loose = getLooseTabs();
  if (manual) {
    if (loose.length < 2) {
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

async function createClusterGroups(
  clusters: TopicCluster[],
): Promise<{ ok: boolean; createdIds: string[]; errorMessage?: string }> {
  const ops = clusters.map((c) => ({
    op: "group.create",
    tabs: c.tabIds,
    pinned: false,
    name: c.name,
    color: c.color,
    icon: c.icon,
  }));

  const reply = await callArdiaApply(ops);
  if (!reply.ok) {
    return { ok: false, createdIds: [], errorMessage: reply.error };
  }

  const createdIds = (reply.results || [])
    .map((r) => r.group)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  return { ok: true, createdIds };
}

async function finalizeTidyResult(
  clusters: TopicCluster[],
  createdIds: string[],
  usedAi: boolean,
  manual: boolean,
): Promise<void> {
  if (createdIds.length > 0) {
    hasUndo = true;
    await set(UNDO_KEY, createdIds);
  }
  lastAutoFingerprint = looseFingerprint(getLooseTabs());
  const totalTabs = clusters.reduce((acc, c) => acc + c.tabIds.length, 0);
  const names = clusters.map((c) => c.name).join(", ");
  const tag = usedAi ? " (AI)" : "";
  const prefix = manual ? "Grouped " : "Auto-grouped ";
  await notify(`Topic Tidy Tabs${tag}`, `${prefix}${totalTabs} tabs into ${clusters.length} topics: ${names}`);
}

export async function runTopicTidy(options: { manual: boolean }): Promise<void> {
  if (running) return;
  running = true;
  emitUiState();
  try {
    const loose = await selectTabsToTidy(options.manual);
    if (!loose) return;

    const enriched = await enrichWithPageContent(loose);
    const llmClusters = await tryLlmCluster(enriched);
    const clusters = llmClusters ?? classifyHeuristic(enriched);
    if (clusters.length === 0) {
      if (options.manual) await notify("Topic Tidy Tabs", "No related topic groups found among loose tabs.");
      return;
    }

    const applied = await createClusterGroups(clusters);
    if (!applied.ok) {
      if (options.manual) await notify("Topic Tidy Tabs", applied.errorMessage || "Could not create topic groups.");
      return;
    }

    await finalizeTidyResult(clusters, applied.createdIds, Boolean(llmClusters), options.manual);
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

async function ungroupIds(groupIds: string[]): Promise<number> {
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

export async function undoLastTidy(): Promise<void> {
  const saved = await get(UNDO_KEY);
  const groupIds = Array.isArray(saved)
    ? saved.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  if (groupIds.length === 0) {
    hasUndo = false;
    emitUiState();
    await notify("Topic Tidy Tabs", "Nothing to undo.");
    return;
  }

  const ungrouped = await ungroupIds(groupIds);
  lastAutoFingerprint = looseFingerprint(getLooseTabs());
  lastAutoRunAt = Date.now();
  if (autoTimer) {
    clearTimeout(autoTimer);
    autoTimer = null;
  }

  hasUndo = false;
  await set(UNDO_KEY, []);
  emitUiState();
  await notify(
    "Topic Tidy Tabs",
    ungrouped > 0
      ? `Ungrouped ${ungrouped} topic group${ungrouped === 1 ? "" : "s"}.`
      : "No matching groups remained to ungroup.",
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
