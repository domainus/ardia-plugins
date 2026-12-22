import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import ts from "typescript";
import {
  POLL_IDLE_BG_MS,
  POLL_IMMINENT_MS,
  POLL_LIVE_BG_MS,
  POLL_LIVE_MS,
  POLL_OPEN_IDLE_MS,
  POLL_PRE_BG_MS,
  collectLiveTeams,
  computePollDelayMs,
  detectScoreIncreases,
  detectScoreNotifications,
  fastStringFingerprint,
  filterTeams,
  findExpiredFinalGameIds,
  formatEspnDateParam,
  formatLiveStatusText,
  formatVenueLabel,
  freezeLeagueClocks,
  nextFinalDismissDelayMs,
  normalizeHexColor,
  parseEspnScoreboard,
  parseEspnScoreboardStrict,
  parseEspnTeams,
  reconcileLiveClocks,
  scoreboardUrl,
  selectActiveLiveCardGames,
  selectDueLeagues,
  sortGames,
  syncFinalTimestamps,
  teamsUrl,
  toCompactLogoUrl,
} from "../plugins/live-sports-scores/src/espn";
import {
  beginDragSwipe,
  consumeWheelGesture,
  consumeWheelSwipe,
  createSwipeState,
  endDragSwipe,
  extractHoverBool,
  moveDragSwipe,
  rubberBandOffset,
  shouldSuppressClick,
  stepClampedIndex,
} from "../plugins/live-sports-scores/src/gesture";
import {
  DEFAULT_PREFS,
  isValidLeagueId,
  sanitizePrefs,
  teamKey,
} from "../plugins/live-sports-scores/src/leagues";
import type { GameSummary, SportsPrefs } from "../plugins/live-sports-scores/src/leagues";

const SAMPLE_NBA_JSON = JSON.stringify({
  events: [
    {
      id: "4017001",
      date: "2026-12-21T23:00:00Z",
      shortName: "DEN @ LAL",
      links: [{ href: "https://www.espn.com/nba/game/_/gameId/4017001" }],
      competitions: [
        {
          status: {
            type: { state: "in", shortDetail: "Q4 2:14", description: "In Progress" },
          },
          broadcasts: [{ names: ["ESPN"] }],
          competitors: [
            {
              homeAway: "home",
              score: "108",
              winner: false,
              team: {
                abbreviation: "LAL",
                shortDisplayName: "Lakers",
                logo: "https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/lal.png",
              },
              records: [{ summary: "20-8" }],
            },
            {
              homeAway: "away",
              score: "104",
              winner: false,
              team: {
                abbreviation: "DEN",
                shortDisplayName: "Nuggets",
                logo: "https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/den.png",
              },
              records: [{ summary: "19-9" }],
            },
          ],
        },
      ],
    },
    {
      id: "4017002",
      date: "2026-12-22T01:00:00Z",
      shortName: "BOS @ NY",
      competitions: [
        {
          status: {
            type: { state: "pre", shortDetail: "12/21 - 8:00 PM EST" },
          },
          competitors: [
            {
              homeAway: "home",
              score: "0",
              team: { abbreviation: "NY", shortDisplayName: "Knicks" },
            },
            {
              homeAway: "away",
              score: "0",
              team: { abbreviation: "BOS", shortDisplayName: "Celtics" },
            },
          ],
        },
      ],
    },
  ],
});

const SAMPLE_F1_JSON = JSON.stringify({
  events: [
    {
      id: "600057451",
      date: "2026-12-21T13:00:00Z",
      shortName: "Abu Dhabi GP",
      links: [{ href: "https://www.espn.com/f1/race/_/id/600057451" }],
      competitions: [
        {
          status: { type: { state: "post", shortDetail: "Final" } },
          competitors: [
            { athlete: { shortName: "M. Verstappen" } },
            { athlete: { shortName: "C. Leclerc" } },
            { athlete: { shortName: "L. Hamilton" } },
          ],
        },
      ],
    },
  ],
});

describe("live-sports-scores ESPN parser & helpers", () => {
  test("parses team sport scoreboard with live clock, records, broadcast, and URL", () => {
    const games = parseEspnScoreboard("nba", SAMPLE_NBA_JSON);
    expect(games).toHaveLength(2);
    const live = games[0];
    expect(live.id).toBe("nba:4017001");
    expect(live.phase).toBe("live");
    expect(live.statusText).toBe("Q4 2:14");
    expect(live.broadcast).toBe("ESPN");
    expect(live.away).toEqual({
      abbr: "DEN",
      name: "Nuggets",
      score: "104",
      record: "19-9",
      winner: false,
      logo: "https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/scoreboard/den.png&w=32&h=32",
    });
    expect(live.home).toEqual({
      abbr: "LAL",
      name: "Lakers",
      score: "108",
      record: "20-8",
      winner: false,
      logo: "https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/scoreboard/lal.png&w=32&h=32",
    });
    expect(toCompactLogoUrl("http://insecure.example/x.png")).toBeNull();
    expect(live.url).toBe("https://www.espn.com/nba/game/_/gameId/4017001");
  });

  test("parses event-based sports like F1 cleanly", () => {
    const games = parseEspnScoreboard("f1", SAMPLE_F1_JSON);
    expect(games).toHaveLength(1);
    expect(games[0].kind).toBe("event");
    expect(games[0].phase).toBe("post");
    expect(games[0].eventLines).toEqual([
      "1. M. Verstappen",
      "2. C. Leclerc",
      "3. L. Hamilton",
    ]);
  });

  test("handles malformed JSON gracefully", () => {
    expect(parseEspnScoreboard("nfl", "{broken")).toEqual([]);
    expect(scoreboardUrl("epl")).toBe(
      "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard",
    );
  });

  test("sorts Live before Upcoming before Final and promotes pinned & favorite games", () => {
    const mk = (
      id: string,
      phase: GameSummary["phase"],
      away: string,
      home: string,
    ): GameSummary => ({
      id,
      league: "nba",
      leagueLabel: "NBA",
      kind: "team",
      phase,
      statusText: phase,
      shortName: `${away} @ ${home}`,
      away: { abbr: away, name: away, score: "10", record: "", winner: false },
      home: { abbr: home, name: home, score: "12", record: "", winner: false },
      eventLines: [],
      broadcast: null,
      url: null,
      startTimeMs: 1000,
    });

    const sorted = sortGames(
      [
        mk("final-1", "post", "PHI", "CHA"),
        mk("live-plain", "live", "SAC", "ORL"),
        mk("live-fav", "live", "DEN", "MIA"),
        mk("live-pin", "live", "BOS", "NY"),
        mk("pre-1", "pre", "GS", "PHX"),
      ],
      [teamKey("nba", "DEN")],
      ["live-pin"],
    );

    expect(sorted.map((g) => g.id)).toEqual([
      "live-pin",
      "live-fav",
      "live-plain",
      "pre-1",
      "final-1",
    ]);
  });

  test("selectActiveLiveCardGames honors manual pins and auto-pinned live favorites", () => {
    const games = parseEspnScoreboard("nba", SAMPLE_NBA_JSON);
    const prefs: SportsPrefs = {
      ...DEFAULT_PREFS,
      onboarded: true,
      favoriteTeams: [teamKey("nba", "DEN")],
      pinnedGameIds: ["nba:4017002"],
      autoPinFavorites: true,
    };
    const active = selectActiveLiveCardGames(games, prefs);
    expect(active.map((g) => g.id)).toEqual(["nba:4017002", "nba:4017001"]);

    const manualOnly = selectActiveLiveCardGames(games, {
      ...prefs,
      autoPinFavorites: false,
    });
    expect(manualOnly.map((g) => g.id)).toEqual(["nba:4017002"]);
  });

  test("computes adaptive polling intervals based on live games, imminent kickoffs, and visibility", () => {
    const games = parseEspnScoreboard("nba", SAMPLE_NBA_JSON);
    const farBeforeStart = Date.parse("2026-12-21T20:00:00Z");
    const tenMinBeforeStart = Date.parse("2026-12-22T00:50:00Z");
    expect(computePollDelayMs(games, true, false, farBeforeStart)).toBe(POLL_LIVE_MS);
    expect(computePollDelayMs(games, false, true, farBeforeStart)).toBe(POLL_LIVE_MS);
    expect(computePollDelayMs(games, false, false, farBeforeStart)).toBe(POLL_LIVE_BG_MS);
    expect(computePollDelayMs([games[1]], false, false, tenMinBeforeStart)).toBe(POLL_IMMINENT_MS);
    expect(computePollDelayMs([games[1]], true, false, farBeforeStart)).toBe(POLL_OPEN_IDLE_MS);
    expect(computePollDelayMs([games[1]], false, false, farBeforeStart)).toBe(POLL_PRE_BG_MS);
    const f1 = parseEspnScoreboard("f1", SAMPLE_F1_JSON);
    expect(computePollDelayMs(f1, false, false, farBeforeStart)).toBe(POLL_IDLE_BG_MS);
  });

  test("interpolates live game clocks smoothly, caps drift, and freezes stopped clocks", () => {
    const t0 = 1_700_000_000_000;
    const cfbJson = JSON.stringify({
      events: [
        {
          id: "9001",
          date: "2026-12-21T20:00:00Z",
          shortName: "WMU @ TXST",
          competitions: [
            {
              status: {
                clock: 277.0,
                displayClock: "4:37",
                period: 2,
                type: { state: "in", shortDetail: "4:37 - 2nd" },
              },
              competitors: [
                { homeAway: "away", score: "7", team: { abbreviation: "WMU", shortDisplayName: "W Michigan" } },
                { homeAway: "home", score: "30", team: { abbreviation: "TXST", shortDisplayName: "Texas St" } },
              ],
            },
          ],
        },
        {
          id: "9002",
          date: "2026-12-21T20:00:00Z",
          shortName: "A @ B",
          competitions: [
            {
              status: {
                clock: 0,
                displayClock: "0:00",
                period: 2,
                type: { state: "in", shortDetail: "Halftime" },
              },
              competitors: [
                { homeAway: "away", score: "10", team: { abbreviation: "A", shortDisplayName: "A" } },
                { homeAway: "home", score: "10", team: { abbreviation: "B", shortDisplayName: "B" } },
              ],
            },
          ],
        },
      ],
    });
    const poll1 = parseEspnScoreboard("cfb", cfbJson, t0);
    expect(poll1[0].clock?.running).toBe(true);
    expect(poll1[0].clock?.seconds).toBe(277);
    expect(formatLiveStatusText(poll1[0], t0)).toBe("4:37 · 2nd");
    expect(formatLiveStatusText(poll1[0], t0 + 5_000)).toBe("4:32 · 2nd");
    // Capped at 12s max interpolation so clock never drifts wildly during network stalls
    expect(formatLiveStatusText(poll1[0], t0 + 30_000)).toBe("4:25 · 2nd");
    // Halftime has no running clock
    expect(poll1[1].clock).toBeUndefined();
    expect(formatLiveStatusText(poll1[1], t0 + 5_000)).toBe("Halftime");

    // Consecutive poll with identical clock freezes clock (timeout / review / stoppage)
    const poll2Stopped = reconcileLiveClocks(poll1, parseEspnScoreboard("cfb", cfbJson, t0 + 10_000), t0 + 10_000);
    expect(poll2Stopped[0].clock?.running).toBe(false);
    expect(formatLiveStatusText(poll2Stopped[0], t0 + 18_000)).toBe("4:37 · 2nd");

    // Next poll with moved clock resumes real-time ticking
    const movedJson = cfbJson.replace('"clock":277', '"clock":262').replace("4:37 - 2nd", "4:22 - 2nd");
    const poll3Resumed = reconcileLiveClocks(poll2Stopped, parseEspnScoreboard("cfb", movedJson, t0 + 20_000), t0 + 20_000);
    expect(poll3Resumed[0].clock?.running).toBe(true);
    expect(formatLiveStatusText(poll3Resumed[0], t0 + 24_000)).toBe("4:18 · 2nd");

    // Floor at 0:00 when clock reaches zero
    const nearZeroJson = cfbJson.replace('"clock":277', '"clock":3').replace("4:37 - 2nd", "0:03 - 2nd");
    const nearZero = parseEspnScoreboard("cfb", nearZeroJson, t0);
    expect(formatLiveStatusText(nearZero[0], t0 + 10_000)).toBe("0:00 · 2nd");

    // Soccer counts up and leaves stoppage time untouched
    const eplJson = JSON.stringify({
      events: [
        {
          id: "9100",
          date: "2026-12-21T20:00:00Z",
          shortName: "ARS @ LIV",
          competitions: [
            {
              status: { clock: 2575, displayClock: "42'", period: 1, type: { state: "in", shortDetail: "42'" } },
              competitors: [
                { homeAway: "away", score: "1", team: { abbreviation: "ARS", shortDisplayName: "Arsenal" } },
                { homeAway: "home", score: "1", team: { abbreviation: "LIV", shortDisplayName: "Liverpool" } },
              ],
            },
          ],
        },
        {
          id: "9101",
          date: "2026-12-21T20:00:00Z",
          shortName: "MCI @ CHE",
          competitions: [
            {
              status: { clock: 5520, displayClock: "90'+2'", period: 2, type: { state: "in", shortDetail: "90'+2'" } },
              competitors: [
                { homeAway: "away", score: "2", team: { abbreviation: "MCI", shortDisplayName: "Man City" } },
                { homeAway: "home", score: "2", team: { abbreviation: "CHE", shortDisplayName: "Chelsea" } },
              ],
            },
          ],
        },
      ],
    });
    const epl = parseEspnScoreboard("epl", eplJson, t0);
    expect(formatLiveStatusText(epl[0], t0)).toBe("42'");
    expect(formatLiveStatusText(epl[0], t0 + 6_000)).toBe("43'");
    expect(epl[1].clock).toBeUndefined();
    expect(formatLiveStatusText(epl[1], t0 + 10_000)).toBe("90'+2'");
  });

  test("detects favorite-team kickoff and final transitions without duplicate noise", () => {
    const pre = parseEspnScoreboard("nba", SAMPLE_NBA_JSON)[1];
    const live: GameSummary = { ...pre, phase: "live", statusText: "Q1 11:40" };
    const post: GameSummary = {
      ...live,
      phase: "post",
      statusText: "Final",
      away: live.away ? { ...live.away, score: "112" } : null,
      home: live.home ? { ...live.home, score: "105" } : null,
    };

    const kickoff = detectScoreNotifications([pre], [live], [teamKey("nba", "BOS")]);
    expect(kickoff).toHaveLength(1);
    expect(kickoff[0].title).toBe("NBA Live Now");

    const samePhase = detectScoreNotifications([live], [live], [teamKey("nba", "BOS")]);
    expect(samePhase).toEqual([]);

    const finalAlert = detectScoreNotifications([live], [post], [teamKey("nba", "BOS")]);
    expect(finalAlert).toHaveLength(1);
    expect(finalAlert[0].title).toBe("NBA Final");
    expect(finalAlert[0].body).toContain("112");
  });

  test("sanitizes onboarding preferences and collects unique live teams", () => {
    const clean = sanitizePrefs({
      onboarded: true,
      placement: "dock",
      footerCorner: "far-right",
      leagues: ["nba", "invalid-league", "nba", "f1"],
      favoriteTeams: ["nba:DEN", 123],
      pinnedGameIds: ["nba:4017001"],
      autoPinFavorites: false,
      notifyFavorites: true,
    });
    expect(clean.onboarded).toBe(true);
    expect(clean.placement).toBe("dock");
    expect(clean.footerCorner).toBe("far-right");
    expect(clean.leagues).toEqual(["nba", "f1"]);
    expect(clean.favoriteTeams).toEqual(["nba:DEN"]);
    expect(clean.autoPinFavorites).toBe(false);
    expect(clean.notifyFavorites).toBe(true);

    const teams = collectLiveTeams(parseEspnScoreboard("nba", SAMPLE_NBA_JSON));
    expect(teams.map((t) => t.abbr)).toEqual(["DEN", "LAL", "BOS", "NY"]);
  });

  test("parses full ESPN team directory and filters by name, city, or abbreviation", () => {
    const raw = JSON.stringify({
      sports: [
        {
          leagues: [
            {
              teams: [
                { team: { abbreviation: "MIA", shortDisplayName: "Dolphins", displayName: "Miami Dolphins" } },
                { team: { abbreviation: "ARI", shortDisplayName: "Cardinals", displayName: "Arizona Cardinals" } },
                { team: { abbreviation: "JAX", shortDisplayName: "Jaguars", displayName: "Jacksonville Jaguars" } },
              ],
            },
          ],
        },
      ],
    });
    expect(teamsUrl("nfl")).toBe(
      "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=500",
    );
    const parsed = parseEspnTeams("nfl", raw);
    expect(parsed.map((t) => t.abbr)).toEqual(["ARI", "MIA", "JAX"]);

    const byCity = filterTeams(parsed, "miami", new Set());
    expect(byCity.map((t) => t.abbr)).toEqual(["MIA"]);

    const byAbbr = filterTeams(parsed, "jax", new Set());
    expect(byAbbr.map((t) => t.abbr)).toEqual(["JAX"]);

    const starredFirst = filterTeams(parsed, "", new Set([teamKey("nfl", "JAX")]));
    expect(starredFirst[0].abbr).toBe("JAX");
  });

  test("auto-pins starred teams across alias abbreviations and respects session dismiss", () => {
    const games = parseEspnScoreboard("nba", SAMPLE_NBA_JSON);
    const wshGame: GameSummary = {
      ...games[0],
      id: "nfl:999",
      league: "nfl",
      leagueLabel: "NFL",
      phase: "live",
      away: { abbr: "WAS", name: "Commanders", score: "17", record: "9-5", winner: false },
      home: { abbr: "PHI", name: "Eagles", score: "14", record: "11-3", winner: false },
    };
    const prefs: SportsPrefs = {
      ...DEFAULT_PREFS,
      onboarded: true,
      favoriteTeams: [teamKey("nfl", "WSH")],
      pinnedGameIds: [],
      autoPinFavorites: true,
    };
    expect(selectActiveLiveCardGames([wshGame], prefs).map((g) => g.id)).toEqual(["nfl:999"]);
    expect(
      selectActiveLiveCardGames([wshGame], prefs, new Set(["nfl:999"])).map((g) => g.id),
    ).toEqual([]);
    expect(
      selectActiveLiveCardGames([wshGame], { ...prefs, placement: "icon-only" }),
    ).toEqual([]);
  });

  test("handles numeric/object scores, partial homeAway, postponed status, and malformed payloads", () => {
    const edgeJson = JSON.stringify({
      events: [
        null,
        {
          id: "5001",
          date: "2026-12-21T20:00:00Z",
          shortName: "DEN @ SEA",
          links: [
            { href: "https://www.espn.com/video/123", rel: ["video"] },
            { href: "https://www.espn.com/nfl/game/_/gameId/5001", rel: ["summary"] },
          ],
          competitions: [
            {
              status: { type: { state: "in", shortDetail: "OT · 4:10" } },
              competitors: [
                { homeAway: "away", score: 24, team: { abbreviation: "DEN", shortDisplayName: "Broncos" } },
                { score: { displayValue: "21" }, team: { abbreviation: "SEA", shortDisplayName: "Seahawks" } },
              ],
            },
          ],
        },
        {
          id: "5002",
          date: "2026-12-21T21:00:00Z",
          shortName: "CHI @ GB",
          competitions: [
            {
              status: { type: { state: "pre", name: "STATUS_POSTPONED", shortDetail: "Postponed" } },
              competitors: [
                { homeAway: "home", team: { abbreviation: "GB", shortDisplayName: "Packers" } },
                { homeAway: "away", team: { abbreviation: "CHI", shortDisplayName: "Bears" } },
              ],
            },
          ],
        },
      ],
    });
    const res = parseEspnScoreboardStrict("nfl", edgeJson);
    expect(res.ok).toBe(true);
    expect(res.games).toHaveLength(2);
    expect(res.games[0].away?.abbr).toBe("DEN");
    expect(res.games[0].away?.score).toBe("24");
    expect(res.games[0].home?.abbr).toBe("SEA");
    expect(res.games[0].home?.score).toBe("21");
    expect(res.games[0].url).toBe("https://www.espn.com/nfl/game/_/gameId/5001");
    expect(res.games[1].statusText).toBe("Postponed");

    expect(parseEspnScoreboardStrict("nfl", "null").ok).toBe(false);
    expect(parseEspnScoreboardStrict("nfl", JSON.stringify({ events: "bad" })).ok).toBe(false);
  });

  test("rejects inherited prototype keys and string booleans in preferences", () => {
    expect(isValidLeagueId("toString")).toBe(false);
    expect(isValidLeagueId("__proto__")).toBe(false);
    const cleaned = sanitizePrefs({
      onboarded: "false",
      leagues: ["toString", "nba"],
      favoriteTeams: ["nfl:was", "nfl:WSH", "bad-key"],
    });
    expect(cleaned.onboarded).toBe(false);
    expect(cleaned.leagues).toEqual(["nba"]);
    expect(cleaned.favoriteTeams).toEqual(["nfl:WSH"]);
  });

  test("AST guard: no <div> contains mixed primitive text + expression children (GPUI vertical-stack trap)", () => {
    const srcDir = resolve(import.meta.dir, "../plugins/live-sports-scores/src");
    const tsxFiles = readdirSync(srcDir).filter((f) => f.endsWith(".tsx"));
    const violations: string[] = [];

    for (const file of tsxFiles) {
      const fullPath = join(srcDir, file);
      const source = ts.createSourceFile(
        fullPath,
        readFileSync(fullPath, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const visit = (node: ts.Node): void => {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "div") {
          const nonEmptyText = node.children.filter(
            (c) => ts.isJsxText(c) && c.getText(source).trim().length > 0,
          );
          const exprs = node.children.filter((c) => ts.isJsxExpression(c) && c.expression);
          if (nonEmptyText.length > 0 && exprs.length > 0) {
            const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
            violations.push(`${file}:${line + 1}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }

    expect(violations).toEqual([]);
  });

  test("swipe gestures & clamped pager step predictably with inertia cooldown", () => {
    expect(stepClampedIndex(0, 2, -1)).toBe(0);
    expect(stepClampedIndex(0, 2, 1)).toBe(1);
    expect(stepClampedIndex(1, 2, 1)).toBe(1);
    expect(stepClampedIndex(1, 2, -1)).toBe(0);

    const swipe = createSwipeState();
    expect(consumeWheelSwipe(swipe, { dx: 0, dy: 40, unit: "pixels" }, 1000)).toBe(0);
    expect(consumeWheelSwipe(swipe, { dx: -15, dy: 2, unit: "pixels" }, 1020)).toBe(0);
    expect(consumeWheelSwipe(swipe, { dx: -16, dy: 1, unit: "pixels" }, 1040)).toBe(1);
    // Same-direction inertia during cooldown is ignored
    expect(consumeWheelSwipe(swipe, { dx: -40, dy: 0, unit: "pixels" }, 1150)).toBe(0);
    // Opposite-direction swipe back works quickly without waiting for full same-dir cooldown
    expect(consumeWheelSwipe(swipe, { dx: 1, dy: 0, unit: "lines" }, 1250)).toBe(-1);

    beginDragSwipe(swipe, { x: 180, y: 20 });
    expect(endDragSwipe(swipe, { x: 140, y: 24 }, 2000)).toBe(1);
    expect(shouldSuppressClick(swipe, 2100)).toBe(true);
    expect(shouldSuppressClick(swipe, 2300)).toBe(false);

    beginDragSwipe(swipe, { x: 100, y: 20 });
    expect(endDragSwipe(swipe, { x: 105, y: 60 }, 2400)).toBe(0);

    // Rubber-band physics: damped at boundary, freer when neighbor exists
    expect(Math.abs(rubberBandOffset(-40, false))).toBeLessThanOrEqual(10);
    expect(Math.abs(rubberBandOffset(-40, true))).toBeGreaterThan(
      Math.abs(rubberBandOffset(-40, false)),
    );

    const edgeSwipe = createSwipeState();
    const preview = consumeWheelGesture(edgeSwipe, { dx: -14, dy: 0, unit: "pixels" }, 3000, false, true);
    expect(preview.dir).toBe(0);
    expect(preview.previewX).toBeLessThan(0);

    const bounced = consumeWheelGesture(
      createSwipeState(),
      { dx: -36, dy: 0, unit: "pixels" },
      3100,
      true,
      false,
    );
    expect(bounced.dir).toBe(0);
    expect(bounced.bounced).toBe(true);
    expect(bounced.previewX).toBeLessThan(0);

    beginDragSwipe(edgeSwipe, { x: 120, y: 20 });
    expect(moveDragSwipe(edgeSwipe, { x: 96, y: 21 }, true, true)).toBeLessThan(0);

    // Same-direction momentum tail is suppressed while immediate reverse swipe back works
    const tailSwipe = createSwipeState();
    expect(consumeWheelGesture(tailSwipe, { dx: -32, dy: 0, unit: "pixels" }, 4000, true, true).dir).toBe(1);
    expect(consumeWheelGesture(tailSwipe, { dx: -12, dy: 0, unit: "pixels" }, 4300, true, true).previewX).toBe(0);
    expect(consumeWheelGesture(tailSwipe, { dx: -10, dy: 0, unit: "pixels" }, 4370, true, true).previewX).toBe(0);
    // Reverse swipe back works immediately after 160ms guard even while cursor stays on card
    expect(consumeWheelGesture(tailSwipe, { dx: 30, dy: 0, unit: "pixels" }, 4420, true, true).dir).toBe(-1);

    expect(extractHoverBool(true)).toBe(true);
    expect(extractHoverBool({ hovered: true })).toBe(true);
    expect(extractHoverBool(false)).toBe(false);
  });

  test("parses live situation, possession, team hex color, date slates, and score increases", () => {
    const fixedNow = new Date(2026, 11, 21, 14, 0, 0).getTime();
    expect(formatEspnDateParam("today", fixedNow)).toBeNull();
    expect(formatEspnDateParam("yesterday", fixedNow)).toBe("20261220");
    expect(formatEspnDateParam("tomorrow", fixedNow)).toBe("20261222");
    expect(scoreboardUrl("nfl", "yesterday", fixedNow)).toContain("?dates=20261220");
    expect(normalizeHexColor("E31837")).toBe("#e31837");
    expect(normalizeHexColor("#002244")).toBe("#002244");
    expect(normalizeHexColor("not-hex")).toBeNull();

    const sitJson = JSON.stringify({
      events: [
        {
          id: "8801",
          date: "2026-12-21T20:00:00Z",
          shortName: "NE @ KC",
          competitions: [
            {
              status: { type: { state: "in", shortDetail: "4:12 - 3rd" } },
              situation: {
                possession: "12",
                isRedZone: true,
                shortDownDistanceText: "2nd & 4 at NE 14",
                lastPlay: { text: "P. Mahomes pass short right to T. Kelce for 9 yards." },
              },
              competitors: [
                {
                  id: "12",
                  homeAway: "home",
                  score: "21",
                  team: { id: "12", abbreviation: "KC", shortDisplayName: "Chiefs", color: "e31837" },
                },
                {
                  id: "17",
                  homeAway: "away",
                  score: "14",
                  team: { id: "17", abbreviation: "NE", shortDisplayName: "Patriots", color: "002244" },
                },
              ],
            },
          ],
        },
      ],
    });
    const parsed = parseEspnScoreboard("nfl", sitJson);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].home?.color).toBe("#e31837");
    expect(parsed[0].home?.hasPossession).toBe(true);
    expect(parsed[0].away?.hasPossession).toBeUndefined();
    expect(parsed[0].situation).toEqual({
      summary: "2nd & 4 at NE 14",
      lastPlay: "P. Mahomes pass short right to T. Kelce for 9 yards.",
      isRedZone: true,
    });

    const scored = [
      {
        ...parsed[0],
        home: parsed[0].home ? { ...parsed[0].home, score: "28" } : null,
      },
    ];
    expect(detectScoreIncreases(parsed, scored)).toEqual(["nfl:8801:home"]);
    expect(detectScoreIncreases(scored, scored)).toEqual([]);
  });

  test("parses game venue, city, international location, and neutral-site hosting flag", () => {
    const venueJson = JSON.stringify({
      events: [
        {
          id: "9201",
          date: "2026-12-21T20:00:00Z",
          shortName: "NE @ KC",
          competitions: [
            {
              neutralSite: false,
              venue: {
                fullName: "Arrowhead Stadium",
                address: { city: "Kansas City", state: "MO", country: "USA" },
              },
              status: { type: { state: "pre", shortDetail: "8:15 PM EST" } },
              competitors: [
                { homeAway: "home", team: { abbreviation: "KC", shortDisplayName: "Chiefs" } },
                { homeAway: "away", team: { abbreviation: "NE", shortDisplayName: "Patriots" } },
              ],
            },
          ],
        },
        {
          id: "9202",
          date: "2026-12-21T20:00:00Z",
          shortName: "WMU VS TXST",
          competitions: [
            {
              neutralSite: true,
              venue: {
                fullName: "Albertsons Stadium",
                address: { city: "Boise", state: "ID", country: "USA" },
              },
              status: { type: { state: "in", shortDetail: "4:37 - 2nd" } },
              competitors: [
                { homeAway: "home", team: { abbreviation: "TXST", shortDisplayName: "Texas St" } },
                { homeAway: "away", team: { abbreviation: "WMU", shortDisplayName: "W Michigan" } },
              ],
            },
          ],
        },
      ],
    });
    const games = parseEspnScoreboard("nfl", venueJson);
    expect(games[0].venue).toEqual({
      name: "Arrowhead Stadium",
      city: "Kansas City",
      location: "Kansas City, MO",
      neutralSite: false,
    });
    expect(formatVenueLabel(games[0].venue)).toBe("Arrowhead Stadium · Kansas City, MO");
    expect(games[1].venue).toEqual({
      name: "Albertsons Stadium",
      city: "Boise",
      location: "Boise, ID",
      neutralSite: true,
    });
    expect(formatVenueLabel(games[1].venue)).toBe("Albertsons Stadium · Boise, ID");

    const eplVenueJson = JSON.stringify({
      events: [
        {
          id: "9203",
          date: "2026-12-21T20:00:00Z",
          shortName: "AVL @ CHE",
          competitions: [
            {
              venue: {
                fullName: "Stamford Bridge",
                address: { city: "London", country: "England" },
              },
              status: { type: { state: "pre", shortDetail: "3:00 PM" } },
              competitors: [
                { homeAway: "home", team: { abbreviation: "CHE", shortDisplayName: "Chelsea" } },
                { homeAway: "away", team: { abbreviation: "AVL", shortDisplayName: "Aston Villa" } },
              ],
            },
          ],
        },
      ],
    });
    const epl = parseEspnScoreboard("epl", eplVenueJson);
    expect(epl[0].venue?.location).toBe("London, England");
    expect(epl[0].venue?.city).toBe("London");
    expect(formatVenueLabel(epl[0].venue)).toBe("Stamford Bridge · London, England");
  });

  test("fastStringFingerprint, selectDueLeagues, and freezeLeagueClocks avoid redundant work", () => {
    const bodyA = '{"events":[{"id":"1","score":"14"}]}';
    const bodyB = '{"events":[{"id":"1","score":"21"}]}';
    expect(fastStringFingerprint(bodyA)).toBe(fastStringFingerprint(bodyA));
    expect(fastStringFingerprint(bodyA)).not.toBe(fastStringFingerprint(bodyB));

    const now = 1_000_000;
    const due = selectDueLeagues(
      ["nfl", "cfb", "nba", "epl"],
      { nfl: now + 60_000, cfb: now - 1_000, epl: now + 300_000 },
      now,
    );
    expect(due).toEqual(["cfb", "nba"]);
    expect(selectDueLeagues(["nfl", "cfb"], { nfl: now + 60_000, cfb: now + 60_000 }, now, true)).toEqual([
      "nfl",
      "cfb",
    ]);

    const liveGames = parseEspnScoreboard("nba", SAMPLE_NBA_JSON, now);
    expect(liveGames[0].clock?.running).toBe(true);
    const frozen1 = freezeLeagueClocks(liveGames, now + 10_000);
    expect(frozen1.changed).toBe(true);
    expect(frozen1.games[0].clock?.running).toBe(false);
    // Second freeze on already-stopped games is a zero-allocation no-op
    const frozen2 = freezeLeagueClocks(frozen1.games, now + 20_000);
    expect(frozen2.changed).toBe(false);
    expect(frozen2.games).toBe(frozen1.games);
  });

  test("auto-dismisses finished manual and favorite score cards after configured minutes", () => {
    expect(DEFAULT_PREFS.autoDismissFinalMins).toBe(5);
    expect(sanitizePrefs({ autoDismissFinalMins: 10 }).autoDismissFinalMins).toBe(10);
    expect(sanitizePrefs({ autoDismissFinalMins: 0 }).autoDismissFinalMins).toBe(0);
    expect(sanitizePrefs({ autoDismissFinalMins: 999 }).autoDismissFinalMins).toBe(5);

    const t0 = 2_000_000;
    const base = parseEspnScoreboard("nba", SAMPLE_NBA_JSON, t0)[0];
    const finished: GameSummary = { ...base, phase: "post", statusText: "Final" };
    const finalMap = syncFinalTimestamps([finished], new Map(), t0);
    expect(finalMap.get(finished.id)).toBe(t0);
    // Preserves initial final timestamp on subsequent polls
    const finalMapLater = syncFinalTimestamps([finished], finalMap, t0 + 120_000);
    expect(finalMapLater.get(finished.id)).toBe(t0);

    const prefs: SportsPrefs = {
      ...DEFAULT_PREFS,
      onboarded: true,
      favoriteTeams: [teamKey("nba", "DEN")],
      pinnedGameIds: [],
      autoPinFavorites: true,
      autoDismissFinalMins: 5,
    };
    const seenLive = new Set([finished.id]);

    // Favorite game that just finished stays on card during 5-minute grace window
    expect(
      selectActiveLiveCardGames([finished], prefs, new Set(), {
        seenLiveIds: seenLive,
        finalSeenAt: finalMap,
        nowMs: t0 + 4 * 60_000,
      }).map((g) => g.id),
    ).toEqual([finished.id]);
    expect(nextFinalDismissDelayMs([finished], finalMap, 5, t0 + 4 * 60_000)).toBe(60_000);

    // At 5 minutes elapsed, auto-dismisses favorite & manual pins
    expect(
      selectActiveLiveCardGames([finished], prefs, new Set(), {
        seenLiveIds: seenLive,
        finalSeenAt: finalMap,
        nowMs: t0 + 5 * 60_000,
      }),
    ).toEqual([]);
    expect(
      selectActiveLiveCardGames([finished], { ...prefs, pinnedGameIds: [finished.id] }, new Set(), {
        finalSeenAt: finalMap,
        nowMs: t0 + 5 * 60_000,
      }),
    ).toEqual([]);
    expect(findExpiredFinalGameIds([finished], finalMap, 5, t0 + 5 * 60_000).has(finished.id)).toBe(true);

    // When disabled (0 = Off), finished manual pin never expires
    expect(
      selectActiveLiveCardGames(
        [finished],
        { ...prefs, pinnedGameIds: [finished.id], autoDismissFinalMins: 0 },
        new Set(),
        { finalSeenAt: finalMap, nowMs: t0 + 60 * 60_000 },
      ).map((g) => g.id),
    ).toEqual([finished.id]);
    expect(nextFinalDismissDelayMs([finished], finalMap, 0, t0)).toBeNull();
  });
});
