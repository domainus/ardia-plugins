import { call } from "ardia/browser";
import { notify, registerDock, registerSlot, unregister } from "ardia/chrome";
import { fetch } from "ardia/net";
import { get, set } from "ardia/storage";
import {
  computePollDelayMs,
  detectScoreNotifications,
  parseEspnScoreboard,
  parseEspnTeams,
  scoreboardUrl,
  selectActiveLiveCardGames,
  sortGames,
  teamsUrl,
} from "./espn";
import { DEFAULT_PREFS, LEAGUE_BY_ID, sanitizePrefs } from "./leagues";
import type { GameSummary, LeagueId, SportsPrefs, TeamOption } from "./leagues";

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
  updatedAt: string;
  popoverOpen: boolean;
  onboardingOpen: boolean;
  selectedLeague: LeagueId | "all";
  cardIndex: number;
  teamsByLeague: Partial<Record<LeagueId, TeamOption[]>>;
  loadingTeamsFor: LeagueId | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let state: StoreSnapshot = {
  ready: false,
  prefs: { ...DEFAULT_PREFS },
  games: [],
  liveCardGames: [],
  loading: false,
  error: null,
  updatedAt: "Not checked yet",
  popoverOpen: false,
  onboardingOpen: false,
  selectedLeague: "all",
  cardIndex: 0,
  teamsByLeague: {},
  loadingTeamsFor: null,
};

const teamFetchInFlight = new Set<LeagueId>();
const dismissedAutoPins = new Set<string>();

let booted = false;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let fetchInFlight = false;
let liveCardHandle: unknown = null;
let dockHandle: unknown = null;

function emit(): void {
  for (const listener of listeners) {
    listener();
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

async function syncDynamicRegistration(
  want: boolean,
  current: unknown,
  registerFn: () => Promise<unknown>,
): Promise<unknown> {
  if (want && current === null) {
    try {
      return extractHandle(await registerFn());
    } catch {
      return null;
    }
  }
  if (!want && current !== null) {
    await safeUnregister(current);
    return null;
  }
  return current;
}

async function reconcileDynamicChrome(forceRemountDock = false): Promise<void> {
  const allowCard = state.prefs.placement !== "icon-only";
  const wantCard =
    state.prefs.onboarded && allowCard && state.liveCardGames.length > 0;
  const wantDock = state.onboardingOpen || state.popoverOpen;

  liveCardHandle = await syncDynamicRegistration(wantCard, liveCardHandle, () =>
    registerSlot({
      slot: "sidebar.pinned",
      mode: "append",
      view: "src/live-card.tsx",
    }),
  );

  if (forceRemountDock && dockHandle !== null) {
    await safeUnregister(dockHandle);
    dockHandle = null;
  }

  dockHandle = await syncDynamicRegistration(wantDock, dockHandle, () =>
    registerDock({
      id: "live-sports-scores",
      title: "Live Sports",
      edge: "right",
      view: "src/dock.tsx",
    }),
  );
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
    state.liveCardGames.length > 0,
  );
  pollTimer = setTimeout(() => {
    void refreshScores();
  }, delay);
}

async function persistPrefs(next: SportsPrefs): Promise<void> {
  try {
    await set(STORAGE_KEY, next);
  } catch {}
}

function recomputeDerivedGames(games: GameSummary[], prefs: SportsPrefs): {
  sorted: GameSummary[];
  liveCardGames: GameSummary[];
  cardIndex: number;
} {
  const sorted = sortGames(games, prefs.favoriteTeams, prefs.pinnedGameIds);
  const liveCardGames = selectActiveLiveCardGames(sorted, prefs, dismissedAutoPins);
  const maxIdx = Math.max(0, liveCardGames.length - 1);
  return {
    sorted,
    liveCardGames,
    cardIndex: Math.min(state.cardIndex, maxIdx),
  };
}

async function fetchLeagueGames(league: LeagueId): Promise<{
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
      return { games: [], ok: false };
    }
    return { games: parseEspnScoreboard(league, res.body), ok: true };
  } catch {
    return { games: [], ok: false };
  }
}

export async function refreshScores(): Promise<void> {
  if (fetchInFlight || state.prefs.leagues.length === 0) return;
  fetchInFlight = true;
  setState({ loading: true });

  const prevGames = state.games;
  const results = await Promise.all(state.prefs.leagues.map(fetchLeagueGames));
  const combined = results.flatMap((r) => r.games);
  const anyOk = results.some((r) => r.ok);

  const derived = recomputeDerivedGames(combined, state.prefs);
  setState({
    loading: false,
    games: anyOk ? derived.sorted : state.games,
    liveCardGames: anyOk ? derived.liveCardGames : state.liveCardGames,
    cardIndex: derived.cardIndex,
    error: anyOk ? null : "Could not reach ESPN scoreboard API",
    updatedAt: anyOk ? `Updated ${formatClock(new Date())}` : state.updatedAt,
  });

  if (anyOk && state.prefs.notifyFavorites) {
    const alerts = detectScoreNotifications(
      prevGames,
      derived.sorted,
      state.prefs.favoriteTeams,
    );
    for (const alert of alerts.slice(0, 2)) {
      void notify(alert.title, alert.body);
    }
  }

  fetchInFlight = false;
  await reconcileDynamicChrome();
  scheduleNextPoll();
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
    onboardingOpen: needsSetup,
    popoverOpen: autoOpenDock,
  });

  await reconcileDynamicChrome();
  if (!needsSetup) {
    void refreshScores();
  }
}

export function getSnapshot(): StoreSnapshot {
  return state;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function togglePopover(): void {
  if (!state.prefs.onboarded) {
    const nextOnboarding = !state.onboardingOpen;
    setState({ onboardingOpen: nextOnboarding, popoverOpen: false });
    void reconcileDynamicChrome(nextOnboarding);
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

export async function completeOnboarding(nextPrefs: SportsPrefs): Promise<void> {
  const finalized: SportsPrefs = { ...sanitizePrefs(nextPrefs), onboarded: true };
  const validFilter =
    state.selectedLeague === "all" || finalized.leagues.includes(state.selectedLeague)
      ? state.selectedLeague
      : "all";
  const derived = recomputeDerivedGames(state.games, finalized);

  setState({
    prefs: finalized,
    onboardingOpen: false,
    popoverOpen: true,
    selectedLeague: validFilter,
    games: derived.sorted,
    liveCardGames: derived.liveCardGames,
    cardIndex: derived.cardIndex,
  });
  await persistPrefs(finalized);
  await reconcileDynamicChrome();
  void refreshScores();
}

export async function togglePinGame(gameId: string): Promise<void> {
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
    pinnedGameIds = [...existing, gameId];
  }

  const nextPrefs: SportsPrefs = { ...state.prefs, pinnedGameIds };
  const derived = recomputeDerivedGames(state.games, nextPrefs);
  setState({
    prefs: nextPrefs,
    games: derived.sorted,
    liveCardGames: derived.liveCardGames,
    cardIndex: derived.cardIndex,
  });
  await persistPrefs(nextPrefs);
  await reconcileDynamicChrome();
  scheduleNextPoll();
}

export function selectLeagueFilter(league: LeagueId | "all"): void {
  setState({ selectedLeague: league });
}

export function stepCardIndex(delta: number): void {
  const count = state.liveCardGames.length;
  if (count <= 1) return;
  const next = (state.cardIndex + delta + count) % count;
  setState({ cardIndex: next });
}

export async function ensureLeagueTeams(league: LeagueId): Promise<void> {
  if (LEAGUE_BY_ID[league].kind !== "team") return;
  if (state.teamsByLeague[league] || teamFetchInFlight.has(league)) return;
  teamFetchInFlight.add(league);
  setState({ loadingTeamsFor: league });
  try {
    const res = await fetch(teamsUrl(league), {
      method: "GET",
      headers: ESPN_HEADERS,
      timeoutMs: 8000,
    });
    if (res.status >= 200 && res.status < 300 && res.body) {
      const parsed = parseEspnTeams(league, res.body);
      if (parsed.length > 0) {
        setState({
          teamsByLeague: { ...state.teamsByLeague, [league]: parsed },
        });
      }
    }
  } catch {
  } finally {
    teamFetchInFlight.delete(league);
    if (state.loadingTeamsFor === league) {
      setState({ loadingTeamsFor: null });
    }
  }
}

export async function openGameInTab(url: string | null): Promise<void> {
  if (!url) return;
  try {
    await call("apply", { ops: [{ op: "open", url }] });
  } catch {
    void notify("Live Sports", `Gamecast: ${url}`);
  }
}
