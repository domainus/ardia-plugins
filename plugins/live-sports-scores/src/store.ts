import { call } from "ardia/browser";
import { notify, registerDock, registerSlot, unregister } from "ardia/chrome";
import { fetch } from "ardia/net";
import { get, set } from "ardia/storage";
import {
  computePollDelayMs,
  detectScoreNotifications,
  parseEspnScoreboardStrict,
  parseEspnTeams,
  scoreboardUrl,
  selectActiveLiveCardGames,
  sortGames,
  teamsUrl,
} from "./espn";
import { DEFAULT_PREFS, LEAGUE_BY_ID, sanitizePrefs } from "./leagues";
import type { GameSummary, LeagueId, SportsPrefs, TeamOption } from "./leagues";
import { stepClampedIndex } from "./gesture";

const STORAGE_KEY = "prefs.v1";

const ESPN_HEADERS = {
  Accept: "application/json",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

export interface StoreSnapshot {
  ready: boolean;
  prefs: SportsPrefs;
  games: GameSummary[];
  liveCardGames: GameSummary[];
  loading: boolean;
  error: string | null;
  staleLeagues: LeagueId[];
  updatedAt: string;
  popoverOpen: boolean;
  onboardingOpen: boolean;
  selectedLeague: LeagueId | "all";
  activeCardGameId: string | null;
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
>;

type Listener = () => void;

const viewListeners = new Map<string, Listener>();
let state: StoreSnapshot = {
  ready: false,
  prefs: { ...DEFAULT_PREFS },
  games: [],
  liveCardGames: [],
  loading: false,
  error: null,
  staleLeagues: [],
  updatedAt: "Not checked yet",
  popoverOpen: false,
  onboardingOpen: false,
  selectedLeague: "all",
  activeCardGameId: null,
  teamsByLeague: {},
  loadingTeams: [],
  teamErrors: [],
  logoCache: {},
};

let booted = false;
let prefsGeneration = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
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

function scheduleNextPoll(): void {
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
  pollTimer = setTimeout(() => {
    void refreshScores();
  }, delay);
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

async function fetchLeagueGames(league: LeagueId): Promise<{
  league: LeagueId;
  games: GameSummary[];
  ok: boolean;
}> {
  try {
    const res = await fetch(scoreboardUrl(league), {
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
    const results = await Promise.all(targetLeagues.map(fetchLeagueGames));
    if (gen !== prefsGeneration) return;

    const failed: LeagueId[] = [];
    let anyOk = false;
    for (const r of results) {
      if (r.ok) {
        anyOk = true;
        gamesByLeague = { ...gamesByLeague, [r.league]: r.games };
      } else {
        failed.push(r.league);
      }
    }

    const derived = deriveGameState(state.prefs);
    setState({
      loading: false,
      games: derived.games,
      liveCardGames: derived.liveCardGames,
      activeCardGameId: derived.activeCardGameId,
      staleLeagues: failed,
      error: formatErrorStatus(failed, anyOk),
      updatedAt: anyOk ? `Updated ${formatClock(new Date())}` : state.updatedAt,
    });
    if (anyOk) {
      emitNotifications(prevGames, derived.games);
      void prefetchGameLogos(derived.liveCardGames, derived.games);
    }
  } finally {
    fetchInFlight = false;
    if (state.loading) setState({ loading: false });
    await reconcileDynamicChrome();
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
  if (nextOpen) void refreshScores();
  else scheduleNextPoll();
}

export function closeOverlays(): void {
  if (!state.popoverOpen && !state.onboardingOpen) return;
  setState({ popoverOpen: false, onboardingOpen: false });
  void reconcileDynamicChrome();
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
  const validFilter =
    state.selectedLeague === "all" || enabledSet.has(state.selectedLeague)
      ? state.selectedLeague
      : "all";
  const derived = deriveGameState(merged);

  setState({
    prefs: merged,
    onboardingOpen: false,
    popoverOpen: true,
    selectedLeague: validFilter,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
    staleLeagues: state.staleLeagues.filter((id) => enabledSet.has(id)),
  });
  await persistPrefs(merged);
  await reconcileDynamicChrome();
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
  setState({
    prefs: nextPrefs,
    games: derived.games,
    liveCardGames: derived.liveCardGames,
    activeCardGameId: derived.activeCardGameId,
  });
  await persistPrefs(nextPrefs);
  await reconcileDynamicChrome();
  scheduleNextPoll();
}

export function selectLeagueFilter(league: LeagueId | "all"): void {
  setState({ selectedLeague: league });
}

export function stepCardIndex(delta: number): void {
  const list = state.liveCardGames;
  if (list.length <= 1 || delta === 0) return;
  const idx = list.findIndex((g) => g.id === state.activeCardGameId);
  const base = idx === -1 ? 0 : idx;
  const nextIdx = stepClampedIndex(base, list.length, delta);
  if (nextIdx === base) return;
  setState({ activeCardGameId: list[nextIdx].id });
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
  try {
    await call("apply", { ops: [{ op: "open", url }] });
  } catch {
    void notify("Live Sports", `Could not open Gamecast tab: ${url}`);
  }
}
