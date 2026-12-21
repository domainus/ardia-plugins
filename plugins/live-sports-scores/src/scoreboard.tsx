import { Icon } from "ardia/widgets";
import { buildFavoriteSet, isFavoriteGame } from "./espn";
import { LEAGUE_BY_ID, teamKey } from "./leagues";
import type { GamePhase, GameSummary, LeagueId } from "./leagues";
import type { StoreSnapshot } from "./store";

export interface ScoreboardBodyProps {
  snap: StoreSnapshot;
  onSelectLeague: (league: LeagueId | "all") => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: (url: string | null) => void;
  onRefresh: () => void;
  onOpenSetup: () => void;
  onClose: () => void;
}

function LeagueFilterBar(props: {
  leagues: readonly LeagueId[];
  selected: LeagueId | "all";
  liveLeagues: ReadonlySet<LeagueId>;
  onSelect: (league: LeagueId | "all") => void;
}) {
  const items: Array<{ id: LeagueId | "all"; label: string; hasLive: boolean }> = [
    { id: "all", label: "All", hasLive: props.liveLeagues.size > 0 },
    ...props.leagues.map((id) => ({
      id,
      label: LEAGUE_BY_ID[id].label,
      hasLive: props.liveLeagues.has(id),
    })),
  ];

  return (
    <div class="flex flex-row items-center gap-1.5 px-3.5 py-2 overflow-x-scroll">
      {items.map((item) => {
        const active = props.selected === item.id;
        return (
          <div
            key={item.id}
            class={
              active
                ? "flex flex-row items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-surface-hover border border-accent text-[11px] font-semibold text-foreground whitespace-nowrap shrink-0 cursor-pointer"
                : "flex flex-row items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-surface border border-border text-[11px] text-muted hover:bg-surface-hover whitespace-nowrap shrink-0 cursor-pointer"
            }
            onClick={() => props.onSelect(item.id)}
          >
            {item.hasLive ? <div class="size-[5px] rounded-full bg-danger shrink-0" /> : null}
            <div class="whitespace-nowrap shrink-0">{item.label}</div>
          </div>
        );
      })}
    </div>
  );
}

function TeamScoreLine(props: {
  abbr: string;
  name: string;
  logoData: string | null;
  score: string;
  record: string;
  showScore: boolean;
  highlight: boolean;
  starred: boolean;
  clickable: boolean;
  onToggleStar: () => void;
  onOpenGame: () => void;
}) {
  const scoreClass = props.highlight
    ? "text-xs font-bold text-foreground whitespace-nowrap shrink-0"
    : "text-xs font-medium text-muted whitespace-nowrap shrink-0";
  const nameClass = props.highlight
    ? "text-xs font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
    : "text-xs font-medium text-foreground opacity-90 text-ellipsis whitespace-nowrap overflow-hidden min-w-0";

  return (
    <div class="flex flex-row items-center justify-between gap-2">
      <div class="flex flex-row items-center gap-1.5 min-w-0 flex-1">
        <div
          class="flex flex-row items-center justify-center size-5 rounded-[5px] hover:bg-surface-hover cursor-pointer shrink-0 opacity-80 hover:opacity-100"
          onClick={props.onToggleStar}
        >
          <Icon
            name={props.starred ? "star.fill" : "star"}
            size={10}
            color={props.starred ? "warning" : "muted"}
          />
        </div>
        <div
          class={
            props.clickable
              ? "flex flex-row items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
              : "flex flex-row items-center gap-1.5 min-w-0 flex-1"
          }
          onClick={props.clickable ? props.onOpenGame : undefined}
        >
          {props.logoData ? (
            <img src={props.logoData} class="size-4 shrink-0" />
          ) : (
            <div class="size-4 rounded-full bg-surface-hover border border-border shrink-0" />
          )}
          <div class="w-[40px] text-[11px] font-semibold text-muted whitespace-nowrap shrink-0">
            {props.abbr}
          </div>
          <div class={nameClass}>{props.name}</div>
          {props.record ? (
            <div class="text-[10px] text-muted whitespace-nowrap shrink-0">
              {props.record}
            </div>
          ) : null}
        </div>
      </div>
      {props.showScore ? <div class={scoreClass}>{props.score}</div> : null}
    </div>
  );
}

function GameCardHeader(props: {
  game: GameSummary;
  showPin: boolean;
  pinned: boolean;
  onTogglePin: () => void;
  onOpenGame: () => void;
}) {
  const { game } = props;
  const isLive = game.phase === "live";
  return (
    <div class="flex flex-row items-center justify-between gap-2">
      <div class="flex flex-row items-center gap-1.5 min-w-0 flex-1">
        {isLive ? <div class="size-[5px] rounded-full bg-danger shrink-0" /> : null}
        <div class="text-[10px] font-semibold text-muted whitespace-nowrap shrink-0">
          {game.leagueLabel}
        </div>
        <div
          class={
            isLive
              ? "text-[11px] font-semibold text-danger text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
              : "text-[11px] text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
          }
        >
          {game.statusText}
        </div>
        {game.broadcast ? (
          <div class="max-w-[72px] px-1.5 py-0.5 rounded-[4px] bg-surface-hover border border-border text-[9px] font-medium text-muted text-ellipsis whitespace-nowrap overflow-hidden shrink-0">
            {game.broadcast}
          </div>
        ) : null}
      </div>

      <div class="flex flex-row items-center gap-0.5 shrink-0">
        {props.showPin ? (
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer shrink-0"
            onClick={props.onTogglePin}
          >
            <Icon
              name={props.pinned ? "pin.fill" : "pin"}
              size={11}
              color={props.pinned ? "accent" : "muted"}
            />
          </div>
        ) : null}
        {game.url ? (
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer shrink-0"
            onClick={props.onOpenGame}
          >
            <Icon name="arrow.up.forward.square" size={11} color="muted" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function isTeamHighlighted(
  phase: GamePhase,
  myScore: number,
  otherScore: number,
  winner: boolean,
): boolean {
  if (phase === "pre") return false;
  if (phase === "post") return winner || myScore > otherScore;
  return myScore > otherScore;
}

function GameCardBody(props: {
  game: GameSummary;
  logoCache: Record<string, string>;
  favoriteSet: ReadonlySet<string>;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: () => void;
}) {
  const { game, logoCache } = props;
  const clickable = Boolean(game.url);

  if (game.kind !== "team" || !game.away || !game.home) {
    return (
      <div
        class={clickable ? "flex flex-col gap-0.5 cursor-pointer" : "flex flex-col gap-0.5"}
        onClick={clickable ? props.onOpenGame : undefined}
      >
        <div class="text-xs font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
          {game.shortName}
        </div>
        {game.eventLines.map((line, idx) => (
          <div
            key={idx}
            class="text-[11px] text-muted text-ellipsis whitespace-nowrap overflow-hidden"
          >
            {line}
          </div>
        ))}
      </div>
    );
  }

  const showScore = game.phase !== "pre";
  const awayNum = Number(game.away.score);
  const homeNum = Number(game.home.score);
  const awayKey = teamKey(game.league, game.away.abbr);
  const homeKey = teamKey(game.league, game.home.abbr);
  const awayLogo = game.away.logo ? (logoCache[game.away.logo] ?? null) : null;
  const homeLogo = game.home.logo ? (logoCache[game.home.logo] ?? null) : null;

  return (
    <div class="flex flex-col gap-1">
      <TeamScoreLine
        abbr={game.away.abbr}
        name={game.away.name}
        logoData={awayLogo}
        score={game.away.score}
        record={game.away.record}
        showScore={showScore}
        highlight={isTeamHighlighted(game.phase, awayNum, homeNum, game.away.winner)}
        starred={props.favoriteSet.has(awayKey)}
        clickable={clickable}
        onToggleStar={() => props.onToggleFavoriteTeam(awayKey)}
        onOpenGame={props.onOpenGame}
      />
      <TeamScoreLine
        abbr={game.home.abbr}
        name={game.home.name}
        logoData={homeLogo}
        score={game.home.score}
        record={game.home.record}
        showScore={showScore}
        highlight={isTeamHighlighted(game.phase, homeNum, awayNum, game.home.winner)}
        starred={props.favoriteSet.has(homeKey)}
        clickable={clickable}
        onToggleStar={() => props.onToggleFavoriteTeam(homeKey)}
        onOpenGame={props.onOpenGame}
      />
    </div>
  );
}

function GameCard(props: {
  game: GameSummary;
  logoCache: Record<string, string>;
  showPin: boolean;
  pinned: boolean;
  favorite: boolean;
  favoriteSet: ReadonlySet<string>;
  onTogglePin: () => void;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: () => void;
}) {
  const cardBorder = props.favorite ? "border-accent" : "border-border";
  return (
    <div
      class={`flex flex-col gap-2 px-3 py-2.5 rounded-[10px] bg-surface border ${cardBorder} hover:bg-surface-hover`}
    >
      <GameCardHeader
        game={props.game}
        showPin={props.showPin}
        pinned={props.pinned}
        onTogglePin={props.onTogglePin}
        onOpenGame={props.onOpenGame}
      />
      <div class="h-[1px] w-full bg-border opacity-50" />
      <GameCardBody
        game={props.game}
        logoCache={props.logoCache}
        favoriteSet={props.favoriteSet}
        onToggleFavoriteTeam={props.onToggleFavoriteTeam}
        onOpenGame={props.onOpenGame}
      />
    </div>
  );
}

function PhaseGroup(props: {
  title: string;
  phase: GamePhase;
  games: readonly GameSummary[];
  logoCache: Record<string, string>;
  showPin: boolean;
  pinnedSet: ReadonlySet<string>;
  favoriteSet: ReadonlySet<string>;
  onTogglePin: (id: string) => void;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: (url: string | null) => void;
}) {
  if (props.games.length === 0) return null;
  return (
    <div class="flex flex-col gap-2">
      <div class="flex flex-row items-center justify-between px-0.5">
        <div
          class={
            props.phase === "live"
              ? "text-[10px] font-semibold text-danger whitespace-nowrap"
              : "text-[10px] font-semibold text-muted whitespace-nowrap"
          }
        >
          {props.title}
        </div>
        <div class="text-[10px] text-muted whitespace-nowrap shrink-0">
          {`${props.games.length}`}
        </div>
      </div>
      {props.games.map((game) => (
        <GameCard
          key={game.id}
          game={game}
          logoCache={props.logoCache}
          showPin={props.showPin}
          pinned={props.pinnedSet.has(game.id)}
          favorite={isFavoriteGame(game, props.favoriteSet)}
          favoriteSet={props.favoriteSet}
          onTogglePin={() => props.onTogglePin(game.id)}
          onToggleFavoriteTeam={props.onToggleFavoriteTeam}
          onOpenGame={() => props.onOpenGame(game.url)}
        />
      ))}
    </div>
  );
}

function EmptyOrErrorBanner(props: {
  error: string | null;
  loading: boolean;
  hasGames: boolean;
  onRefresh: () => void;
}) {
  if (props.hasGames) {
    if (!props.error) return null;
    return (
      <div class="flex flex-row items-center justify-between gap-2 px-3 py-2 rounded-[9px] bg-surface-hover border border-warning">
        <div class="text-[11px] text-warning min-w-0">{props.error}</div>
        <div
          class="px-2 py-0.5 rounded-[5px] bg-surface border border-border text-[10px] font-medium text-foreground whitespace-nowrap shrink-0 cursor-pointer hover:bg-surface-hover"
          onClick={props.onRefresh}
        >
          Retry
        </div>
      </div>
    );
  }
  if (props.error) {
    return (
      <div class="flex flex-col items-center gap-2 px-3 py-6 rounded-[10px] bg-surface-hover border border-danger">
        <div class="text-xs text-danger text-center">{props.error}</div>
        <div
          class="px-3 py-1 rounded-[7px] bg-surface border border-border text-[11px] font-medium text-foreground cursor-pointer hover:bg-surface-hover"
          onClick={props.onRefresh}
        >
          Retry
        </div>
      </div>
    );
  }
  return (
    <div class="px-3 py-6 text-center text-xs text-muted">
      {props.loading ? "Loading live scores…" : "No games scheduled right now."}
    </div>
  );
}

export function ScoreboardPanel(props: ScoreboardBodyProps) {
  const { snap } = props;
  const filtered =
    snap.selectedLeague === "all"
      ? snap.games
      : snap.games.filter((g) => g.league === snap.selectedLeague);

  const liveGames = filtered.filter((g) => g.phase === "live");
  const preGames = filtered.filter((g) => g.phase === "pre");
  const postGames = filtered.filter((g) => g.phase === "post");
  const liveLeagues = new Set(
    snap.games.filter((g) => g.phase === "live").map((g) => g.league),
  );
  const showPin = snap.prefs.placement !== "icon-only";
  const pinnedSet = new Set([
    ...snap.prefs.pinnedGameIds,
    ...snap.liveCardGames.map((g) => g.id),
  ]);
  const favoriteSet = buildFavoriteSet(snap.prefs.favoriteTeams);
  const totalLive = snap.games.filter((g) => g.phase === "live").length;

  return (
    <div class="flex flex-col size-full bg-surface overflow-hidden">
      <div class="flex flex-row items-center justify-between gap-2 px-4 py-3">
        <div class="flex flex-row items-center gap-2 min-w-0">
          <Icon name="sportscourt.fill" size={15} color="foreground" />
          <div class="text-sm font-semibold text-foreground whitespace-nowrap shrink-0">
            Live Sports
          </div>
          {totalLive > 0 ? (
            <div class="flex flex-row items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-surface-hover border border-border shrink-0">
              <div class="size-[5px] rounded-full bg-danger shrink-0" />
              <div class="text-[10px] font-semibold text-danger whitespace-nowrap shrink-0">
                {`${totalLive} LIVE`}
              </div>
            </div>
          ) : null}
        </div>

        <div class="flex flex-row items-center gap-1 shrink-0">
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100 shrink-0"
            onClick={props.onRefresh}
          >
            <Icon name="arrow.clockwise" size={12} color="foreground" />
          </div>
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100 shrink-0"
            onClick={props.onOpenSetup}
          >
            <Icon name="gearshape" size={12} color="foreground" />
          </div>
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100 shrink-0"
            onClick={props.onClose}
          >
            <Icon name="xmark" size={12} color="foreground" />
          </div>
        </div>
      </div>

      <div class="h-[1px] w-full bg-border" />

      <LeagueFilterBar
        leagues={snap.prefs.leagues}
        selected={snap.selectedLeague}
        liveLeagues={liveLeagues}
        onSelect={props.onSelectLeague}
      />

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-col gap-3 px-3.5 py-3 flex-1 overflow-y-scroll">
        <EmptyOrErrorBanner
          error={snap.error}
          loading={snap.loading}
          hasGames={filtered.length > 0}
          onRefresh={props.onRefresh}
        />

        {filtered.length > 0 ? (
          <div class="flex flex-col gap-3">
            <PhaseGroup
              title="LIVE NOW"
              phase="live"
              games={liveGames}
              logoCache={snap.logoCache}
              showPin={showPin}
              pinnedSet={pinnedSet}
              favoriteSet={favoriteSet}
              onTogglePin={props.onTogglePin}
              onToggleFavoriteTeam={props.onToggleFavoriteTeam}
              onOpenGame={props.onOpenGame}
            />
            <PhaseGroup
              title="UPCOMING"
              phase="pre"
              games={preGames}
              logoCache={snap.logoCache}
              showPin={showPin}
              pinnedSet={pinnedSet}
              favoriteSet={favoriteSet}
              onTogglePin={props.onTogglePin}
              onToggleFavoriteTeam={props.onToggleFavoriteTeam}
              onOpenGame={props.onOpenGame}
            />
            <PhaseGroup
              title="FINAL"
              phase="post"
              games={postGames}
              logoCache={snap.logoCache}
              showPin={showPin}
              pinnedSet={pinnedSet}
              favoriteSet={favoriteSet}
              onTogglePin={props.onTogglePin}
              onToggleFavoriteTeam={props.onToggleFavoriteTeam}
              onOpenGame={props.onOpenGame}
            />
          </div>
        ) : null}
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-row items-center justify-between gap-2 px-4 py-2">
        <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0">
          {snap.loading ? "Refreshing…" : snap.updatedAt}
        </div>
        <div class="text-[10px] text-muted whitespace-nowrap shrink-0">
          {showPin ? "Star to auto-pin · Pin for footer" : "Click game for Gamecast"}
        </div>
      </div>
    </div>
  );
}
