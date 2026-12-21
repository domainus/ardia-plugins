import { LEAGUE_BY_ID, teamKey } from "./leagues";
import type {
  GamePhase,
  GameSummary,
  LeagueId,
  SportsPrefs,
  TeamOption,
  TeamSide,
} from "./leagues";

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";

export const POLL_LIVE_MS = 25_000;
export const POLL_OPEN_IDLE_MS = 60_000;
export const POLL_PRE_BG_MS = 300_000;
export const POLL_IDLE_BG_MS = 900_000;

interface RawEspnLink {
  href?: string;
}

interface RawEspnCompetitor {
  homeAway?: string;
  score?: string;
  winner?: boolean;
  team?: { abbreviation?: string; shortDisplayName?: string; displayName?: string };
  athlete?: { shortName?: string; displayName?: string };
  records?: Array<{ summary?: string }>;
}

interface RawEspnCompetition {
  status?: {
    type?: {
      state?: string;
      shortDetail?: string;
      description?: string;
    };
  };
  competitors?: RawEspnCompetitor[];
  broadcasts?: Array<{ names?: string[] }>;
}

interface RawEspnEvent {
  id?: string;
  date?: string;
  name?: string;
  shortName?: string;
  links?: RawEspnLink[];
  competitions?: RawEspnCompetition[];
}

export function scoreboardUrl(league: LeagueId): string {
  return `${ESPN_BASE}/${LEAGUE_BY_ID[league].espnPath}/scoreboard`;
}

export function teamsUrl(league: LeagueId): string {
  return `${ESPN_BASE}/${LEAGUE_BY_ID[league].espnPath}/teams?limit=500`;
}

export function mapEspnPhase(state: string | undefined): GamePhase {
  if (state === "in") return "live";
  if (state === "post") return "post";
  return "pre";
}

function readString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function parseTeamSide(comp: RawEspnCompetitor | undefined): TeamSide | null {
  if (!comp) return null;
  const team = comp.team ?? {};
  const abbr = readString(team.abbreviation).toUpperCase();
  const rawName = readString(team.shortDisplayName) || readString(team.displayName);
  const name = rawName || abbr;
  if (!abbr && !name) return null;
  const firstRecord = comp.records?.[0];
  return {
    abbr: abbr || name.slice(0, 4).toUpperCase(),
    name,
    score: readString(comp.score) || "0",
    record: readString(firstRecord?.summary),
    winner: Boolean(comp.winner),
  };
}

function extractEventLines(comp: RawEspnCompetition): string[] {
  const competitors = comp.competitors ?? [];
  const names = competitors
    .slice(0, 4)
    .map((c) => c.athlete?.shortName ?? c.athlete?.displayName ?? c.team?.shortDisplayName ?? "")
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) return [];
  if (names.length === 2) return [`${names[0]} vs ${names[1]}`];
  return names.slice(0, 3).map((name, idx) => `${idx + 1}. ${name}`);
}

function extractBroadcast(comp: RawEspnCompetition): string | null {
  const first = comp.broadcasts?.[0]?.names?.[0]?.trim();
  return first ? first : null;
}

function findHomeAway(competitors: readonly RawEspnCompetitor[]): {
  homeRaw: RawEspnCompetitor | undefined;
  awayRaw: RawEspnCompetitor | undefined;
} {
  const homeRaw = competitors.find((c) => c.homeAway === "home") ?? competitors[0];
  const awayRaw = competitors.find((c) => c.homeAway === "away") ?? competitors[1];
  return { homeRaw, awayRaw };
}

function parseStatusInfo(comp: RawEspnCompetition): { phase: GamePhase; text: string } {
  const st = comp.status?.type;
  const text = readString(st?.shortDetail) || readString(st?.description) || "Scheduled";
  return { phase: mapEspnPhase(st?.state), text };
}

function parseStartTime(dateText: string | undefined): number {
  const parsed = dateText ? Date.parse(dateText) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseSingleEvent(league: LeagueId, raw: RawEspnEvent): GameSummary | null {
  const comp = raw.competitions?.[0];
  if (!raw.id || !comp) return null;

  const cfg = LEAGUE_BY_ID[league];
  const { homeRaw, awayRaw } = findHomeAway(comp.competitors ?? []);
  const status = parseStatusInfo(comp);
  const firstLink = raw.links?.[0];

  return {
    id: `${league}:${raw.id}`,
    league,
    leagueLabel: cfg.label,
    kind: cfg.kind,
    phase: status.phase,
    statusText: status.text,
    shortName: readString(raw.shortName) || readString(raw.name),
    away: cfg.kind === "team" ? parseTeamSide(awayRaw) : null,
    home: cfg.kind === "team" ? parseTeamSide(homeRaw) : null,
    eventLines: cfg.kind === "event" ? extractEventLines(comp) : [],
    broadcast: extractBroadcast(comp),
    url: firstLink?.href ?? null,
    startTimeMs: parseStartTime(raw.date),
  };
}

export function parseEspnScoreboard(league: LeagueId, jsonText: string): GameSummary[] {
  let parsed: { events?: RawEspnEvent[] };
  try {
    parsed = JSON.parse(jsonText) as { events?: RawEspnEvent[] };
  } catch {
    return [];
  }
  const events = Array.isArray(parsed.events) ? parsed.events : [];
  const out: GameSummary[] = [];
  for (const event of events) {
    const summary = parseSingleEvent(league, event);
    if (summary) out.push(summary);
  }
  return out;
}

const ABBR_ALIASES: Record<string, string> = {
  WAS: "WSH",
  JAC: "JAX",
  LA: "LAR",
  SFO: "SF",
  TBB: "TB",
  GBP: "GB",
  NEP: "NE",
  NOS: "NO",
  KCC: "KC",
  LVR: "LV",
};

function canonicalAbbr(abbr: string): string {
  const upper = abbr.trim().toUpperCase();
  return ABBR_ALIASES[upper] ?? upper;
}

function buildFavoriteLookup(favorites: ReadonlySet<string>): Set<string> {
  const expanded = new Set<string>();
  for (const key of favorites) {
    expanded.add(key);
    const sep = key.indexOf(":");
    if (sep > 0) {
      const league = key.slice(0, sep);
      const abbr = key.slice(sep + 1);
      expanded.add(`${league}:${canonicalAbbr(abbr)}`);
    }
  }
  return expanded;
}

export function isFavoriteGame(game: GameSummary, favorites: ReadonlySet<string>): boolean {
  if (favorites.size === 0 || game.kind !== "team") return false;
  const lookup = buildFavoriteLookup(favorites);
  const awayMatch =
    game.away !== null &&
    (lookup.has(teamKey(game.league, game.away.abbr)) ||
      lookup.has(teamKey(game.league, canonicalAbbr(game.away.abbr))));
  const homeMatch =
    game.home !== null &&
    (lookup.has(teamKey(game.league, game.home.abbr)) ||
      lookup.has(teamKey(game.league, canonicalAbbr(game.home.abbr))));
  return awayMatch || homeMatch;
}

function phaseRank(phase: GamePhase): number {
  if (phase === "live") return 0;
  if (phase === "pre") return 1;
  return 2;
}

export function sortGames(
  games: readonly GameSummary[],
  favoriteTeams: readonly string[],
  pinnedIds: readonly string[],
): GameSummary[] {
  const favSet = new Set(favoriteTeams);
  const pinSet = new Set(pinnedIds);

  return [...games].sort((a, b) => {
    const phaseDiff = phaseRank(a.phase) - phaseRank(b.phase);
    if (phaseDiff !== 0) return phaseDiff;

    const pinDiff = Number(pinSet.has(b.id)) - Number(pinSet.has(a.id));
    if (pinDiff !== 0) return pinDiff;

    const favDiff =
      Number(isFavoriteGame(b, favSet)) - Number(isFavoriteGame(a, favSet));
    if (favDiff !== 0) return favDiff;

    return a.startTimeMs - b.startTimeMs;
  });
}

export function selectActiveLiveCardGames(
  games: readonly GameSummary[],
  prefs: SportsPrefs,
  dismissedIds: ReadonlySet<string> = new Set(),
): GameSummary[] {
  const pinSet = new Set(prefs.pinnedGameIds);
  const favSet = new Set(prefs.favoriteTeams);
  const selected: GameSummary[] = [];
  const seen = new Set<string>();

  for (const game of games) {
    const manuallyPinned = pinSet.has(game.id);
    const autoPinnedFav =
      prefs.autoPinFavorites &&
      game.phase === "live" &&
      !dismissedIds.has(game.id) &&
      isFavoriteGame(game, favSet);
    if ((manuallyPinned || autoPinnedFav) && !seen.has(game.id)) {
      seen.add(game.id);
      selected.push(game);
    }
  }
  return selected.slice(0, 6);
}

export function computePollDelayMs(
  games: readonly GameSummary[],
  uiVisible: boolean,
  hasLiveCardGame: boolean,
): number {
  const anyLive = games.some((g) => g.phase === "live");
  if (anyLive && (uiVisible || hasLiveCardGame)) return POLL_LIVE_MS;
  if (uiVisible) return POLL_OPEN_IDLE_MS;
  const anyUpcoming = games.some((g) => g.phase === "pre");
  if (anyLive || anyUpcoming) return POLL_PRE_BG_MS;
  return POLL_IDLE_BG_MS;
}

export interface ScoreAlert {
  title: string;
  body: string;
}

function formatGameHeadline(game: GameSummary): string {
  if (game.away && game.home) {
    return `${game.away.abbr} ${game.away.score} - ${game.home.score} ${game.home.abbr}`;
  }
  return game.shortName;
}

export function detectScoreNotifications(
  prevGames: readonly GameSummary[],
  nextGames: readonly GameSummary[],
  favoriteTeams: readonly string[],
): ScoreAlert[] {
  if (prevGames.length === 0 || favoriteTeams.length === 0) return [];
  const favSet = new Set(favoriteTeams);
  const prevById = new Map(prevGames.map((g) => [g.id, g]));
  const alerts: ScoreAlert[] = [];

  for (const next of nextGames) {
    if (!isFavoriteGame(next, favSet)) continue;
    const prev = prevById.get(next.id);
    if (!prev || prev.phase === next.phase) continue;
    if (prev.phase === "pre" && next.phase === "live") {
      alerts.push({
        title: `${next.leagueLabel} Live Now`,
        body: `${formatGameHeadline(next)} · ${next.statusText}`,
      });
    } else if (prev.phase === "live" && next.phase === "post") {
      alerts.push({
        title: `${next.leagueLabel} Final`,
        body: formatGameHeadline(next),
      });
    }
  }
  return alerts;
}

export function collectLiveTeams(games: readonly GameSummary[]): TeamOption[] {
  const seen = new Set<string>();
  const out: TeamOption[] = [];
  for (const game of games) {
    if (game.kind !== "team") continue;
    for (const side of [game.away, game.home]) {
      if (!side) continue;
      const key = teamKey(game.league, side.abbr);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ league: game.league, abbr: side.abbr, name: side.name });
    }
  }
  return out;
}

interface RawEspnTeamItem {
  team?: {
    abbreviation?: string;
    shortDisplayName?: string;
    displayName?: string;
  };
}

interface RawEspnTeamsPayload {
  sports?: Array<{
    leagues?: Array<{
      teams?: RawEspnTeamItem[];
    }>;
  }>;
}

function toTeamOption(league: LeagueId, item: RawEspnTeamItem): TeamOption | null {
  const team = item.team;
  if (!team) return null;
  const abbr = readString(team.abbreviation).toUpperCase();
  const fullName = readString(team.displayName);
  const name = readString(team.shortDisplayName) || fullName || abbr;
  if (!abbr || !name) return null;
  return { league, abbr, name, fullName: fullName || name };
}

export function parseEspnTeams(league: LeagueId, jsonText: string): TeamOption[] {
  let parsed: RawEspnTeamsPayload;
  try {
    parsed = JSON.parse(jsonText) as RawEspnTeamsPayload;
  } catch {
    return [];
  }
  const rawList = parsed.sports?.[0]?.leagues?.[0]?.teams ?? [];
  const seen = new Set<string>();
  const out: TeamOption[] = [];
  for (const item of rawList) {
    const opt = toTeamOption(league, item);
    if (!opt || seen.has(opt.abbr)) continue;
    seen.add(opt.abbr);
    out.push(opt);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function teamMatchesQuery(team: TeamOption, needle: string): boolean {
  const hay = `${team.abbr} ${team.name} ${team.fullName ?? ""}`.toLowerCase();
  return hay.includes(needle);
}

export function filterTeams(
  teams: readonly TeamOption[],
  query: string,
  starredKeys: ReadonlySet<string>,
): TeamOption[] {
  const needle = query.trim().toLowerCase();
  const matched = needle ? teams.filter((t) => teamMatchesQuery(t, needle)) : [...teams];
  return matched.sort((a, b) => {
    const aStar = starredKeys.has(teamKey(a.league, a.abbr));
    const bStar = starredKeys.has(teamKey(b.league, b.abbr));
    if (aStar !== bStar) return aStar ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}
