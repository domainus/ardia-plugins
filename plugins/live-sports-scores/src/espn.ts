import { LEAGUE_BY_ID, normalizeTeamKey, teamKey } from "./leagues";
import type {
  DateSlate,
  GameClockInfo,
  GamePhase,
  GameSituation,
  GameSummary,
  GameVenue,
  LeagueId,
  SportsPrefs,
  TeamOption,
  TeamSide,
} from "./leagues";

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";

export const POLL_LIVE_MS = 10_000;
export const POLL_LIVE_BG_MS = 30_000;
export const POLL_IMMINENT_MS = 30_000;
export const POLL_OPEN_IDLE_MS = 60_000;
export const POLL_PRE_BG_MS = 300_000;
export const POLL_IDLE_BG_MS = 900_000;

const IMMINENT_WINDOW_MS = 15 * 60_000;
const MAX_CLOCK_INTERP_SEC = 12;
const SOCCER_LEAGUES = new Set<LeagueId>(["epl", "ucl", "mls"]);
const COUNTDOWN_LEAGUES = new Set<LeagueId>(["nfl", "cfb", "nba", "cbb", "nhl"]);
const STOPPED_STATUS_RE = /\b(halftime|half|end of|final|delayed|postponed|suspended|intermission|overtime break)\b/i;

const SPECIAL_PREGAME_RE = /\b(tbd|postponed|ppd|canceled|cancelled|suspended|delayed|rain)\b/i;

interface RawEspnLink {
  href?: string;
  rel?: string[];
}

interface RawEspnScoreObj {
  displayValue?: string;
  value?: number;
}

interface RawEspnCompetitor {
  id?: string;
  homeAway?: string;
  score?: string | number | RawEspnScoreObj;
  winner?: boolean;
  order?: number;
  team?: {
    id?: string;
    abbreviation?: string;
    shortDisplayName?: string;
    displayName?: string;
    color?: string;
    logo?: string;
    logos?: Array<{ href?: string }>;
  };
  athlete?: { shortName?: string; displayName?: string };
  records?: Array<{ summary?: string }>;
}

interface RawEspnSituation {
  possession?: string;
  isRedZone?: boolean;
  shortDownDistanceText?: string;
  downDistanceText?: string;
  possessionText?: string;
  balls?: number;
  strikes?: number;
  outs?: number;
  lastPlay?: { text?: string };
}

interface RawEspnVenue {
  fullName?: string;
  address?: {
    city?: string;
    state?: string;
    country?: string;
  };
}

interface RawEspnCompetition {
  status?: {
    clock?: number;
    displayClock?: string;
    period?: number;
    type?: {
      name?: string;
      state?: string;
      shortDetail?: string;
      detail?: string;
      description?: string;
    };
  };
  competitors?: RawEspnCompetitor[];
  broadcasts?: Array<{ names?: string[] }>;
  situation?: RawEspnSituation;
  neutralSite?: boolean;
  venue?: RawEspnVenue;
}

interface RawEspnEvent {
  id?: string;
  date?: string;
  name?: string;
  shortName?: string;
  links?: RawEspnLink[];
  competitions?: RawEspnCompetition[];
}

export interface ScoreboardParseResult {
  ok: boolean;
  games: GameSummary[];
}

export function formatEspnDateParam(
  slate: DateSlate,
  nowMs = Date.now(),
): string | null {
  if (slate === "today") return null;
  const d = new Date(nowMs);
  d.setDate(d.getDate() + (slate === "yesterday" ? -1 : 1));
  const y = String(d.getFullYear());
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function scoreboardUrl(
  league: LeagueId,
  slate: DateSlate = "today",
  nowMs = Date.now(),
): string {
  const base = `${ESPN_BASE}/${LEAGUE_BY_ID[league].espnPath}/scoreboard`;
  const dateParam = formatEspnDateParam(slate, nowMs);
  return dateParam ? `${base}?dates=${dateParam}` : base;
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

function readScore(val: RawEspnCompetitor["score"]): string {
  if (typeof val === "string") return val.trim() || "0";
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  if (val && typeof val === "object") {
    const dv = readString(val.displayValue);
    if (dv) return dv;
    if (typeof val.value === "number" && Number.isFinite(val.value)) return String(val.value);
  }
  return "0";
}

export function toCompactLogoUrl(rawUrl: unknown): string | null {
  const url = readString(rawUrl);
  if (!url.startsWith("https://")) return null;
  const espnPrefix = "https://a.espncdn.com/i/";
  if (url.startsWith(espnPrefix)) {
    const relPath = url.slice("https://a.espncdn.com".length);
    return `https://a.espncdn.com/combiner/i?img=${relPath}&w=48&h=48`;
  }
  return url;
}

function extractTeamLogo(team: NonNullable<RawEspnCompetitor["team"]>): string | null {
  const direct = toCompactLogoUrl(team.logo);
  if (direct) return direct;
  const firstHref = Array.isArray(team.logos) ? team.logos[0]?.href : undefined;
  return toCompactLogoUrl(firstHref);
}

const HEX_COLOR_RE = /^#?[0-9a-fA-F]{6}$/;

export function normalizeHexColor(raw: unknown): string | null {
  const s = readString(raw);
  if (!HEX_COLOR_RE.test(s)) return null;
  const hex = s.startsWith("#") ? s.slice(1) : s;
  return `#${hex.toLowerCase()}`;
}

function applyTeamExtras(
  side: TeamSide,
  comp: RawEspnCompetitor,
  team: NonNullable<RawEspnCompetitor["team"]>,
  possessionId: string,
): TeamSide {
  const teamId = readString(team.id) || readString(comp.id);
  const color = normalizeHexColor(team.color);
  if (teamId) side.id = teamId;
  if (color) side.color = color;
  if (possessionId && teamId && possessionId === teamId) side.hasPossession = true;
  return side;
}

function parseTeamSide(
  comp: RawEspnCompetitor | undefined,
  possessionId: string,
): TeamSide | null {
  if (!comp || typeof comp !== "object") return null;
  const team = comp.team && typeof comp.team === "object" ? comp.team : {};
  const abbr = readString(team.abbreviation).toUpperCase();
  const name = readString(team.shortDisplayName) || readString(team.displayName) || abbr;
  if (!abbr && !name) return null;
  const firstRecord = Array.isArray(comp.records) ? comp.records[0] : undefined;
  const side: TeamSide = {
    abbr: abbr || name.slice(0, 4).toUpperCase(),
    name,
    score: readScore(comp.score),
    record: readString(firstRecord?.summary),
    winner: comp.winner === true,
    logo: extractTeamLogo(team),
  };
  return applyTeamExtras(side, comp, team, possessionId);
}

function extractEventLines(comp: RawEspnCompetition): string[] {
  const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
  const ordered = [...competitors].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const names = ordered
    .slice(0, 4)
    .map((c) => readString(c.athlete?.shortName) || readString(c.athlete?.displayName) || readString(c.team?.shortDisplayName))
    .filter(Boolean);
  if (names.length === 0) return [];
  if (names.length === 2) return [`${names[0]} vs ${names[1]}`];
  return names.slice(0, 3).map((name, idx) => `${idx + 1}. ${name}`);
}

function extractBroadcast(comp: RawEspnCompetition): string | null {
  if (!Array.isArray(comp.broadcasts)) return null;
  const first = comp.broadcasts[0];
  const name = Array.isArray(first?.names) ? readString(first.names[0]) : "";
  return name || null;
}

function findHomeAway(competitors: readonly RawEspnCompetitor[]): {
  homeRaw: RawEspnCompetitor | undefined;
  awayRaw: RawEspnCompetitor | undefined;
} {
  const homeIdx = competitors.findIndex((c) => c?.homeAway === "home");
  const awayIdx = competitors.findIndex((c) => c?.homeAway === "away");
  if (homeIdx !== -1 && awayIdx !== -1 && homeIdx !== awayIdx) {
    return { homeRaw: competitors[homeIdx], awayRaw: competitors[awayIdx] };
  }
  if (homeIdx !== -1) {
    const other = competitors.find((_, idx) => idx !== homeIdx);
    return { homeRaw: competitors[homeIdx], awayRaw: other };
  }
  if (awayIdx !== -1) {
    const other = competitors.find((_, idx) => idx !== awayIdx);
    return { homeRaw: other, awayRaw: competitors[awayIdx] };
  }
  return { homeRaw: competitors[0], awayRaw: competitors[1] };
}

function formatLocalStartTime(startMs: number, fallback: string, nowMs = Date.now()): string {
  if (!Number.isFinite(startMs) || startMs <= 0) return fallback.replace(" - ", " · ");
  const d = new Date(startMs);
  const now = new Date(nowMs);
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hours24 = d.getHours();
  const suffix = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, "0");
  const timePart = `${hours12}:${mins} ${suffix}`;
  if (sameDay) return `Today · ${timePart}`;
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return `${dayNames[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()} · ${timePart}`;
}

function isSpecialStatus(raw: string, statusName: string): boolean {
  return SPECIAL_PREGAME_RE.test(raw) || SPECIAL_PREGAME_RE.test(statusName);
}

function resolveRawStatusText(comp: RawEspnCompetition): string {
  const st = comp.status?.type;
  const direct = readString(st?.shortDetail) || readString(st?.detail);
  if (direct) return direct;
  const clock = readString(comp.status?.displayClock);
  if (clock && comp.status?.period) return `P${comp.status.period} · ${clock}`;
  return readString(st?.description) || "Scheduled";
}

function parseStatusInfo(
  comp: RawEspnCompetition,
  startMs: number,
): { phase: GamePhase; text: string } {
  const st = comp.status?.type;
  const phase = mapEspnPhase(st?.state);
  const raw = resolveRawStatusText(comp);
  const statusName = readString(st?.name);
  if (phase === "pre" && startMs > 0 && !isSpecialStatus(raw, statusName)) {
    return { phase, text: formatLocalStartTime(startMs, raw) };
  }
  return { phase, text: raw.replace(" - ", " · ") };
}

function ordinalPeriod(period: number): string {
  if (period === 1) return "1st";
  if (period === 2) return "2nd";
  if (period === 3) return "3rd";
  if (period === 4) return "4th";
  if (period === 5) return "OT";
  return `${period - 4}OT`;
}

function parseSoccerSeconds(comp: RawEspnCompetition, statusText: string): number | null {
  const display = readString(comp.status?.displayClock) || statusText;
  const match = /\b(\d{1,3})'(?!\+)/.exec(display);
  const displayMin = match ? Number(match[1]) : 0;
  const rawClock = comp.status?.clock;
  const clockSec =
    typeof rawClock === "number" && Number.isFinite(rawClock) && rawClock > 0
      ? Math.floor(rawClock)
      : 0;
  const anchored = Math.max(clockSec, displayMin * 60);
  return anchored > 0 ? anchored : null;
}

function parseCountdownSeconds(comp: RawEspnCompetition, statusText: string): number | null {
  const rawClock = comp.status?.clock;
  if (typeof rawClock === "number" && Number.isFinite(rawClock) && rawClock > 0) {
    return Math.floor(rawClock);
  }
  const source = readString(comp.status?.displayClock) || statusText;
  const mmss = /\b(\d{1,2}):(\d{2})\b/.exec(source);
  if (mmss) {
    const secs = Number(mmss[1]) * 60 + Number(mmss[2]);
    return secs > 0 ? secs : null;
  }
  const subMin = /\b(\d{1,2})\.\d+\b/.exec(source);
  if (subMin) {
    const secs = Number(subMin[1]);
    return secs > 0 ? secs : null;
  }
  return null;
}

function extractPeriodLabel(comp: RawEspnCompetition, statusText: string): string {
  const stripped = statusText
    .replace(/\b\d{1,2}:\d{2}(?:\.\d+)?\b/g, "")
    .replace(/\b\d{1,2}\.\d+\b/g, "")
    .replace(/^[\s·-]+|[\s·-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped) return stripped;
  const period = comp.status?.period;
  if (typeof period === "number" && Number.isFinite(period) && period > 0) {
    return ordinalPeriod(Math.floor(period));
  }
  return "";
}

function parseGameClock(
  league: LeagueId,
  comp: RawEspnCompetition,
  phase: GamePhase,
  statusText: string,
  fetchedAtMs: number,
): GameClockInfo | null {
  if (phase !== "live" || STOPPED_STATUS_RE.test(statusText)) return null;
  const isSoccer = SOCCER_LEAGUES.has(league);
  if (!isSoccer && !COUNTDOWN_LEAGUES.has(league)) return null;
  if (isSoccer && statusText.includes("+")) return null;
  const seconds = isSoccer
    ? parseSoccerSeconds(comp, statusText)
    : parseCountdownSeconds(comp, statusText);
  if (seconds === null || seconds <= 0) return null;
  return {
    seconds,
    direction: isSoccer ? "up" : "down",
    periodLabel: isSoccer ? "" : extractPeriodLabel(comp, statusText),
    fetchedAtMs,
    running: true,
  };
}

function formatCountdownClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = String(clamped % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function reconcileLiveClocks(
  prevGames: readonly GameSummary[],
  nextGames: readonly GameSummary[],
  nowMs = Date.now(),
): GameSummary[] {
  const prevById = new Map(prevGames.map((g) => [g.id, g]));
  return nextGames.map((game) => {
    const nextClock = game.clock;
    if (game.phase !== "live" || !nextClock) return game;
    const prevClock = prevById.get(game.id)?.clock;
    const unchanged =
      prevClock !== undefined &&
      prevClock !== null &&
      prevClock.seconds === nextClock.seconds &&
      prevClock.periodLabel === nextClock.periodLabel;
    return {
      ...game,
      clock: { ...nextClock, fetchedAtMs: nowMs, running: !unchanged },
    };
  });
}

export function formatLiveStatusText(game: GameSummary, nowMs: number): string {
  const clock = game.clock;
  if (game.phase !== "live" || !clock || !clock.running) {
    return game.statusText;
  }
  const rawElapsed = Math.floor((nowMs - clock.fetchedAtMs) / 1000);
  const elapsed = Math.min(MAX_CLOCK_INTERP_SEC, Math.max(0, rawElapsed));
  if (clock.direction === "up") {
    const mins = Math.floor((clock.seconds + elapsed) / 60);
    return `${mins}'`;
  }
  const nextSecs = Math.max(0, clock.seconds - elapsed);
  const formatted = formatCountdownClock(nextSecs);
  return clock.periodLabel ? `${formatted} · ${clock.periodLabel}` : formatted;
}

function parseStartTime(dateText: string | undefined): number {
  const parsed = dateText ? Date.parse(dateText) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function pickGameUrl(links: RawEspnLink[] | undefined): string | null {
  if (!Array.isArray(links)) return null;
  const preferred = links.find((l) =>
    Array.isArray(l?.rel) &&
    l.rel.some((r) => r === "summary" || r === "gamecast" || r === "boxscore"),
  );
  const href = readString(preferred?.href) || readString(links[0]?.href);
  return href.startsWith("https://") || href.startsWith("http://") ? href : null;
}

function pickCompetition(raw: RawEspnEvent): RawEspnCompetition | null {
  if (!Array.isArray(raw.competitions) || raw.competitions.length === 0) return null;
  const live = raw.competitions.find((c) => c?.status?.type?.state === "in");
  return live ?? raw.competitions[0] ?? null;
}

function formatBaseballSituation(sit: RawEspnSituation): string | null {
  const parts: string[] = [];
  if (typeof sit.outs === "number" && Number.isFinite(sit.outs)) {
    parts.push(`${sit.outs} ${sit.outs === 1 ? "Out" : "Outs"}`);
  }
  if (
    typeof sit.balls === "number" &&
    typeof sit.strikes === "number" &&
    Number.isFinite(sit.balls) &&
    Number.isFinite(sit.strikes)
  ) {
    parts.push(`${sit.balls}-${sit.strikes}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function truncatePlayText(raw: string): string | null {
  if (!raw) return null;
  return raw.length > 96 ? `${raw.slice(0, 93)}…` : raw;
}

function resolveSituationSummary(sit: RawEspnSituation, isRedZone: boolean): string | null {
  const downText =
    readString(sit.shortDownDistanceText) ||
    readString(sit.downDistanceText) ||
    readString(sit.possessionText);
  return downText || formatBaseballSituation(sit) || (isRedZone ? "Red Zone" : null);
}

function extractSituation(
  comp: RawEspnCompetition,
  phase: GamePhase,
): { possessionId: string; situation: GameSituation | null } {
  if (phase !== "live" || !comp.situation || typeof comp.situation !== "object") {
    return { possessionId: "", situation: null };
  }
  const sit = comp.situation;
  const possessionId = readString(sit.possession);
  const isRedZone = sit.isRedZone === true;
  const summary = resolveSituationSummary(sit, isRedZone);
  const lastPlay = truncatePlayText(readString(sit.lastPlay?.text));
  if (!summary && !lastPlay && !isRedZone) {
    return { possessionId, situation: null };
  }
  return { possessionId, situation: { summary, lastPlay, isRedZone } };
}

function formatVenueLocation(
  city: string,
  state: string,
  country: string,
): string {
  if (city && state) return `${city}, ${state}`;
  const isUs = country.toUpperCase() === "USA" || country.toUpperCase() === "US";
  if (city && country && !isUs) return `${city}, ${country}`;
  return city || state || country;
}

function extractVenue(comp: RawEspnCompetition): GameVenue | null {
  const venue = comp.venue;
  const name = readString(venue?.fullName);
  const city = readString(venue?.address?.city);
  const state = readString(venue?.address?.state);
  const country = readString(venue?.address?.country);
  const location = formatVenueLocation(city, state, country);
  const neutralSite = comp.neutralSite === true;
  if (!name && !location && !neutralSite) return null;
  return { name, city: city || location, location, neutralSite };
}

export function formatVenueLabel(venue: GameVenue | null | undefined): string | null {
  if (!venue) return null;
  if (venue.name && venue.location) return `${venue.name} · ${venue.location}`;
  return venue.name || venue.location || null;
}

function attachGameExtras(
  summary: GameSummary,
  situation: GameSituation | null,
  clock: GameClockInfo | null,
  venue: GameVenue | null,
): GameSummary {
  if (situation) summary.situation = situation;
  if (clock) summary.clock = clock;
  if (venue) summary.venue = venue;
  return summary;
}

function parseSingleEvent(
  league: LeagueId,
  raw: RawEspnEvent,
  fetchedAtMs: number,
): GameSummary | null {
  if (!raw || typeof raw !== "object" || !readString(raw.id)) return null;
  const comp = pickCompetition(raw);
  if (!comp) return null;

  const cfg = LEAGUE_BY_ID[league];
  const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
  const { homeRaw, awayRaw } = findHomeAway(competitors);
  const startTimeMs = parseStartTime(raw.date);
  const status = parseStatusInfo(comp, startTimeMs);
  const { possessionId, situation } = extractSituation(comp, status.phase);
  const clock = parseGameClock(league, comp, status.phase, status.text, fetchedAtMs);
  const venue = extractVenue(comp);

  const summary: GameSummary = {
    id: `${league}:${readString(raw.id)}`,
    league,
    leagueLabel: cfg.label,
    kind: cfg.kind,
    phase: status.phase,
    statusText: status.text,
    shortName: readString(raw.shortName) || readString(raw.name),
    away: cfg.kind === "team" ? parseTeamSide(awayRaw, possessionId) : null,
    home: cfg.kind === "team" ? parseTeamSide(homeRaw, possessionId) : null,
    eventLines: cfg.kind === "event" ? extractEventLines(comp) : [],
    broadcast: extractBroadcast(comp),
    url: pickGameUrl(raw.links),
    startTimeMs,
  };
  return attachGameExtras(summary, situation, clock, venue);
}

export function parseEspnScoreboardStrict(
  league: LeagueId,
  jsonText: string,
  fetchedAtMs = Date.now(),
): ScoreboardParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, games: [] };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, games: [] };
  }
  const events = (parsed as { events?: unknown }).events;
  if (events !== undefined && !Array.isArray(events)) {
    return { ok: false, games: [] };
  }
  const out: GameSummary[] = [];
  for (const event of (events as RawEspnEvent[] | undefined) ?? []) {
    const summary = parseSingleEvent(league, event, fetchedAtMs);
    if (summary) out.push(summary);
  }
  return { ok: true, games: out };
}

export function parseEspnScoreboard(
  league: LeagueId,
  jsonText: string,
  fetchedAtMs = Date.now(),
): GameSummary[] {
  return parseEspnScoreboardStrict(league, jsonText, fetchedAtMs).games;
}

export function buildFavoriteSet(favorites: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const key of favorites) {
    const norm = normalizeTeamKey(key);
    if (norm) out.add(norm);
  }
  return out;
}

export function isFavoriteGame(game: GameSummary, favorites: ReadonlySet<string>): boolean {
  if (favorites.size === 0 || game.kind !== "team") return false;
  const awayMatch = game.away !== null && favorites.has(teamKey(game.league, game.away.abbr));
  const homeMatch = game.home !== null && favorites.has(teamKey(game.league, game.home.abbr));
  return awayMatch || homeMatch;
}

function phaseRank(phase: GamePhase): number {
  if (phase === "live") return 0;
  if (phase === "pre") return 1;
  return 2;
}

function sortableTime(startTimeMs: number): number {
  return startTimeMs > 0 ? startTimeMs : Number.MAX_SAFE_INTEGER;
}

export function sortGames(
  games: readonly GameSummary[],
  favoriteTeams: readonly string[],
  pinnedIds: readonly string[],
): GameSummary[] {
  const favSet = buildFavoriteSet(favoriteTeams);
  const pinSet = new Set(pinnedIds);

  return [...games].sort((a, b) => {
    const phaseDiff = phaseRank(a.phase) - phaseRank(b.phase);
    if (phaseDiff !== 0) return phaseDiff;

    const pinDiff = Number(pinSet.has(b.id)) - Number(pinSet.has(a.id));
    if (pinDiff !== 0) return pinDiff;

    const favDiff =
      Number(isFavoriteGame(b, favSet)) - Number(isFavoriteGame(a, favSet));
    if (favDiff !== 0) return favDiff;

    return sortableTime(a.startTimeMs) - sortableTime(b.startTimeMs);
  });
}

export function selectActiveLiveCardGames(
  games: readonly GameSummary[],
  prefs: SportsPrefs,
  dismissedIds: ReadonlySet<string> = new Set(),
): GameSummary[] {
  if (prefs.placement === "icon-only") return [];
  const pinSet = new Set(prefs.pinnedGameIds);
  const favSet = buildFavoriteSet(prefs.favoriteTeams);
  const manual: GameSummary[] = [];
  const autoFav: GameSummary[] = [];
  const seen = new Set<string>();

  for (const game of games) {
    if (seen.has(game.id)) continue;
    if (pinSet.has(game.id)) {
      seen.add(game.id);
      manual.push(game);
    } else if (
      prefs.autoPinFavorites &&
      game.phase === "live" &&
      !dismissedIds.has(game.id) &&
      isFavoriteGame(game, favSet)
    ) {
      seen.add(game.id);
      autoFav.push(game);
    }
  }
  return [...manual, ...autoFav].slice(0, 8);
}

function hasImminentGame(games: readonly GameSummary[], nowMs: number): boolean {
  return games.some((g) => {
    if (g.phase !== "pre" || g.startTimeMs <= 0) return false;
    const delta = g.startTimeMs - nowMs;
    return delta <= IMMINENT_WINDOW_MS && delta >= -IMMINENT_WINDOW_MS;
  });
}

export function computePollDelayMs(
  games: readonly GameSummary[],
  uiVisible: boolean,
  hasLiveCardGame: boolean,
  nowMs = Date.now(),
): number {
  const anyLive = games.some((g) => g.phase === "live");
  if (anyLive && (uiVisible || hasLiveCardGame)) return POLL_LIVE_MS;
  if (anyLive) return POLL_LIVE_BG_MS;
  if (hasImminentGame(games, nowMs)) return POLL_IMMINENT_MS;
  if (uiVisible) return POLL_OPEN_IDLE_MS;
  if (games.some((g) => g.phase === "pre")) return POLL_PRE_BG_MS;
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
  const favSet = buildFavoriteSet(favoriteTeams);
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
    } else if ((prev.phase === "live" || prev.phase === "pre") && next.phase === "post") {
      alerts.push({
        title: `${next.leagueLabel} Final`,
        body: formatGameHeadline(next),
      });
    }
  }
  return alerts;
}

function scoreTickedUp(prev: TeamSide | null, next: TeamSide | null): boolean {
  if (!prev || !next) return false;
  const prevNum = Number(prev.score);
  const nextNum = Number(next.score);
  return Number.isFinite(prevNum) && Number.isFinite(nextNum) && nextNum > prevNum;
}

export function detectScoreIncreases(
  prevGames: readonly GameSummary[],
  nextGames: readonly GameSummary[],
): string[] {
  if (prevGames.length === 0) return [];
  const prevById = new Map(prevGames.map((g) => [g.id, g]));
  const flashed: string[] = [];
  for (const next of nextGames) {
    if (next.phase !== "live" || next.kind !== "team") continue;
    const prev = prevById.get(next.id);
    if (!prev) continue;
    if (scoreTickedUp(prev.away, next.away)) flashed.push(`${next.id}:away`);
    if (scoreTickedUp(prev.home, next.home)) flashed.push(`${next.id}:home`);
  }
  return flashed;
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
    logos?: Array<{ href?: string }>;
  };
}

function toTeamOption(league: LeagueId, item: RawEspnTeamItem): TeamOption | null {
  const team = item?.team;
  if (!team || typeof team !== "object") return null;
  const abbr = readString(team.abbreviation).toUpperCase();
  const fullName = readString(team.displayName);
  const name = readString(team.shortDisplayName) || fullName || abbr;
  if (!abbr || !name) return null;
  const logoRaw = Array.isArray(team.logos) ? team.logos[0]?.href : undefined;
  return { league, abbr, name, fullName: fullName || name, logo: toCompactLogoUrl(logoRaw) };
}

function extractRawTeamsList(parsed: unknown): RawEspnTeamItem[] {
  if (!parsed || typeof parsed !== "object") return [];
  const sports = (
    parsed as { sports?: Array<{ leagues?: Array<{ teams?: RawEspnTeamItem[] }> }> }
  ).sports;
  const list = sports?.[0]?.leagues?.[0]?.teams;
  return Array.isArray(list) ? list : [];
}

export function parseEspnTeams(league: LeagueId, jsonText: string): TeamOption[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const out: TeamOption[] = [];
  for (const item of extractRawTeamsList(parsed)) {
    const opt = toTeamOption(league, item);
    if (!opt) continue;
    const key = teamKey(league, opt.abbr);
    if (seen.has(key)) continue;
    seen.add(key);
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
  const normalizedStarred = buildFavoriteSet(Array.from(starredKeys));
  const needle = query.trim().toLowerCase();
  const matched = needle ? teams.filter((t) => teamMatchesQuery(t, needle)) : [...teams];
  return matched.sort((a, b) => {
    const aStar = normalizedStarred.has(teamKey(a.league, a.abbr));
    const bStar = normalizedStarred.has(teamKey(b.league, b.abbr));
    if (aStar !== bStar) return aStar ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}
