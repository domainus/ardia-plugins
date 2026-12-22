import { notify, registerDock, registerSlot, unregister } from "ardia/chrome";
import { fetch } from "ardia/net";
import { get, set } from "ardia/storage";
import { open as openTab } from "ardia/tabs";
import {
  buildFavoriteSet,
  computePollDelayMs,
  detectScoreIncreases,
  detectScoreNotifications,
  findExpiredFinalGameIds,
  freezeLeagueClocks,
  isFavoriteGame,
  nextFinalDismissDelayMs,
  parseEspnScoreboardStrict,
  parseEspnTeams,
  reconcileLiveClocks,
  scoreboardUrl,
  selectActiveLiveCardGames,
  selectDueLeagues,
  sortGames,
  syncFinalTimestamps,
  teamsUrl,
} from "./espn";
import {
  AUTO_DISMISS_FINAL_OPTIONS,
  DEFAULT_PREFS,
  LEAGUE_BY_ID,
  sanitizePrefs,
} from "./leagues";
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
  | "autoDismissFinalMins"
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
let finalDismissScheduleGen = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let flashTimer: ReturnType<typeof setTimeout> | null = null;
let autoCycleTimer: ReturnType<typeof setInterval> | null = null;
let wakeTimer: ReturnType<typeof setInterval> | null = null;
let clockTimer: ReturnType<typeof setInterval> | null = null;
let finalDismissTimer: ReturnType<typeof setTimeout> | null = null;
let wakeIntervalMs = 0;
let wakeScheduleGen = 0;
let lastWakeBeatAt = Date.now();
let cardHovered = false;
let manualPauseUntil = 0;
let clockPauseUntil = 0;
let fetchInFlight = false;
let refreshQueued = false;
let queuedForceAll = false;
let liveCardHandle: unknown = null;
let dockHandle: unknown = null;
let reconcileRunning = false;
let reconcilePending = false;
let pendingDockRemount = false;
let gamesByLeague: Partial<Record<LeagueId, GameSummary[]>> = {};
let rawBodyByLeague: Partial<Record<LeagueId, string>> = {};
let leagueNextDueAt: Partial<Record<LeagueId, number>> = {};
let lastFooterSig = "";
let lastLiveCardSig = "";
const teamFetchInFlight = new Set<LeagueId>();
const logoFetchInFlight = new Set<string>();
const dismissedAutoPins = new Set<string>();
const seenLiveIds = new Set<string>();
let finalSeenAt = new Map<string, number>();
let saveChain: Promise<void> = Promise.resolve();

function computeFooterSig(snap: StoreSnapshot): string {
  const anyOpen = snap.onboardingOpen || snap.popoverOpen;
  const hasLive = snap.games.some((g) => g.phase === "live");
  const needsSetup = snap.ready && !snap.prefs.onboarded;
  const hasError = Boolean(snap.error);
  return `${anyOpen}|${hasLive}|${needsSetup}|${hasError}|${snap.prefs.footerCorner}`;
}

function summarizeSideSig(
  side: GameSummary["away"],
  flashKey: string,
  snap: StoreSnapshot,
): string {
  if (!side) return "";
  const logoReady = side.logo && snap.logoCache[side.logo] ? 1 : 0;
  const flashing = snap.scoreFlashes[flashKey] ? 1 : 0;
  const poss = side.hasPossession ? 1 : 0;
  return `${side.score}:${poss}:${logoReady}:${flashing}`;
}

function summarizeCardGameSig(game: GameSummary, snap: StoreSnapshot): string {
  const awaySig = summarizeSideSig(game.away, `${game.id}:away`, snap);
  const homeSig = summarizeSideSig(game.home, `${game.id}:home`, snap);
  const c = game.clock;
  const clk = c ? `${c.seconds}:${Number(c.running)}:${c.fetchedAtMs}` : "";
  const rz = game.situation?.isRedZone ? 1 : 0;
  return `${game.id}|${game.phase}|${game.statusText}|${awaySig}|${homeSig}|${rz}|${clk}`;
}

function computeLiveCardSig(snap: StoreSnapshot): string {
  const list = snap.liveCardGames;
  if (list.length === 0) return "empty";
  const parts = [
    snap.activeCardGameId ?? "",
    String(snap.cardPulseSeq),
    String(snap.cardPulseDir),
  ];
  for (const game of list) parts.push(summarizeCardGameSig(game, snap));
  return parts.join(";");
}

function emitSelective(): void {
  const footerSig = computeFooterSig(state);
  if (footerSig !== lastFooterSig) {
    lastFooterSig = footerSig;
    notifyView("footer");
  }
  const cardSig = computeLiveCardSig(state);
  if (cardSig !== lastLiveCardSig) {
    lastLiveCardSig = cardSig;
    if (viewListeners.has("live-card")) notifyView("live-card");
  }
  if ((state.popoverOpen || state.onboardingOpen) && viewListeners.has("dock")) {
    notifyView("dock");
  }
}

function setState(patch: Partial<StoreSnapshot>): void {
  state = { ...state, ...patch };
  emitSelective();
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
  if (
    !forceRemountDock &&
    !reconcileRunning &&
    wantsLiveCard() === (liveCardHandle !== null) &&
    wantsDockPanel() === (dockHandle !== null)
  ) {
    return;
  }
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

const MIN_POLL_WAIT_MS = 2_000;
const FAILED_RETRY_MS = 30_000;

function leagueHasLiveCard(league: LeagueId): boolean {
  if (!wantsLiveCard()) return false;
  return state.liveCardGames.some((g) => g.league === league);
}

function clampLeagueDueTimes(nowMs: number): void {
  for (const league of state.prefs.leagues) {
    const games = gamesByLeague[league];
    if (!games) continue;
    const maxDelay = computePollDelayMs(
      games,
      state.popoverOpen,
      leagueHasLiveCard(league),
      nowMs,
    );
    const curDue = leagueNextDueAt[league];
    if (curDue === undefined || curDue > nowMs + maxDelay) {
      leagueNextDueAt[league] = nowMs + maxDelay;
    }
  }
}

function computeNextPollWaitMs(nowMs: number): number {
  let earliest = Number.MAX_SAFE_INTEGER;
  for (const league of state.prefs.leagues) {
    const dueAt = leagueNextDueAt[league];
    if (dueAt === undefined) return MIN_POLL_WAIT_MS;
    if (dueAt < earliest) earliest = dueAt;
  }
  if (earliest === Number.MAX_SAFE_INTEGER) {
    return computePollDelayMs(state.games, state.popoverOpen, wantsLiveCard(), nowMs);
  }
  return Math.max(MIN_POLL_WAIT_MS, earliest - nowMs);
}

function scheduleNextPoll(): void {
  pollScheduleGen += 1;
  const gen = pollScheduleGen;
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (!state.prefs.onboarded) return;
  const nowMs = Date.now();
  clampLeagueDueTimes(nowMs);
  const delay = computeNextPollWaitMs(nowMs);
  runDetached(() => {
    if (gen !== pollScheduleGen || !state.prefs.onboarded) return;
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void refreshScores(false);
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

function recordObservedPhases(games: readonly GameSummary[], nowMs: number): void {
  for (const game of games) {
    if (game.phase === "live") seenLiveIds.add(game.id);
  }
  if (seenLiveIds.size > 128) seenLiveIds.clear();
  finalSeenAt = syncFinalTimestamps(games, finalSeenAt, nowMs);
}

function pruneExpiredPinsFromPrefs(
  prefs: SportsPrefs,
  games: readonly GameSummary[],
  nowMs: number,
): { prefs: SportsPrefs; changed: boolean } {
  const expired = findExpiredFinalGameIds(
    games,
    finalSeenAt,
    prefs.autoDismissFinalMins,
    nowMs,
  );
  if (expired.size === 0) return { prefs, changed: false };
  for (const id of expired) seenLiveIds.delete(id);
  const keptPins = prefs.pinnedGameIds.filter((id) => !expired.has(id));
  if (keptPins.length === prefs.pinnedGameIds.length) {
    return { prefs, changed: false };
  }
  return { prefs: { ...prefs, pinnedGameIds: keptPins }, changed: true };
}

function deriveGameState(prefs: SportsPrefs, nowMs = Date.now()): {
  games: GameSummary[];
  liveCardGames: GameSummary[];
  activeCardGameId: string | null;
} {
  const raw = collectEnabledGames(prefs.leagues);
  const games = sortGames(raw, prefs.favoriteTeams, prefs.pinnedGameIds);
  const liveCardGames = selectActiveLiveCardGames(
    games,
    prefs,
    dismissedAutoPins,
    { seenLiveIds, finalSeenAt, nowMs },
  );
  return {
    games,
    liveCardGames,
    activeCardGameId: resolveActiveCardId(liveCardGames, state.activeCardGameId),
  };
}

function syncFinalDismissTimer(): void {
  finalDismissScheduleGen += 1;
  const gen = finalDismissScheduleGen;
  if (finalDismissTimer !== null) {
    clearTimeout(finalDismissTimer);
    finalDismissTimer = null;
  }
  const delay = nextFinalDismissDelayMs(
    state.liveCardGames,
    finalSeenAt,
    state.prefs.autoDismissFinalMins,
  );
  if (delay === null) return;
  runDetached(() => {
    if (gen !== finalDismissScheduleGen) return;
    if (finalDismissTimer !== null) clearTimeout(finalDismissTimer);
    finalDismissTimer = setTimeout(() => {
      finalDismissTimer = null;
      void pruneExpiredFinalCards(Date.now());
    }, delay);
  });
}

async function pruneExpiredFinalCards(nowMs: number): Promise<void> {
  if (state.prefs.autoDismissFinalMins <= 0 || state.liveCardGames.length === 0) {
    syncFinalDismissTimer();
    return;
  }
  const pruned = pruneExpiredPinsFromPrefs(state.prefs, state.games, nowMs);
  const derived = deriveGameState(pruned.prefs, nowMs);
  const cardChanged =
    pruned.changed || derived.liveCardGames.length !== state.liveCardGames.length;
  if (!cardChanged) {
    syncFinalDismissTimer();
    return;
  }
  setState({
    prefs: pruned.prefs,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
  });
  if (pruned.changed) await persistPrefs(pruned.prefs);
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  syncFinalDismissTimer();
  syncWakeHeartbeat();
}

interface LeagueFetchOutcome {
  league: LeagueId;
  games: GameSummary[];
  ok: boolean;
  unchanged: boolean;
  rawBody: string | null;
}

async function fetchLeagueGames(
  league: LeagueId,
  slate: DateSlate = "today",
  prevRawBody?: string,
): Promise<LeagueFetchOutcome> {
  try {
    const res = await fetch(scoreboardUrl(league, slate), {
      method: "GET",
      headers: ESPN_HEADERS,
      timeoutMs: 8000,
    });
    if (res.status < 200 || res.status >= 300 || !res.body) {
      return { league, games: [], ok: false, unchanged: false, rawBody: null };
    }
    if (
      prevRawBody !== undefined &&
      res.body.length === prevRawBody.length &&
      res.body === prevRawBody
    ) {
      return { league, games: [], ok: true, unchanged: true, rawBody: prevRawBody };
    }
    const parsed = parseEspnScoreboardStrict(league, res.body);
    return {
      league,
      games: parsed.games,
      ok: parsed.ok,
      unchanged: false,
      rawBody: parsed.ok ? res.body : null,
    };
  } catch {
    return { league, games: [], ok: false, unchanged: false, rawBody: null };
  }
}

const SCORE_FLASH_MS = 2800;
const AUTO_CYCLE_MS = 14_000;
const MANUAL_PAUSE_MS = 25_000;
const CLOCK_TICK_MS = 1_000;
const CLOCK_SWIPE_PAUSE_MS = 1_500;
const WAKE_BEAT_ACTIVE_MS = 15_000;
const WAKE_BEAT_IDLE_MS = 60_000;
const WATCHDOG_GRACE_MS = 5_000;
const MAX_LOGO_CACHE = 120;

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

function dockVisibleGames(): GameSummary[] {
  const list = state.selectedSlate === "today" ? state.games : state.slateGames;
  const filter = state.selectedLeague;
  if (filter === "all") return list;
  if (filter === "starred") {
    const favs = buildFavoriteSet(state.prefs.favoriteTeams);
    return list.filter((g) => isFavoriteGame(g, favs));
  }
  return list.filter((g) => g.league === filter);
}

function dockHasRunningClock(): boolean {
  if (!state.popoverOpen || state.onboardingOpen || state.selectedSlate !== "today") {
    return false;
  }
  return hasRunningClock(dockVisibleGames());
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

function isAnyLeagueOverdue(nowMs: number): boolean {
  if (fetchInFlight) return false;
  for (const league of state.prefs.leagues) {
    const dueAt = leagueNextDueAt[league];
    if (dueAt !== undefined && nowMs >= dueAt + WATCHDOG_GRACE_MS) return true;
    const games = gamesByLeague[league];
    if (!games) continue;
    const expected = computePollDelayMs(
      games,
      state.popoverOpen,
      leagueHasLiveCard(league),
      nowMs,
    );
    if (dueAt !== undefined && dueAt > nowMs + expected + WATCHDOG_GRACE_MS) {
      leagueNextDueAt[league] = nowMs;
      return true;
    }
  }
  return false;
}

function desiredWakeIntervalMs(nowMs: number): number {
  const delay = computePollDelayMs(state.games, state.popoverOpen, wantsLiveCard(), nowMs);
  return delay <= 60_000 ? WAKE_BEAT_ACTIVE_MS : WAKE_BEAT_IDLE_MS;
}

function syncWakeHeartbeat(): void {
  const nextMs = desiredWakeIntervalMs(Date.now());
  if (wakeTimer !== null && wakeIntervalMs === nextMs) return;
  wakeScheduleGen += 1;
  const gen = wakeScheduleGen;
  if (wakeTimer !== null) {
    clearInterval(wakeTimer);
    wakeTimer = null;
  }
  wakeIntervalMs = nextMs;
  lastWakeBeatAt = Date.now();
  const driftThreshold = nextMs * 2 + 15_000;
  runDetached(() => {
    if (gen !== wakeScheduleGen || wakeTimer !== null) return;
    wakeTimer = setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastWakeBeatAt;
      lastWakeBeatAt = now;
      if (!state.prefs.onboarded) return;
      void pruneExpiredFinalCards(now);
      if (elapsed > driftThreshold) {
        void refreshScores(true);
      } else if (isAnyLeagueOverdue(now)) {
        void refreshScores(false);
      }
    }, nextMs);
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
  limit: number,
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
      if (urls.length >= limit) return urls;
    }
  }
  return urls;
}

function mergeLogoCacheWithLru(
  prev: Record<string, string>,
  additions: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = { ...prev, ...additions };
  const keys = Object.keys(merged);
  if (keys.length <= MAX_LOGO_CACHE) return merged;
  const protectedUrls = new Set<string>();
  for (const g of state.liveCardGames) {
    if (g.away?.logo) protectedUrls.add(g.away.logo);
    if (g.home?.logo) protectedUrls.add(g.home.logo);
  }
  let excess = keys.length - MAX_LOGO_CACHE;
  for (const key of keys) {
    if (excess <= 0) break;
    if (protectedUrls.has(key)) continue;
    delete merged[key];
    excess -= 1;
  }
  return merged;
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
  const extraGames = state.popoverOpen ? games : [];
  const limit = state.popoverOpen ? 36 : 16;
  const urls = collectPrioritizedLogoUrls(liveCardGames, extraGames, limit);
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
      setState({ logoCache: mergeLogoCacheWithLru(state.logoCache, additions) });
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
  results: readonly LeagueFetchOutcome[],
  nowMs: number,
): { failed: LeagueId[]; anyOk: boolean; anyChanged: boolean } {
  const stale = new Set<LeagueId>(state.staleLeagues);
  let anyOk = false;
  let anyChanged = false;
  for (const r of results) {
    if (!r.ok) {
      stale.add(r.league);
      leagueNextDueAt[r.league] = nowMs + FAILED_RETRY_MS;
      continue;
    }
    stale.delete(r.league);
    anyOk = true;
    const prevList = gamesByLeague[r.league] ?? [];
    if (r.unchanged) {
      const frozen = freezeLeagueClocks(prevList, nowMs);
      if (frozen.changed) {
        gamesByLeague = { ...gamesByLeague, [r.league]: frozen.games };
        anyChanged = true;
      }
    } else {
      const reconciled = reconcileLiveClocks(prevList, r.games, nowMs);
      gamesByLeague = { ...gamesByLeague, [r.league]: reconciled };
      if (r.rawBody !== null) rawBodyByLeague[r.league] = r.rawBody;
      anyChanged = true;
    }
    const nextDelay = computePollDelayMs(
      gamesByLeague[r.league] ?? [],
      state.popoverOpen,
      leagueHasLiveCard(r.league),
      nowMs,
    );
    leagueNextDueAt[r.league] = nowMs + nextDelay;
  }
  const failed = state.prefs.leagues.filter((id) => stale.has(id));
  return { failed, anyOk, anyChanged };
}

function applyUnchangedRefresh(
  failed: LeagueId[],
  anyOk: boolean,
  nowMs: number,
): void {
  const nextUpdated = anyOk ? `Updated ${formatClock(new Date(nowMs))}` : state.updatedAt;
  const nextError = formatErrorStatus(failed, anyOk);
  const errorChanged =
    nextError !== state.error || failed.length !== state.staleLeagues.length;
  state = {
    ...state,
    loading: false,
    staleLeagues: failed,
    error: nextError,
    updatedAt: nextUpdated,
  };
  if (errorChanged) emitSelective();
  else if (state.popoverOpen) notifyView("dock");
}

function finishRefreshCycle(): void {
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  syncFinalDismissTimer();
  syncWakeHeartbeat();
  if (refreshQueued) {
    const nextForce = queuedForceAll;
    refreshQueued = false;
    queuedForceAll = false;
    void refreshScores(nextForce);
  } else {
    scheduleNextPoll();
  }
}

function applyChangedRefresh(
  prevGames: readonly GameSummary[],
  failed: LeagueId[],
  anyOk: boolean,
  nowMs: number,
): void {
  const rawAll = collectEnabledGames(state.prefs.leagues);
  recordObservedPhases(rawAll, nowMs);
  const pruned = pruneExpiredPinsFromPrefs(state.prefs, rawAll, nowMs);
  const derived = deriveGameState(pruned.prefs, nowMs);
  setState({
    prefs: pruned.prefs,
    loading: false,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
    staleLeagues: failed,
    error: formatErrorStatus(failed, anyOk),
    updatedAt: anyOk ? `Updated ${formatClock(new Date(nowMs))}` : state.updatedAt,
    clockNowMs: nowMs,
  });
  if (pruned.changed) void persistPrefs(pruned.prefs);
  if (anyOk) {
    recordScoreFlashes(detectScoreIncreases(prevGames, derived.games));
    emitNotifications(prevGames, derived.games);
    void prefetchGameLogos(derived.liveCardGames, dockVisibleGames());
  }
}

export async function refreshScores(forceAll = false): Promise<void> {
  if (state.prefs.leagues.length === 0) return;
  if (fetchInFlight) {
    refreshQueued = true;
    if (forceAll) queuedForceAll = true;
    return;
  }
  const targetLeagues = selectDueLeagues(
    state.prefs.leagues,
    leagueNextDueAt,
    Date.now(),
    forceAll,
  );
  if (targetLeagues.length === 0) {
    scheduleNextPoll();
    return;
  }

  fetchInFlight = true;
  const gen = prefsGeneration;
  if (state.popoverOpen) {
    state = { ...state, loading: true };
    notifyView("dock");
  }

  try {
    const prevGames = state.games;
    const results = await Promise.all(
      targetLeagues.map((league) =>
        fetchLeagueGames(league, "today", rawBodyByLeague[league]),
      ),
    );
    if (gen !== prefsGeneration) return;

    const nowMs = Date.now();
    const { failed, anyOk, anyChanged } = mergeLeagueResults(results, nowMs);
    if (!anyChanged && failed.length === 0) {
      applyUnchangedRefresh(failed, anyOk, nowMs);
      void pruneExpiredFinalCards(nowMs);
      return;
    }
    applyChangedRefresh(prevGames, failed, anyOk, nowMs);
  } finally {
    fetchInFlight = false;
    if (state.loading) {
      state = { ...state, loading: false };
      if (state.popoverOpen) notifyView("dock");
    }
    await reconcileDynamicChrome();
    finishRefreshCycle();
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
  syncWakeHeartbeat();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  if (!needsSetup) {
    void refreshScores(true);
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
  syncWakeHeartbeat();
  if (nextOpen) {
    void prefetchGameLogos(state.liveCardGames, dockVisibleGames());
    void refreshScores(true);
  } else {
    scheduleNextPoll();
  }
}

export function closeOverlays(): void {
  if (!state.popoverOpen && !state.onboardingOpen) return;
  setState({ popoverOpen: false, onboardingOpen: false });
  void reconcileDynamicChrome();
  syncRealtimeClockTimer();
  syncWakeHeartbeat();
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
  const prunedBodies: Partial<Record<LeagueId, string>> = {};
  const prunedDue: Partial<Record<LeagueId, number>> = {};
  for (const league of merged.leagues) {
    if (gamesByLeague[league]) prunedCache[league] = gamesByLeague[league];
    if (rawBodyByLeague[league]) prunedBodies[league] = rawBodyByLeague[league];
    if (leagueNextDueAt[league] !== undefined) prunedDue[league] = leagueNextDueAt[league];
  }
  gamesByLeague = prunedCache;
  rawBodyByLeague = prunedBodies;
  leagueNextDueAt = prunedDue;
  const validFilter: LeagueFilter =
    state.selectedLeague === "all" ||
    (state.selectedLeague === "starred" && merged.favoriteTeams.length > 0) ||
    (state.selectedLeague !== "starred" && enabledSet.has(state.selectedLeague))
      ? state.selectedLeague
      : "all";
  const nowMs = Date.now();
  const pruned = pruneExpiredPinsFromPrefs(merged, collectEnabledGames(merged.leagues), nowMs);
  const derived = deriveGameState(pruned.prefs, nowMs);

  setState({
    prefs: pruned.prefs,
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
  await persistPrefs(pruned.prefs);
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  syncFinalDismissTimer();
  syncWakeHeartbeat();
  void refreshScores(true);
}

export async function togglePinGame(gameId: string): Promise<void> {
  if (state.prefs.placement === "icon-only") return;
  const existing = state.prefs.pinnedGameIds;
  const isManual = existing.includes(gameId);
  const isShownOnCard = state.liveCardGames.some((g) => g.id === gameId);
  const nowMs = Date.now();

  let pinnedGameIds = existing;
  if (isManual) {
    pinnedGameIds = existing.filter((id) => id !== gameId);
    dismissedAutoPins.add(gameId);
  } else if (isShownOnCard) {
    dismissedAutoPins.add(gameId);
  } else {
    dismissedAutoPins.delete(gameId);
    pinnedGameIds = [...existing, gameId].slice(-24);
    if (state.games.some((g) => g.id === gameId && g.phase === "post")) {
      finalSeenAt.set(gameId, nowMs);
    }
  }
  if (dismissedAutoPins.size > 64) dismissedAutoPins.clear();

  const nextPrefs: SportsPrefs = { ...state.prefs, pinnedGameIds };
  const derived = deriveGameState(nextPrefs, nowMs);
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
  syncFinalDismissTimer();
  syncWakeHeartbeat();
  scheduleNextPoll();
  void prefetchGameLogos(derived.liveCardGames, []);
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
  syncWakeHeartbeat();
  scheduleNextPoll();
  void prefetchGameLogos(derived.liveCardGames, []);
}

export function selectLeagueFilter(league: LeagueFilter): void {
  setState({ selectedLeague: league });
  syncRealtimeClockTimer();
  if (state.popoverOpen) {
    void prefetchGameLogos(state.liveCardGames, dockVisibleGames());
  }
}

export async function selectDateSlate(slate: DateSlate): Promise<void> {
  if (slate === "today") {
    slateGeneration += 1;
    setState({ selectedSlate: "today", slateGames: [], slateLoading: false });
    syncRealtimeClockTimer();
    void refreshScores(true);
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
  syncWakeHeartbeat();
  scheduleNextPoll();
  void prefetchGameLogos(derived.liveCardGames, []);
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

export async function cycleAutoDismissFinalMins(): Promise<void> {
  const idx = AUTO_DISMISS_FINAL_OPTIONS.findIndex(
    (opt) => opt.mins === state.prefs.autoDismissFinalMins,
  );
  const nextOpt =
    AUTO_DISMISS_FINAL_OPTIONS[(idx + 1) % AUTO_DISMISS_FINAL_OPTIONS.length];
  const nowMs = Date.now();
  const basePrefs: SportsPrefs = {
    ...state.prefs,
    autoDismissFinalMins: nextOpt.mins,
  };
  const pruned = pruneExpiredPinsFromPrefs(basePrefs, state.games, nowMs);
  const derived = deriveGameState(pruned.prefs, nowMs);
  setState({
    prefs: pruned.prefs,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
  });
  await persistPrefs(pruned.prefs);
  await reconcileDynamicChrome();
  syncAutoCycleTimer();
  syncRealtimeClockTimer();
  syncFinalDismissTimer();
  syncWakeHeartbeat();
  void notify(
    "Live Sports",
    nextOpt.mins === 0
      ? "Auto-dismiss finished cards: Off"
      : `Auto-dismiss finished cards: After ${nextOpt.mins} min`,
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
