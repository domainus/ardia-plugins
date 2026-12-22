export type LeagueId =
  | "nfl"
  | "nba"
  | "nhl"
  | "mlb"
  | "epl"
  | "ucl"
  | "mls"
  | "cfb"
  | "cbb"
  | "ufc"
  | "f1";

export type PlacementMode = "live-card" | "icon-only" | "dock";
export type FooterCorner = "beside-sync" | "far-right";
export type GamePhase = "live" | "pre" | "post";
export type DateSlate = "yesterday" | "today" | "tomorrow";
export type LeagueFilter = LeagueId | "all" | "starred";
export type AutoDismissFinalMins = 0 | 2 | 5 | 10 | 30;

export const AUTO_DISMISS_FINAL_OPTIONS: ReadonlyArray<{
  mins: AutoDismissFinalMins;
  label: string;
}> = [
  { mins: 0, label: "Off" },
  { mins: 2, label: "2m" },
  { mins: 5, label: "5m" },
  { mins: 10, label: "10m" },
  { mins: 30, label: "30m" },
];

export interface LeagueConfig {
  id: LeagueId;
  label: string;
  fullName: string;
  espnPath: string;
  kind: "team" | "event";
}

export interface TeamOption {
  league: LeagueId;
  abbr: string;
  name: string;
  fullName?: string;
  logo?: string | null;
}

export interface TeamSide {
  id?: string;
  abbr: string;
  name: string;
  score: string;
  record: string;
  winner: boolean;
  logo?: string | null;
  color?: string | null;
  hasPossession?: boolean;
}

export interface GameSituation {
  summary: string | null;
  lastPlay: string | null;
  isRedZone: boolean;
}

export interface GameClockInfo {
  seconds: number;
  direction: "down" | "up";
  periodLabel: string;
  fetchedAtMs: number;
  running: boolean;
}

export interface GameVenue {
  name: string;
  city: string;
  location: string;
  neutralSite: boolean;
}

export interface GameSummary {
  id: string;
  league: LeagueId;
  leagueLabel: string;
  kind: "team" | "event";
  phase: GamePhase;
  statusText: string;
  shortName: string;
  away: TeamSide | null;
  home: TeamSide | null;
  eventLines: string[];
  broadcast: string | null;
  url: string | null;
  startTimeMs: number;
  situation?: GameSituation | null;
  clock?: GameClockInfo | null;
  venue?: GameVenue | null;
}

export interface SportsPrefs {
  onboarded: boolean;
  placement: PlacementMode;
  footerCorner: FooterCorner;
  leagues: LeagueId[];
  favoriteTeams: string[];
  pinnedGameIds: string[];
  autoPinFavorites: boolean;
  notifyFavorites: boolean;
  autoCycleLiveCard: boolean;
  autoDismissFinalMins: AutoDismissFinalMins;
}

export const LEAGUES: readonly LeagueConfig[] = [
  { id: "nfl", label: "NFL", fullName: "NFL Football", espnPath: "football/nfl", kind: "team" },
  { id: "nba", label: "NBA", fullName: "NBA Basketball", espnPath: "basketball/nba", kind: "team" },
  { id: "nhl", label: "NHL", fullName: "NHL Hockey", espnPath: "hockey/nhl", kind: "team" },
  { id: "mlb", label: "MLB", fullName: "MLB Baseball", espnPath: "baseball/mlb", kind: "team" },
  { id: "epl", label: "EPL", fullName: "Premier League", espnPath: "soccer/eng.1", kind: "team" },
  { id: "ucl", label: "UCL", fullName: "Champions League", espnPath: "soccer/uefa.champions", kind: "team" },
  { id: "mls", label: "MLS", fullName: "MLS Soccer", espnPath: "soccer/usa.1", kind: "team" },
  { id: "cfb", label: "NCAAF", fullName: "College Football", espnPath: "football/college-football", kind: "team" },
  { id: "cbb", label: "NCAAB", fullName: "College Basketball", espnPath: "basketball/mens-college-basketball", kind: "team" },
  { id: "ufc", label: "UFC", fullName: "UFC / MMA", espnPath: "mma/ufc", kind: "event" },
  { id: "f1", label: "F1", fullName: "Formula 1", espnPath: "racing/f1", kind: "event" },
];

export const LEAGUE_BY_ID: Record<LeagueId, LeagueConfig> = Object.fromEntries(
  LEAGUES.map((league) => [league.id, league]),
) as Record<LeagueId, LeagueConfig>;

export const DEFAULT_PREFS: SportsPrefs = {
  onboarded: false,
  placement: "live-card",
  footerCorner: "beside-sync",
  leagues: ["nfl", "nba", "nhl"],
  favoriteTeams: [],
  pinnedGameIds: [],
  autoPinFavorites: true,
  notifyFavorites: false,
  autoCycleLiveCard: false,
  autoDismissFinalMins: 5,
};

export const POPULAR_TEAMS: Partial<Record<LeagueId, Array<{ abbr: string; name: string }>>> = {
  nfl: [
    { abbr: "ARI", name: "Cardinals" },
    { abbr: "ATL", name: "Falcons" },
    { abbr: "BAL", name: "Ravens" },
    { abbr: "BUF", name: "Bills" },
    { abbr: "CAR", name: "Panthers" },
    { abbr: "CHI", name: "Bears" },
    { abbr: "CIN", name: "Bengals" },
    { abbr: "CLE", name: "Browns" },
    { abbr: "DAL", name: "Cowboys" },
    { abbr: "DEN", name: "Broncos" },
    { abbr: "DET", name: "Lions" },
    { abbr: "GB", name: "Packers" },
    { abbr: "HOU", name: "Texans" },
    { abbr: "IND", name: "Colts" },
    { abbr: "JAX", name: "Jaguars" },
    { abbr: "KC", name: "Chiefs" },
    { abbr: "LV", name: "Raiders" },
    { abbr: "LAC", name: "Chargers" },
    { abbr: "LAR", name: "Rams" },
    { abbr: "MIA", name: "Dolphins" },
    { abbr: "MIN", name: "Vikings" },
    { abbr: "NE", name: "Patriots" },
    { abbr: "NO", name: "Saints" },
    { abbr: "NYG", name: "Giants" },
    { abbr: "NYJ", name: "Jets" },
    { abbr: "PHI", name: "Eagles" },
    { abbr: "PIT", name: "Steelers" },
    { abbr: "SF", name: "49ers" },
    { abbr: "SEA", name: "Seahawks" },
    { abbr: "TB", name: "Buccaneers" },
    { abbr: "TEN", name: "Titans" },
    { abbr: "WSH", name: "Commanders" },
  ],
  nba: [
    { abbr: "LAL", name: "Lakers" },
    { abbr: "BOS", name: "Celtics" },
    { abbr: "GS", name: "Warriors" },
    { abbr: "DEN", name: "Nuggets" },
    { abbr: "NY", name: "Knicks" },
    { abbr: "OKC", name: "Thunder" },
    { abbr: "MIL", name: "Bucks" },
    { abbr: "DAL", name: "Mavericks" },
    { abbr: "CLE", name: "Cavaliers" },
    { abbr: "MIA", name: "Heat" },
    { abbr: "PHX", name: "Suns" },
    { abbr: "MIN", name: "Timberwolves" },
    { abbr: "PHI", name: "76ers" },
    { abbr: "HOU", name: "Rockets" },
    { abbr: "SA", name: "Spurs" },
    { abbr: "LAC", name: "Clippers" },
  ],
  nhl: [
    { abbr: "COL", name: "Avalanche" },
    { abbr: "EDM", name: "Oilers" },
    { abbr: "FLA", name: "Panthers" },
    { abbr: "NYR", name: "Rangers" },
    { abbr: "TOR", name: "Maple Leafs" },
    { abbr: "BOS", name: "Bruins" },
    { abbr: "DAL", name: "Stars" },
    { abbr: "VGK", name: "Golden Knights" },
    { abbr: "CAR", name: "Hurricanes" },
    { abbr: "WPG", name: "Jets" },
    { abbr: "VAN", name: "Canucks" },
    { abbr: "MTL", name: "Canadiens" },
  ],
  mlb: [
    { abbr: "LAD", name: "Dodgers" },
    { abbr: "NYY", name: "Yankees" },
    { abbr: "NYM", name: "Mets" },
    { abbr: "BOS", name: "Red Sox" },
    { abbr: "CHC", name: "Cubs" },
    { abbr: "ATL", name: "Braves" },
    { abbr: "PHI", name: "Phillies" },
    { abbr: "HOU", name: "Astros" },
    { abbr: "SD", name: "Padres" },
    { abbr: "SF", name: "Giants" },
    { abbr: "COL", name: "Rockies" },
    { abbr: "SEA", name: "Mariners" },
  ],
  epl: [
    { abbr: "ARS", name: "Arsenal" },
    { abbr: "LIV", name: "Liverpool" },
    { abbr: "MCI", name: "Man City" },
    { abbr: "CHE", name: "Chelsea" },
    { abbr: "MUN", name: "Man United" },
    { abbr: "TOT", name: "Tottenham" },
    { abbr: "NEW", name: "Newcastle" },
    { abbr: "AVL", name: "Aston Villa" },
  ],
  ucl: [
    { abbr: "RMA", name: "Real Madrid" },
    { abbr: "BAR", name: "Barcelona" },
    { abbr: "BAY", name: "Bayern" },
    { abbr: "PSG", name: "PSG" },
    { abbr: "INT", name: "Inter" },
    { abbr: "ARS", name: "Arsenal" },
    { abbr: "LIV", name: "Liverpool" },
    { abbr: "MCI", name: "Man City" },
  ],
  mls: [
    { abbr: "MIA", name: "Inter Miami" },
    { abbr: "LAFC", name: "LAFC" },
    { abbr: "LA", name: "LA Galaxy" },
    { abbr: "SEA", name: "Sounders" },
    { abbr: "CLB", name: "Crew" },
    { abbr: "COL", name: "Rapids" },
    { abbr: "ATL", name: "Atlanta Utd" },
    { abbr: "NYC", name: "NYCFC" },
  ],
  cfb: [
    { abbr: "OSU", name: "Ohio State" },
    { abbr: "UGA", name: "Georgia" },
    { abbr: "TEX", name: "Texas" },
    { abbr: "ORE", name: "Oregon" },
    { abbr: "ALA", name: "Alabama" },
    { abbr: "MICH", name: "Michigan" },
    { abbr: "ND", name: "Notre Dame" },
    { abbr: "COLO", name: "Colorado" },
  ],
  cbb: [
    { abbr: "DUKE", name: "Duke" },
    { abbr: "KU", name: "Kansas" },
    { abbr: "UNC", name: "North Carolina" },
    { abbr: "CONN", name: "UConn" },
    { abbr: "HOU", name: "Houston" },
    { abbr: "GONZ", name: "Gonzaga" },
    { abbr: "UK", name: "Kentucky" },
    { abbr: "PUR", name: "Purdue" },
  ],
};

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

export function canonicalAbbr(abbr: string): string {
  const upper = abbr.trim().toUpperCase();
  return Object.hasOwn(ABBR_ALIASES, upper) ? ABBR_ALIASES[upper] : upper;
}

export function teamKey(league: LeagueId, abbr: string): string {
  return `${league}:${canonicalAbbr(abbr)}`;
}

export function normalizeTeamKey(raw: string): string | null {
  const trimmed = raw.trim();
  const sep = trimmed.indexOf(":");
  if (sep <= 0) return null;
  const league = trimmed.slice(0, sep);
  const abbr = trimmed.slice(sep + 1).trim();
  if (!isValidLeagueId(league) || !abbr) return null;
  return teamKey(league, abbr);
}

export function isValidLeagueId(value: unknown): value is LeagueId {
  return typeof value === "string" && Object.hasOwn(LEAGUE_BY_ID, value);
}

function parsePlacement(val: unknown): PlacementMode {
  if (val === "live-card" || val === "icon-only" || val === "dock") return val;
  return DEFAULT_PREFS.placement;
}

function parseFooterCorner(val: unknown): FooterCorner {
  if (val === "beside-sync" || val === "far-right") return val;
  return DEFAULT_PREFS.footerCorner;
}

function parseUniqueKeys(val: unknown, normalize: (item: string) => string | null): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    if (typeof item !== "string") continue;
    const normalized = normalize(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function parseGameId(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.includes(":") ? trimmed : null;
}

function parseBoolOrDefault(val: unknown, fallback: boolean): boolean {
  return typeof val === "boolean" ? val : fallback;
}

function parseAutoDismissFinalMins(val: unknown): AutoDismissFinalMins {
  if (val === 0 || val === 2 || val === 5 || val === 10 || val === 30) return val;
  return DEFAULT_PREFS.autoDismissFinalMins;
}

export function sanitizePrefs(raw: unknown): SportsPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFS };
  const obj = raw as Record<string, unknown>;
  const leagues = Array.isArray(obj.leagues)
    ? Array.from(new Set(obj.leagues.filter(isValidLeagueId)))
    : [];

  return {
    onboarded: obj.onboarded === true,
    placement: parsePlacement(obj.placement),
    footerCorner: parseFooterCorner(obj.footerCorner),
    leagues: leagues.length > 0 ? leagues : [...DEFAULT_PREFS.leagues],
    favoriteTeams: parseUniqueKeys(obj.favoriteTeams, normalizeTeamKey),
    pinnedGameIds: parseUniqueKeys(obj.pinnedGameIds, parseGameId).slice(-24),
    autoPinFavorites: parseBoolOrDefault(obj.autoPinFavorites, DEFAULT_PREFS.autoPinFavorites),
    notifyFavorites: parseBoolOrDefault(obj.notifyFavorites, DEFAULT_PREFS.notifyFavorites),
    autoCycleLiveCard: parseBoolOrDefault(obj.autoCycleLiveCard, DEFAULT_PREFS.autoCycleLiveCard),
    autoDismissFinalMins: parseAutoDismissFinalMins(obj.autoDismissFinalMins),
  };
}
