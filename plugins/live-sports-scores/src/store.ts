import { notify, registerDock, registerSlot, unregister } from "ardia/chrome";
import { fetch } from "ardia/net";
import { get, set } from "ardia/storage";
import { open as openTab } from "ardia/tabs";
import {
  computePollDelayMs,
  detectScoreIncreases,
  detectScoreNotifications,
  parseEspnScoreboardStrict,
  parseEspnTeams,
  reconcileLiveClocks,
  scoreboardUrl,
  selectActiveLiveCardGames,
  sortGames,
  teamsUrl,
} from "./espn";
import { DEFAULT_PREFS, LEAGUE_BY_ID, sanitizePrefs } from "./leagues";
import type {
  DateSlate,
  GameSummary,
  LeagueFilter,
  LeagueId,
  SportsPrefs,
  TeamOption,
} from "./leagues";
import { stepClampedIndex } from "./gesture";

const STORAGE_KEY = "prefs.v1";

const ESPN_HEADERS = {
  Accept: "application/json",
  "Cache-Control": "no-cache",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

export interface StoreSnapshot {
  ready: boolean;
  prefs: SportsPrefs;
  games: GameSummary[];
  slateGames: GameSummary[];
  selectedSlate: DateSlate;
  slateLoading: boolean;
  liveCardGames: GameSummary[];
  scoreFlashes: Record<string, number>;
  loading: boolean;
  error: string | null;
  staleLeagues: LeagueId[];
  updatedAt: string;
  clockNowMs: number;
  popoverOpen: boolean;
  onboardingOpen: boolean;
  selectedLeague: LeagueFilter;
  activeCardGameId: string | null;
  cardPulseSeq: number;
  cardPulseDir: -1 | 1;
  teamsByLeague: Partial<Record<LeagueId, TeamOption[]>>;
  loadingTeams: LeagueId[];
  teamErrors: LeagueId[];
  logoCache: Record<string, string>;
}

export type EditableOnboardingPrefs = Pick<
  SportsPrefs,
  | "placement"
  | "footerCorner"
  | "leagues"
  | "favoriteTeams"
  | "autoPinFavorites"
  | "notifyFavorites"
  | "autoCycleLiveCard"
>;

type Listener = () => void;

const viewListeners = new Map<string, Listener>();
let state: StoreSnapshot = {
  ready: false,
  prefs: { ...DEFAULT_PREFS },
  games: [],
  slateGames: [],
  selectedSlate: "today",
  slateLoading: false,
  liveCardGames: [],
  scoreFlashes: {},
  loading: false,
  error: null,
  staleLeagues: [],
  updatedAt: "Not checked yet",
  clockNowMs: Date.now(),
  popoverOpen: false,
  onboardingOpen: false,
  selectedLeague: "all",
  activeCardGameId: null,
  cardPulseSeq: 0,
  cardPulseDir: 1,
  teamsByLeague: {},
  loadingTeams: [],
  teamErrors: [],
  logoCache: {},
};

let booted = false;
let prefsGeneration = 0;
let slateGeneration = 0;
let pollScheduleGen = 0;
let flashScheduleGen = 0;
let autoCycleScheduleGen = 0;
let clockScheduleGen = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let flashTimer: ReturnType<typeof setTimeout> | null = null;
let autoCycleTimer: ReturnType<typeof setInterval> | null = null;
let wakeTimer: ReturnType<typeof setInterval> | null = null;
let clockTimer: ReturnType<typeof setInterval> | null = null;
let wakeStarted = false;
let lastWakeBeatAt = Date.now();
let lastPollCompletedAt = 0;
let cardHovered = false;
let manualPauseUntil = 0;
let clockPauseUntil = 0;
let fetchInFlight = false;
let refreshQueued = false;
let liveCardHandle: unknown = null;
let dockHandle: unknown = null;
let reconcileRunning = false;
let reconcilePending = false;
let pendingDockRemount = false;
let gamesByLeague: Partial<Record<LeagueId, GameSummary[]>> = {};
const teamFetchInFlight = new Set<LeagueId>();
const logoFetchInFlight = new Set<string>();
const dismissedAutoPins = new Set<string>();
let saveChain: Promise<void> = Promise.resolve();

function emit(): void {
  for (const listener of viewListeners.values()) {
    try {
      listener();
    } catch {}
  }
}

function setState(patch: Partial<StoreSnapshot>): void {
  state = { ...state, ...patch };
  emit();
}

function formatClock(date: Date): string {
  const hours24 = date.getHours();
  const suffix = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  const mins = String(date.getMinutes()).padStart(2, "0");
  return `${hours12}:${mins} ${suffix}`;
}

function extractHandle(result: unknown): unknown {
  if (result && typeof result === "object" && "handle" in result) {
    return (result as { handle: unknown }).handle;
  }
  return result ?? null;
}

async function safeUnregister(handle: unknown): Promise<void> {
  if (handle === null || handle === undefined) return;
  try {
    await unregister(handle);
  } catch {}
}

function wantsLiveCard(): boolean {
  return (
    state.prefs.onboarded &&
    state.prefs.placement !== "icon-only" &&
    state.liveCardGames.length > 0
  );
}

function wantsDockPanel(): boolean {
  return state.onboardingOpen || state.popoverOpen;
}

async function reconcileLiveCardSlot(): Promise<void> {
  const want = wantsLiveCard();
  if (want && liveCardHandle === null) {
    let created: unknown = null;
    try {
      created = extractHandle(
        await registerSlot({
          slot: "sidebar.footer",
          mode: "prepend",
          view: "src/live-card.tsx",
        }),
      );
    } catch {}
    if (created !== null && !wantsLiveCard()) {
      await safeUnregister(created);
      return;
    }
    liveCardHandle = created;
  } else if (!want && liveCardHandle !== null) {
    const old = liveCardHandle;
    liveCardHandle = null;
    await safeUnregister(old);
  }
}

async function reconcileDockSlot(forceRemount: boolean): Promise<void> {
  if (forceRemount && dockHandle !== null) {
    const old = dockHandle;
    dockHandle = null;
    await safeUnregister(old);
  }
  const want = wantsDockPanel();
  if (want && dockHandle === null) {
    let created: unknown = null;
    try {
      created = extractHandle(
        await registerDock({
          id: "live-sports-scores",
          title: "Live Sports",
          edge: "right",
          view: "src/dock.tsx",
        }),
      );
    } catch {}
    if (created !== null && !wantsDockPanel()) {
      await safeUnregister(created);
      return;
    }
    dockHandle = created;
  } else if (!want && dockHandle !== null) {
    const old = dockHandle;
    dockHandle = null;
    await safeUnregister(old);
  }
}

async function reconcileDynamicChrome(forceRemountDock = false): Promise<void> {
  if (forceRemountDock) pendingDockRemount = true;
  if (reconcileRunning) {
    reconcilePending = true;
    return;
  }
  reconcileRunning = true;
  try {
    do {
      reconcilePending = false;
      const remount = pendingDockRemount;
      pendingDockRemount = false;
      await reconcileLiveCardSlot();
      await reconcileDockSlot(remount);
    } while (reconcilePending || pendingDockRemount);
  } finally {
    reconcileRunning = false;
  }
}

// Defer store-owned timers onto a microtask so Ardia's QuickJS runtime sees
// `current === null` and never attaches global timers to a transient view's
// `subs` teardown set (which would cancel background polling on dock close).
function runDetached(fn: () => void): void {
  void Promise.resolve().then(fn);
}

function scheduleNextPoll(): void {
  pollScheduleGen += 1;
  const gen = pollScheduleGen;
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (!state.prefs.onboarded) return;
  const delay = computePollDelayMs(
    state.games,
    state.popoverOpen,
    wantsLiveCard(),
  );
  runDetached(() => {
    if (gen !== pollScheduleGen || !state.prefs.onboarded) return;
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void refreshScores();
    }, delay);
  });
}

function persistPrefs(next: SportsPrefs): Promise<void> {
  saveChain = saveChain
    .then(() => set(STORAGE_KEY, next))
    .catch(() => {});
  return saveChain;
}

function resolveActiveCardId(
  liveCardGames: readonly GameSummary[],
  currentId: string | null,
): string | null {
  if (liveCardGames.length === 0) return null;
  if (currentId && liveCardGames.some((g) => g.id === currentId)) return currentId;
  return liveCardGames[0].id;
}

function collectEnabledGames(leagues: readonly LeagueId[]): GameSummary[] {
  const combined: GameSummary[] = [];
  for (const league of leagues) {
    const cached = gamesByLeague[league];
    if (cached) combined.push(...cached);
  }
  return combined;
}

function deriveGameState(prefs: SportsPrefs): {
  games: GameSummary[];
  liveCardGames: GameSummary[];
  activeCardGameId: string | null;
} {
  const raw = collectEnabledGames(prefs.leagues);
  const games = sortGames(raw, prefs.favoriteTeams, prefs.pinnedGameIds);
  const liveCardGames = selectActiveLiveCardGames(games, prefs, dismissedAutoPins);
  return {
    games,
    liveCardGames,
    activeCardGameId: resolveActiveCardId(liveCardGames, state.activeCardGameId),
  };
}

async function fetchLeagueGames(
  league: LeagueId,
  slate: DateSlate = "today",
): Promise<{
  league: LeagueId;
  games: GameSummary[];
  ok: boolean;
}> {
  try {
    const res = await fetch(scoreboardUrl(league, slate), {
      method: "GET",
      headers: ESPN_HEADERS,
      timeoutMs: 8000,
    });
    if (res.status < 200 || res.status >= 300 || !res.body) {
      return { league, games: [], ok: false };
    }
    const parsed = parseEspnScoreboardStrict(league, res.body);
    return { league, games: parsed.games, ok: parsed.ok };
  } catch {
    return { league, games: [], ok: false };
  }
}

const SCORE_FLASH_MS = 2800;
const AUTO_CYCLE_MS = 14_000;
const MANUAL_PAUSE_MS = 25_000;
const CLOCK_TICK_MS = 1_000;
const CLOCK_SWIPE_PAUSE_MS = 1_500;
const WAKE_BEAT_MS = 15_000;
const WAKE_DRIFT_MS = 45_000;
const WATCHDOG_GRACE_MS = 5_000;

function recordScoreFlashes(keys: readonly string[]): void {
  if (keys.length === 0) return;
  const expiresAt = Date.now() + SCORE_FLASH_MS;
  const next: Record<string, number> = { ...state.scoreFlashes };
  for (const key of keys) next[key] = expiresAt;
  setState({ scoreFlashes: next });
  flashScheduleGen += 1;
  const gen = flashScheduleGen;
  if (flashTimer !== null) {
    clearTimeout(flashTimer);
    flashTimer = null;
  }
  runDetached(() => {
    if (gen !== flashScheduleGen) return;
    flashTimer = setTimeout(() => {
      flashTimer = null;
      const now = Date.now();
      const kept: Record<string, number> = {};
      for (const [k, exp] of Object.entries(state.scoreFlashes)) {
        if (exp > now) kept[k] = exp;
      }
      setState({ scoreFlashes: kept });
    }, SCORE_FLASH_MS + 80);
  });
}

function shouldAutoCycle(): boolean {
  if (!state.prefs.autoCycleLiveCard || cardHovered) return false;
  const liveCount = state.liveCardGames.filter((g) => g.phase === "live").length;
  return liveCount >= 2;
}

function syncAutoCycleTimer(): void {
  autoCycleScheduleGen += 1;
  const gen = autoCycleScheduleGen;
  if (!shouldAutoCycle()) {
    if (autoCycleTimer !== null) {
      clearInterval(autoCycleTimer);
      autoCycleTimer = null;
    }
    return;
  }
  if (autoCycleTimer !== null) return;
  runDetached(() => {
    if (gen !== autoCycleScheduleGen || !shouldAutoCycle() || autoCycleTimer !== null) return;
    autoCycleTimer = setInterval(() => {
      if (!shouldAutoCycle() || Date.now() < manualPauseUntil) return;
      const list = state.liveCardGames;
      if (list.length <= 1) return;
      const idx = list.findIndex((g) => g.id === state.activeCardGameId);
      const base = idx === -1 ? 0 : idx;
      const nextIdx = (base + 1) % list.length;
      setState({
        activeCardGameId: list[nextIdx].id,
        cardPulseSeq: state.cardPulseSeq + 1,
        cardPulseDir: nextIdx > base ? 1 : -1,
      });
    }, AUTO_CYCLE_MS);
  });
}

function hasRunningClock(games: readonly GameSummary[]): boolean {
  return games.some((g) => g.phase === "live" && g.clock?.running === true);
}

function activeCardHasRunningClock(): boolean {
  if (!wantsLiveCard()) return false;
  const current =
    state.liveCardGames.find((g) => g.id === state.activeCardGameId) ??
    state.liveCardGames[0];
  return Boolean(current && current.phase === "live" && current.clock?.running === true);
}

function dockHasRunningClock(): boolean {
  return (
    state.popoverOpen &&
    !state.onboardingOpen &&
    state.selectedSlate === "today" &&
    hasRunningClock(state.games)
  );
}

function notifyView(key: string): void {
  const listener = viewListeners.get(key);
  if (!listener) return;
  try {
    listener();
  } catch {}
}

function tickRealtimeClock(): void {
  const cardLive = activeCardHasRunningClock();
  const dockLive = dockHasRunningClock();
  if (!cardLive && !dockLive) {
    syncRealtimeClockTimer();
    return;
  }
  const now = Date.now();
  state = { ...state, clockNowMs: now };
  if (cardLive && now >= clockPauseUntil) notifyView("live-card");
  if (dockLive) notifyView("dock");
}

function syncRealtimeClockTimer(): void {
  clockScheduleGen += 1;
  const gen = clockScheduleGen;
  const needed =
    (wantsLiveCard() && hasRunningClock(state.liveCardGames)) || dockHasRunningClock();
  if (!needed) {
    if (clockTimer !== null) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    return;
  }
  if (clockTimer !== null) return;
  runDetached(() => {
    if (gen !== clockScheduleGen || clockTimer !== null) return;
    clockTimer = setInterval(tickRealtimeClock, CLOCK_TICK_MS);
  });
}

function isPollOverdue(now: number): boolean {
  if (fetchInFlight || lastPollCompletedAt <= 0) return false;
  const expected = computePollDelayMs(
    state.games,
    state.popoverOpen,
    wantsLiveCard(),
    now,
  );
  return now - lastPollCompletedAt >= expected + WATCHDOG_GRACE_MS;
}

function startWakeHeartbeat(): void {
  if (wakeStarted) return;
  wakeStarted = true;
  lastWakeBeatAt = Date.now();
  runDetached(() => {
    if (wakeTimer !== null) return;
    wakeTimer = setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastWakeBeatAt;
      lastWakeBeatAt = now;
      if (!state.prefs.onboarded) return;
      if (elapsed > WAKE_DRIFT_MS || isPollOverdue(now)) {
        void refreshScores();
      }
    }, WAKE_BEAT_MS);
  });
}

function emitNotifications(
  prevGames: readonly GameSummary[],
  nextGames: readonly GameSummary[],
): void {
  if (!state.prefs.notifyFavorites) return;
  const alerts = detectScoreNotifications(prevGames, nextGames, state.prefs.favoriteTeams);
  if (alerts.length === 0) return;
  for (const alert of alerts.slice(0, 2)) {
    void notify(alert.title, alert.body);
  }
  if (alerts.length > 2) {
    void notify("Live Sports", `+${alerts.length - 2} more favorite game updates`);
  }
}

function collectPrioritizedLogoUrls(
  liveCardGames: readonly GameSummary[],
  games: readonly GameSummary[],
): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const game of [...liveCardGames, ...games]) {
    for (const side of [game.away, game.home]) {
      const url = side?.logo;
      if (!url || seen.has(url) || state.logoCache[url] || logoFetchInFlight.has(url)) {
        continue;
      }
      seen.add(url);
      urls.push(url);
    }
  }
  return urls.slice(0, 60);
}

async function fetchLogoDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: ESPN_HEADERS,
      encoding: "base64",
      timeoutMs: 6000,
    });
    if (res.status < 200 || res.status >= 300 || !res.body) return null;
    const rawCt = res.headers?.["content-type"] ?? res.headers?.["Content-Type"] ?? "image/png";
    const mime = rawCt.split(";")[0].trim() || "image/png";
    return `data:${mime};base64,${res.body}`;
  } catch {
    return null;
  }
}

async function prefetchGameLogos(
  liveCardGames: readonly GameSummary[],
  games: readonly GameSummary[],
): Promise<void> {
  const urls = collectPrioritizedLogoUrls(liveCardGames, games);
  if (urls.length === 0) return;

  const BATCH_SIZE = 6;
  for (let i = 0; i < urls.length; i += BATCH_SIZE) {
    const batch = urls.slice(i, i + BATCH_SIZE);
    for (const url of batch) logoFetchInFlight.add(url);
    const fetched = await Promise.all(
      batch.map(async (url) => ({ url, data: await fetchLogoDataUri(url) })),
    );
    const additions: Record<string, string> = {};
    let added = 0;
    for (const item of fetched) {
      logoFetchInFlight.delete(item.url);
      if (item.data) {
        additions[item.url] = item.data;
        added += 1;
      }
    }
    if (added > 0) {
      setState({ logoCache: { ...state.logoCache, ...additions } });
    }
  }
}

function formatErrorStatus(failed: readonly LeagueId[], anyOk: boolean): string | null {
  if (failed.length === 0) return null;
  if (!anyOk) return "Could not reach ESPN scoreboard API";
  const labels = failed.map((id) => LEAGUE_BY_ID[id].label).join(", ");
  return `${labels} failed to refresh`;
}

function mergeLeagueResults(
  results: ReadonlyArray<{ league: LeagueId; games: GameSummary[]; ok: boolean }>,
  nowMs: number,
): { failed: LeagueId[]; anyOk: boolean } {
  const failed: LeagueId[] = [];
  let anyOk = false;
  for (const r of results) {
    if (r.ok) {
      anyOk = true;
      const reconciled = reconcileLiveClocks(gamesByLeague[r.league] ?? [], r.games, nowMs);
      gamesByLeague = { ...gamesByLeague, [r.league]: reconciled };
    } else {
      failed.push(r.league);
    }
  }
  return { failed, anyOk };
}

export async function refreshScores(): Promise<void> {
  if (state.prefs.leagues.length === 0) return;
  if (fetchInFlight) {
    refreshQueued = true;
    return;
  }
  fetchInFlight = true;
  const gen = prefsGeneration;
  const targetLeagues = [...state.prefs.leagues];
  setState({ loading: true });

  try {
    const prevGames = state.games;
    const results = await Promise.all(
      targetLeagues.map((league) => fetchLeagueGames(league, "today")),
    );
    if (gen !== prefsGeneration) return;

    const nowMs = Date.now();
    const { failed, anyOk } = mergeLeagueResults(results, nowMs);
    const derived = deriveGameState(state.prefs);
    setState({
      loading: false,
      games: derived.games,
      liveCardGames: derived.liveCardGames,
      activeCardGameId: derived.activeCardGameId,
      staleLeagues: failed,
      error: formatErrorStatus(failed, anyOk),
      updatedAt: anyOk ? `Updated ${formatClock(new Date(nowMs))}` : state.updatedAt,
      clockNowMs: nowMs,
    });
    if (anyOk) {
      recordScoreFlashes(detectScoreIncreases(prevGames, derived.games));
      emitNotifications(prevGames, derived.games);
      void prefetchGameLogos(derived.liveCardGames, derived.games);
    }
  } finally {
    fetchInFlight = false;
    lastPollCompletedAt = Date.now();
    if (state.loading) setState({ loading: false });
    await reconcileDynamicChrome();
    syncAutoCycleTimer();
    syncRealtimeClockTimer();
    if (refreshQueued) {
      refreshQueued = false;
      void refreshScores();
    } else {
      scheduleNextPoll();
    }
  }
}

export async function bootStore(): Promise<void> {
  if (booted) return;
  booted = true;
  let loaded = DEFAULT_PREFS;
  try {
    const stored = await get(STORAGE_KEY);
    if (stored) loaded = sanitizePrefs(stored);
  } catch {}

  const needsSetup = !loaded.onboarded;
  const autoOpenDock = !needsSetup && loaded.placement === "dock";
  setState({
    ready: true,
    prefs: loaded,
    onboardingOpen: state.onboardingOpen || needsSetup,
    popoverOpen: state.popoverOpen || autoOpenDock,
  });

  await reconcileDynamicChrome();
  startWakeHeartbeat();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  if (!needsSetup) {
    void refreshScores();
  }
}

export function getSnapshot(): StoreSnapshot {
  return state;
}

export function subscribeView(key: string, listener: Listener): () => void {
  viewListeners.set(key, listener);
  return () => {
    if (viewListeners.get(key) === listener) viewListeners.delete(key);
  };
}

export function togglePopover(): void {
  if (state.onboardingOpen) {
    setState({ onboardingOpen: false, popoverOpen: false });
    void reconcileDynamicChrome();
    return;
  }
  if (!state.prefs.onboarded) {
    setState({ onboardingOpen: true, popoverOpen: false });
    void reconcileDynamicChrome(true);
    return;
  }
  const nextOpen = !state.popoverOpen;
  setState({ popoverOpen: nextOpen, onboardingOpen: false });
  void reconcileDynamicChrome(nextOpen);
  syncRealtimeClockTimer();
  if (nextOpen) void refreshScores();
  else scheduleNextPoll();
}

export function closeOverlays(): void {
  if (!state.popoverOpen && !state.onboardingOpen) return;
  setState({ popoverOpen: false, onboardingOpen: false });
  void reconcileDynamicChrome();
  syncRealtimeClockTimer();
  scheduleNextPoll();
}

export function openOnboarding(): void {
  setState({ onboardingOpen: true, popoverOpen: false });
  void reconcileDynamicChrome(true);
}

export async function completeOnboarding(
  edits: EditableOnboardingPrefs,
): Promise<void> {
  prefsGeneration += 1;
  const merged = sanitizePrefs({
    ...state.prefs,
    ...edits,
    onboarded: true,
  });
  const enabledSet = new Set(merged.leagues);
  const prunedCache: Partial<Record<LeagueId, GameSummary[]>> = {};
  for (const league of merged.leagues) {
    if (gamesByLeague[league]) prunedCache[league] = gamesByLeague[league];
  }
  gamesByLeague = prunedCache;
  const validFilter: LeagueFilter =
    state.selectedLeague === "all" ||
    (state.selectedLeague === "starred" && merged.favoriteTeams.length > 0) ||
    (state.selectedLeague !== "starred" && enabledSet.has(state.selectedLeague))
      ? state.selectedLeague
      : "all";
  const derived = deriveGameState(merged);

  setState({
    prefs: merged,
    onboardingOpen: false,
    popoverOpen: true,
    selectedLeague: validFilter,
    selectedSlate: "today",
    slateGames: [],
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
    staleLeagues: state.staleLeagues.filter((id) => enabledSet.has(id)),
  });
  await persistPrefs(merged);
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  void refreshScores();
}

export async function togglePinGame(gameId: string): Promise<void> {
  if (state.prefs.placement === "icon-only") return;
  const existing = state.prefs.pinnedGameIds;
  const isManual = existing.includes(gameId);
  const isShownOnCard = state.liveCardGames.some((g) => g.id === gameId);

  let pinnedGameIds = existing;
  if (isManual) {
    pinnedGameIds = existing.filter((id) => id !== gameId);
    dismissedAutoPins.add(gameId);
  } else if (isShownOnCard) {
    dismissedAutoPins.add(gameId);
  } else {
    dismissedAutoPins.delete(gameId);
    pinnedGameIds = [...existing, gameId].slice(-24);
  }
  if (dismissedAutoPins.size > 64) dismissedAutoPins.clear();

  const nextPrefs: SportsPrefs = { ...state.prefs, pinnedGameIds };
  const derived = deriveGameState(nextPrefs);
  setState({
    prefs: nextPrefs,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
  });
  await persistPrefs(nextPrefs);
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  scheduleNextPoll();
}

export async function toggleFavoriteTeam(key: string): Promise<void> {
  const existing = state.prefs.favoriteTeams;
  const has = existing.includes(key);
  const favoriteTeams = has
    ? existing.filter((item) => item !== key)
    : [...existing, key];
  const nextPrefs = sanitizePrefs({ ...state.prefs, favoriteTeams });
  const derived = deriveGameState(nextPrefs);
  const nextFilter: LeagueFilter =
    state.selectedLeague === "starred" && nextPrefs.favoriteTeams.length === 0
      ? "all"
      : state.selectedLeague;
  setState({
    prefs: nextPrefs,
    selectedLeague: nextFilter,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
  });
  await persistPrefs(nextPrefs);
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  scheduleNextPoll();
}

export function selectLeagueFilter(league: LeagueFilter): void {
  setState({ selectedLeague: league });
}

export async function selectDateSlate(slate: DateSlate): Promise<void> {
  if (slate === "today") {
    slateGeneration += 1;
    setState({ selectedSlate: "today", slateGames: [], slateLoading: false });
    syncRealtimeClockTimer();
    void refreshScores();
    return;
  }
  const gen = ++slateGeneration;
  setState({ selectedSlate: slate, slateLoading: true });
  syncRealtimeClockTimer();
  const targetLeagues = [...state.prefs.leagues];
  const results = await Promise.all(
    targetLeagues.map((league) => fetchLeagueGames(league, slate)),
  );
  if (gen !== slateGeneration) return;
  const combined: GameSummary[] = [];
  for (const r of results) {
    if (r.ok) combined.push(...r.games);
  }
  const sorted = sortGames(combined, state.prefs.favoriteTeams, state.prefs.pinnedGameIds);
  setState({ slateGames: sorted, slateLoading: false });
  void prefetchGameLogos([], sorted);
}

export function noteManualCardInteraction(): void {
  const now = Date.now();
  manualPauseUntil = now + MANUAL_PAUSE_MS;
  clockPauseUntil = now + CLOCK_SWIPE_PAUSE_MS;
}

export function setCardHovered(hovered: boolean): void {
  if (cardHovered === hovered) return;
  cardHovered = hovered;
  syncAutoCycleTimer();
}

export function stepCardIndex(delta: number): void {
  const list = state.liveCardGames;
  if (list.length <= 1 || delta === 0) return;
  noteManualCardInteraction();
  const idx = list.findIndex((g) => g.id === state.activeCardGameId);
  const base = idx === -1 ? 0 : idx;
  const nextIdx = stepClampedIndex(base, list.length, delta);
  if (nextIdx === base) return;
  setState({ activeCardGameId: list[nextIdx].id });
}

export function triggerCardStepCommand(delta: -1 | 1): void {
  const list = state.liveCardGames;
  if (list.length <= 1) return;
  noteManualCardInteraction();
  const idx = list.findIndex((g) => g.id === state.activeCardGameId);
  const base = idx === -1 ? 0 : idx;
  const nextIdx = stepClampedIndex(base, list.length, delta);
  if (nextIdx === base) return;
  setState({
    activeCardGameId: list[nextIdx].id,
    cardPulseSeq: state.cardPulseSeq + 1,
    cardPulseDir: delta,
  });
}

export async function restoreAutoPinnedGames(): Promise<void> {
  const count = dismissedAutoPins.size;
  if (count === 0) {
    void notify("Live Sports", "No dismissed favorite games to restore.");
    return;
  }
  dismissedAutoPins.clear();
  const derived = deriveGameState(state.prefs);
  setState({
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
  });
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  scheduleNextPoll();
  void notify("Live Sports", "Restored auto-pinned favorite games.");
}

export async function toggleAutoCycleLiveCard(): Promise<void> {
  const nextVal = !state.prefs.autoCycleLiveCard;
  const nextPrefs: SportsPrefs = { ...state.prefs, autoCycleLiveCard: nextVal };
  setState({ prefs: nextPrefs });
  await persistPrefs(nextPrefs);
  syncAutoCycleTimer();
  void notify(
    "Live Sports",
    nextVal ? "Auto-cycle live pinned games: On (every 14s)" : "Auto-cycle live pinned games: Off",
  );
}

export async function ensureLeagueTeams(
  league: LeagueId,
  forceRetry = false,
): Promise<void> {
  if (LEAGUE_BY_ID[league].kind !== "team") return;
  if (!forceRetry && state.teamsByLeague[league]) return;
  if (teamFetchInFlight.has(league)) return;
  teamFetchInFlight.add(league);
  setState({
    loadingTeams: Array.from(new Set([...state.loadingTeams, league])),
    teamErrors: state.teamErrors.filter((id) => id !== league),
  });
  let ok = false;
  try {
    const res = await fetch(teamsUrl(league), {
      method: "GET",
      headers: ESPN_HEADERS,
      timeoutMs: 8000,
    });
    if (res.status >= 200 && res.status < 300 && res.body) {
      const parsed = parseEspnTeams(league, res.body);
      if (parsed.length > 0) {
        ok = true;
        setState({
          teamsByLeague: { ...state.teamsByLeague, [league]: parsed },
        });
      }
    }
  } catch {
  } finally {
    teamFetchInFlight.delete(league);
    setState({
      loadingTeams: state.loadingTeams.filter((id) => id !== league),
      teamErrors: ok
        ? state.teamErrors.filter((id) => id !== league)
        : Array.from(new Set([...state.teamErrors, league])),
    });
  }
}

export async function openGameInTab(url: string | null): Promise<void> {
  if (!url || (!url.startsWith("https://") && !url.startsWith("http://"))) return;
  const targetUrl = url.startsWith("http://") ? `https://${url.slice(7)}` : url;
  try {
    await openTab(targetUrl, { background: false });
  } catch {
    void notify("Live Sports", `Could not open Gamecast tab: ${targetUrl}`);
  }
}
