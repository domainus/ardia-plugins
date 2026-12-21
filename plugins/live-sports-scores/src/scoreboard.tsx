import { Animated, Icon } from "ardia/widgets";
import {
  buildFavoriteSet,
  formatLiveStatusText,
  formatVenueLabel,
  isFavoriteGame,
} from "./espn";
import { LEAGUE_BY_ID, teamKey } from "./leagues";
import type {
  DateSlate,
  GamePhase,
  GameSituation,
  GameSummary,
  GameVenue,
  LeagueFilter,
  LeagueId,
} from "./leagues";
import type { StoreSnapshot } from "./store";

export interface ScoreboardBodyProps {
  snap: StoreSnapshot;
  onSelectLeague: (league: LeagueFilter) => void;
  onSelectSlate: (slate: DateSlate) => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: (url: string | null) => void;
  onRefresh: () => void;
  onOpenSetup: () => void;
  onClose: () => void;
}

const SLATE_OPTIONS: ReadonlyArray<{ id: DateSlate; label: string }> = [
  { id: "yesterday", label: "Yesterday" },
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
];

function DateSlateBar(props: {
  selected: DateSlate;
  onSelect: (slate: DateSlate) => void;
}) {
  return (
    <div class="flex flex-row items-center gap-1 px-3.5 pt-2 pb-1">
      {SLATE_OPTIONS.map((opt) => {
        const active = props.selected === opt.id;
        return (
          <div
            key={opt.id}
            class={
              active
                ? "flex-1 flex flex-row items-center justify-center py-1 rounded-[6px] bg-surface-hover border border-border text-[10px] font-semibold text-foreground whitespace-nowrap cursor-pointer"
                : "flex-1 flex flex-row items-center justify-center py-1 rounded-[6px] text-[10px] font-medium text-muted hover:bg-surface-hover whitespace-nowrap cursor-pointer"
            }
            onClick={() => props.onSelect(opt.id)}
          >
            {opt.label}
          </div>
        );
      })}
    </div>
  );
}

function LeagueFilterBar(props: {
  leagues: readonly LeagueId[];
  selected: LeagueFilter;
  hasFavorites: boolean;
  starredHasLive: boolean;
  liveLeagues: ReadonlySet<LeagueId>;
  onSelect: (league: LeagueFilter) => void;
}) {
  const items: Array<{
    id: LeagueFilter;
    label: string;
    hasLive: boolean;
    star?: boolean;
  }> = [{ id: "all", label: "All", hasLive: props.liveLeagues.size > 0 }];
  if (props.hasFavorites) {
    items.push({
      id: "starred",
      label: "Starred",
      hasLive: props.starredHasLive,
      star: true,
    });
  }
  for (const id of props.leagues) {
    items.push({
      id,
      label: LEAGUE_BY_ID[id].label,
      hasLive: props.liveLeagues.has(id),
    });
  }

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
            {item.star ? (
              <Icon name="star.fill" size={9} color={active ? "warning" : "muted"} />
            ) : null}
            <div class="whitespace-nowrap shrink-0">{item.label}</div>
          </div>
        );
      })}
    </div>
  );
}

function TeamColorBar(props: { color: string | null; strong: boolean }) {
  if (!props.color) return <div class="w-[2px] h-[14px] shrink-0" />;
  return (
    <Animated
      width={2}
      height={14}
      radius={1}
      fill={props.color}
      opacity={props.strong ? 0.95 : 0.45}
      class="shrink-0"
    />
  );
}

function TeamLogoAvatar(props: { logoData: string | null }) {
  if (!props.logoData) {
    return <div class="size-4 rounded-full bg-surface-hover border border-border shrink-0" />;
  }
  return <img src={props.logoData} class="size-4 shrink-0" />;
}

function resolveDockScoreClass(flashing: boolean, highlight: boolean): string {
  if (flashing) return "text-xs font-bold text-success whitespace-nowrap shrink-0";
  if (highlight) return "text-xs font-bold text-foreground whitespace-nowrap shrink-0";
  return "text-xs font-medium text-muted whitespace-nowrap shrink-0";
}

function TeamScoreLine(props: {
  abbr: string;
  name: string;
  logoData: string | null;
  color: string | null;
  hasPossession: boolean;
  isRedZone: boolean;
  isHost?: boolean;
  score: string;
  scoreFlashing: boolean;
  record: string;
  showScore: boolean;
  highlight: boolean;
  starred: boolean;
  clickable: boolean;
  onToggleStar: () => void;
  onOpenGame: () => void;
}) {
  const nameClass = props.highlight
    ? "text-xs font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
    : "text-xs font-medium text-foreground opacity-90 text-ellipsis whitespace-nowrap overflow-hidden min-w-0";
  const possClass = props.isRedZone
    ? "size-[5px] rounded-full bg-danger shrink-0"
    : "size-[5px] rounded-full bg-warning shrink-0";
  const rowClass = props.clickable
    ? "flex flex-row items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
    : "flex flex-row items-center gap-1.5 min-w-0 flex-1";

  return (
    <div class="flex flex-row items-center justify-between gap-2">
      <div class="flex flex-row items-center gap-1.5 min-w-0 flex-1">
        <TeamColorBar color={props.color} strong={props.highlight || props.starred} />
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
        <div class={rowClass} onClick={props.clickable ? props.onOpenGame : undefined}>
          <TeamLogoAvatar logoData={props.logoData} />
          <div class="w-[40px] text-[11px] font-semibold text-muted whitespace-nowrap shrink-0">
            {props.abbr}
          </div>
          <div class={nameClass}>{props.name}</div>
          {props.hasPossession ? <div class={possClass} /> : null}
          {props.record ? (
            <div class="text-[10px] text-muted whitespace-nowrap shrink-0">{props.record}</div>
          ) : null}
          {props.isHost ? (
            <div class="flex flex-row items-center gap-0.5 px-1 py-[1px] rounded-[4px] bg-surface-hover border border-border shrink-0">
              <Icon name="house.fill" size={8} color="muted" />
              <div class="text-[8px] font-semibold text-muted whitespace-nowrap shrink-0">
                HOME
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {props.showScore ? (
        <div class={resolveDockScoreClass(props.scoreFlashing, props.highlight)}>
          {props.score}
        </div>
      ) : null}
    </div>
  );
}

function VenueStrip(props: { venue: GameVenue | null | undefined }) {
  const venue = props.venue;
  const label = formatVenueLabel(venue);
  if (!venue || (!label && !venue.neutralSite)) return null;
  return (
    <div class="flex flex-row items-center gap-1.5 pt-1 border-t border-border min-w-0">
      <Icon name="mappin.and.ellipse" size={9} color="muted" />
      {venue.neutralSite ? (
        <div class="px-1 py-[1px] rounded-[4px] bg-surface-hover border border-border text-[8px] font-semibold text-muted whitespace-nowrap shrink-0">
          NEUTRAL
        </div>
      ) : null}
      {label ? (
        <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0">
          {label}
        </div>
      ) : null}
    </div>
  );
}

function LiveSituationStrip(props: { situation: GameSituation | null | undefined }) {
  const sit = props.situation;
  if (!sit || (!sit.summary && !sit.lastPlay && !sit.isRedZone)) return null;
  return (
    <div class="flex flex-col gap-0.5 pt-1.5 border-t border-border">
      {sit.summary || sit.isRedZone ? (
        <div class="flex flex-row items-center gap-1.5 min-w-0">
          {sit.isRedZone ? (
            <div class="px-1.5 py-0.5 rounded-[4px] bg-surface-hover border border-danger text-[9px] font-semibold text-danger whitespace-nowrap shrink-0">
              RED ZONE
            </div>
          ) : null}
          {sit.summary ? (
            <div class="text-[10px] font-medium text-foreground opacity-90 text-ellipsis whitespace-nowrap overflow-hidden min-w-0">
              {sit.summary}
            </div>
          ) : null}
        </div>
      ) : null}
      {sit.lastPlay ? (
        <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
          {sit.lastPlay}
        </div>
      ) : null}
    </div>
  );
}

function GameCardHeader(props: {
  game: GameSummary;
  clockNowMs: number;
  showPin: boolean;
  pinned: boolean;
  onTogglePin: () => void;
  onOpenGame: () => void;
}) {
  const { game } = props;
  const isLive = game.phase === "live";
  const statusText = formatLiveStatusText(game, props.clockNowMs);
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
          {statusText}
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

function EventCardBody(props: {
  game: GameSummary;
  clickable: boolean;
  onOpenGame: () => void;
}) {
  return (
    <div
      class={props.clickable ? "flex flex-col gap-0.5 cursor-pointer" : "flex flex-col gap-0.5"}
      onClick={props.clickable ? props.onOpenGame : undefined}
    >
      <div class="text-xs font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
        {props.game.shortName}
      </div>
      {props.game.eventLines.map((line, idx) => (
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

function GameCardBody(props: {
  game: GameSummary;
  logoCache: Record<string, string>;
  scoreFlashes: Record<string, number>;
  favoriteSet: ReadonlySet<string>;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: () => void;
}) {
  const { game, logoCache, scoreFlashes } = props;
  const clickable = Boolean(game.url);

  if (game.kind !== "team" || !game.away || !game.home) {
    return (
      <EventCardBody game={game} clickable={clickable} onOpenGame={props.onOpenGame} />
    );
  }

  const showScore = game.phase !== "pre";
  const awayNum = Number(game.away.score);
  const homeNum = Number(game.home.score);
  const awayKey = teamKey(game.league, game.away.abbr);
  const homeKey = teamKey(game.league, game.home.abbr);
  const isRedZone = game.situation?.isRedZone === true;

  return (
    <div class="flex flex-col gap-1">
      <TeamScoreLine
        abbr={game.away.abbr}
        name={game.away.name}
        logoData={game.away.logo ? (logoCache[game.away.logo] ?? null) : null}
        color={game.away.color ?? null}
        hasPossession={game.away.hasPossession === true}
        isRedZone={isRedZone}
        score={game.away.score}
        scoreFlashing={Boolean(scoreFlashes[`${game.id}:away`])}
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
        logoData={game.home.logo ? (logoCache[game.home.logo] ?? null) : null}
        color={game.home.color ?? null}
        hasPossession={game.home.hasPossession === true}
        isRedZone={isRedZone}
        isHost={game.venue?.neutralSite !== true}
        score={game.home.score}
        scoreFlashing={Boolean(scoreFlashes[`${game.id}:home`])}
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
  clockNowMs: number;
  logoCache: Record<string, string>;
  scoreFlashes: Record<string, number>;
  showPin: boolean;
  pinned: boolean;
  favorite: boolean;
  favoriteSet: ReadonlySet<string>;
  onTogglePin: () => void;
  onToggleFavoriteTeam: (key: string) => void;
  onOpenGame: () => void;
}) {
  const isRedZone = props.game.phase === "live" && props.game.situation?.isRedZone === true;
  const cardBorder = isRedZone
    ? "border-danger"
    : props.favorite
      ? "border-accent"
      : "border-border";
  return (
    <div
      class={`flex flex-col gap-2 px-3 py-2.5 rounded-[10px] bg-surface border ${cardBorder} hover:bg-surface-hover`}
    >
      <GameCardHeader
        game={props.game}
        clockNowMs={props.clockNowMs}
        showPin={props.showPin}
        pinned={props.pinned}
        onTogglePin={props.onTogglePin}
        onOpenGame={props.onOpenGame}
      />
      <div class="h-[1px] w-full bg-border opacity-50" />
      <GameCardBody
        game={props.game}
        logoCache={props.logoCache}
        scoreFlashes={props.scoreFlashes}
        favoriteSet={props.favoriteSet}
        onToggleFavoriteTeam={props.onToggleFavoriteTeam}
        onOpenGame={props.onOpenGame}
      />
      {props.game.phase === "live" ? (
        <LiveSituationStrip situation={props.game.situation} />
      ) : null}
      <VenueStrip venue={props.game.venue} />
    </div>
  );
}

function PhaseGroup(props: {
  title: string;
  phase: GamePhase;
  games: readonly GameSummary[];
  clockNowMs: number;
  logoCache: Record<string, string>;
  scoreFlashes: Record<string, number>;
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
          clockNowMs={props.clockNowMs}
          logoCache={props.logoCache}
          scoreFlashes={props.scoreFlashes}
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
  emptyLabel: string;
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
      {props.loading ? "Loading live scores…" : props.emptyLabel}
    </div>
  );
}

function gameMatchesFilter(
  game: GameSummary,
  selectedLeague: LeagueFilter,
  favoriteSet: ReadonlySet<string>,
): boolean {
  if (selectedLeague === "all") return true;
  if (selectedLeague === "starred") return isFavoriteGame(game, favoriteSet);
  return game.league === selectedLeague;
}

function partitionScoreboardGames(
  activeList: readonly GameSummary[],
  selectedLeague: LeagueFilter,
  favoriteSet: ReadonlySet<string>,
): {
  liveGames: GameSummary[];
  preGames: GameSummary[];
  postGames: GameSummary[];
  liveLeagues: Set<LeagueId>;
  starredHasLive: boolean;
  filteredCount: number;
} {
  const liveGames: GameSummary[] = [];
  const preGames: GameSummary[] = [];
  const postGames: GameSummary[] = [];
  const liveLeagues = new Set<LeagueId>();
  let starredHasLive = false;
  let filteredCount = 0;

  for (const game of activeList) {
    if (game.phase === "live") {
      liveLeagues.add(game.league);
      if (!starredHasLive && isFavoriteGame(game, favoriteSet)) starredHasLive = true;
    }
    if (!gameMatchesFilter(game, selectedLeague, favoriteSet)) continue;
    filteredCount += 1;
    if (game.phase === "live") liveGames.push(game);
    else if (game.phase === "pre") preGames.push(game);
    else postGames.push(game);
  }
  return { liveGames, preGames, postGames, liveLeagues, starredHasLive, filteredCount };
}

export function ScoreboardPanel(props: ScoreboardBodyProps) {
  const { snap } = props;
  const isToday = snap.selectedSlate === "today";
  const activeList = isToday ? snap.games : snap.slateGames;
  const activeLoading = isToday ? snap.loading : snap.slateLoading;
  const favoriteSet = buildFavoriteSet(snap.prefs.favoriteTeams);
  const {
    liveGames,
    preGames,
    postGames,
    liveLeagues,
    starredHasLive,
    filteredCount,
  } = partitionScoreboardGames(activeList, snap.selectedLeague, favoriteSet);

  const showPin = isToday && snap.prefs.placement !== "icon-only";
  const pinnedSet = new Set([
    ...snap.prefs.pinnedGameIds,
    ...snap.liveCardGames.map((g) => g.id),
  ]);
  const totalLive = snap.games.reduce((acc, g) => acc + (g.phase === "live" ? 1 : 0), 0);
  const emptyLabel =
    snap.selectedLeague === "starred"
      ? "No games for your starred teams on this slate."
      : "No games scheduled for this day.";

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

      <DateSlateBar selected={snap.selectedSlate} onSelect={props.onSelectSlate} />

      <LeagueFilterBar
        leagues={snap.prefs.leagues}
        selected={snap.selectedLeague}
        hasFavorites={favoriteSet.size > 0}
        starredHasLive={starredHasLive}
        liveLeagues={liveLeagues}
        onSelect={props.onSelectLeague}
      />

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-col gap-3 px-3.5 py-3 flex-1 overflow-y-scroll">
        <EmptyOrErrorBanner
          error={isToday ? snap.error : null}
          loading={activeLoading}
          hasGames={filteredCount > 0}
          emptyLabel={emptyLabel}
          onRefresh={props.onRefresh}
        />

        {filteredCount > 0 ? (
          <div class="flex flex-col gap-3">
            <PhaseGroup
              title="LIVE NOW"
              phase="live"
              games={liveGames}
              clockNowMs={snap.clockNowMs}
              logoCache={snap.logoCache}
              scoreFlashes={snap.scoreFlashes}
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
              clockNowMs={snap.clockNowMs}
              logoCache={snap.logoCache}
              scoreFlashes={snap.scoreFlashes}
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
              clockNowMs={snap.clockNowMs}
              logoCache={snap.logoCache}
              scoreFlashes={snap.scoreFlashes}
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
          {activeLoading ? "Refreshing…" : snap.updatedAt}
        </div>
        <div class="text-[10px] text-muted whitespace-nowrap shrink-0">
          {showPin ? "Star to auto-pin · Pin for footer" : "Click game for Gamecast"}
        </div>
      </div>
    </div>
  );
}
