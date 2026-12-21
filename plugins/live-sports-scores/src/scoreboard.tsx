import { Icon } from "ardia/widgets";
import { isFavoriteGame } from "./espn";
import { LEAGUE_BY_ID } from "./leagues";
import type { GamePhase, GameSummary, LeagueId } from "./leagues";
import type { StoreSnapshot } from "./store";

export interface ScoreboardBodyProps {
  snap: StoreSnapshot;
  compact: boolean;
  onSelectLeague: (league: LeagueId | "all") => void;
  onTogglePin: (gameId: string) => void;
  onOpenGame: (url: string | null) => void;
  onRefresh: () => void;
  onOpenSetup: () => void;
  onClose?: () => void;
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
    <div class="flex flex-row items-center gap-1 px-3 py-1.5 overflow-x-scroll">
      {items.map((item) => {
        const active = props.selected === item.id;
        return (
          <div
            key={item.id}
            class={
              active
                ? "flex flex-row items-center gap-1 px-2 py-0.5 rounded-[6px] bg-surface border border-accent text-[10px] font-semibold text-foreground shrink-0 cursor-pointer"
                : "flex flex-row items-center gap-1 px-2 py-0.5 rounded-[6px] bg-surface border border-border text-[10px] text-muted hover:bg-surface-hover shrink-0 cursor-pointer"
            }
            onClick={() => props.onSelect(item.id)}
          >
            {item.hasLive ? <div class="size-[4px] rounded-full bg-danger shrink-0" /> : null}
            <div>{item.label}</div>
          </div>
        );
      })}
    </div>
  );
}

function TeamScoreLine(props: {
  abbr: string;
  name: string;
  score: string;
  record: string;
  showScore: boolean;
  highlight: boolean;
}) {
  const scoreClass = props.highlight
    ? "text-[11px] font-bold text-foreground"
    : "text-[11px] font-medium text-muted";
  const nameClass = props.highlight
    ? "text-[11px] font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden"
    : "text-[11px] font-medium text-foreground opacity-85 text-ellipsis whitespace-nowrap overflow-hidden";

  return (
    <div class="flex flex-row items-center justify-between gap-2">
      <div class="flex flex-row items-center gap-1.5 min-w-0">
        <div class="w-[30px] text-[10px] font-semibold text-muted shrink-0">
          {props.abbr}
        </div>
        <div class={nameClass}>{props.name}</div>
        {props.record ? (
          <div class="text-[9px] text-muted shrink-0">{props.record}</div>
        ) : null}
      </div>
      {props.showScore ? <div class={scoreClass}>{props.score}</div> : null}
    </div>
  );
}

function GameCardHeader(props: {
  game: GameSummary;
  pinned: boolean;
  favorite: boolean;
  onTogglePin: () => void;
  onOpenGame: () => void;
}) {
  const { game } = props;
  const isLive = game.phase === "live";
  return (
    <div class="flex flex-row items-center justify-between gap-1.5">
      <div class="flex flex-row items-center gap-1.5 min-w-0">
        {isLive ? <div class="size-[5px] rounded-full bg-danger shrink-0" /> : null}
        <div class="text-[9px] font-semibold text-muted shrink-0">
          {game.leagueLabel}
        </div>
        <div
          class={
            isLive
              ? "text-[10px] font-semibold text-danger text-ellipsis whitespace-nowrap overflow-hidden"
              : "text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden"
          }
        >
          {game.statusText}
        </div>
        {game.broadcast ? (
          <div class="text-[9px] text-muted shrink-0">· {game.broadcast}</div>
        ) : null}
      </div>

      <div class="flex flex-row items-center gap-1 shrink-0">
        {props.favorite ? <Icon name="star.fill" size={10} color="warning" /> : null}
        <div
          class="flex flex-row items-center justify-center size-5 rounded-[5px] hover:bg-background cursor-pointer"
          onClick={props.onTogglePin}
        >
          <Icon
            name={props.pinned ? "pin.fill" : "pin"}
            size={10}
            color={props.pinned ? "accent" : "muted"}
          />
        </div>
        {game.url ? (
          <div
            class="flex flex-row items-center justify-center size-5 rounded-[5px] hover:bg-background cursor-pointer"
            onClick={props.onOpenGame}
          >
            <Icon name="arrow.up.forward.square" size={10} color="muted" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function GameCardBody(props: { game: GameSummary; onOpenGame: () => void }) {
  const { game } = props;
  if (game.kind !== "team" || !game.away || !game.home) {
    return (
      <div class="flex flex-col gap-0.5 cursor-pointer" onClick={props.onOpenGame}>
        <div class="text-[11px] font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
          {game.shortName}
        </div>
        {game.eventLines.map((line, idx) => (
          <div
            key={idx}
            class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden"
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
  const awayHighlight = game.phase === "post" ? game.away.winner : awayNum >= homeNum;
  const homeHighlight = game.phase === "post" ? game.home.winner : homeNum >= awayNum;

  return (
    <div class="flex flex-col gap-0.5 cursor-pointer" onClick={props.onOpenGame}>
      <TeamScoreLine
        abbr={game.away.abbr}
        name={game.away.name}
        score={game.away.score}
        record={game.away.record}
        showScore={showScore}
        highlight={awayHighlight}
      />
      <TeamScoreLine
        abbr={game.home.abbr}
        name={game.home.name}
        score={game.home.score}
        record={game.home.record}
        showScore={showScore}
        highlight={homeHighlight}
      />
    </div>
  );
}

function GameCard(props: {
  game: GameSummary;
  pinned: boolean;
  favorite: boolean;
  onTogglePin: () => void;
  onOpenGame: () => void;
}) {
  return (
    <div class="flex flex-col gap-1 px-2.5 py-2 rounded-[8px] bg-surface border border-border hover:bg-surface-hover">
      <GameCardHeader
        game={props.game}
        pinned={props.pinned}
        favorite={props.favorite}
        onTogglePin={props.onTogglePin}
        onOpenGame={props.onOpenGame}
      />
      <GameCardBody game={props.game} onOpenGame={props.onOpenGame} />
    </div>
  );
}

function PhaseGroup(props: {
  title: string;
  phase: GamePhase;
  games: readonly GameSummary[];
  pinnedSet: ReadonlySet<string>;
  favoriteSet: ReadonlySet<string>;
  onTogglePin: (id: string) => void;
  onOpenGame: (url: string | null) => void;
}) {
  if (props.games.length === 0) return null;
  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex flex-row items-center justify-between px-0.5">
        <div
          class={
            props.phase === "live"
              ? "text-[9px] font-semibold text-danger"
              : "text-[9px] font-semibold text-muted"
          }
        >
          {props.title}
        </div>
        <div class="text-[9px] text-muted">{props.games.length}</div>
      </div>
      {props.games.map((game) => (
        <GameCard
          key={game.id}
          game={game}
          pinned={props.pinnedSet.has(game.id)}
          favorite={isFavoriteGame(game, props.favoriteSet)}
          onTogglePin={() => props.onTogglePin(game.id)}
          onOpenGame={() => props.onOpenGame(game.url)}
        />
      ))}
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
  const pinnedSet = new Set(snap.prefs.pinnedGameIds);
  const favoriteSet = new Set(snap.prefs.favoriteTeams);
  const totalLive = snap.games.filter((g) => g.phase === "live").length;

  const listClass = props.compact
    ? "flex flex-col gap-2.5 px-3 py-2 max-h-[290px] overflow-y-scroll"
    : "flex flex-col gap-2.5 px-3 py-2 flex-1 overflow-y-scroll";

  return (
    <div
      class={
        props.compact
          ? "flex flex-col rounded-[12px] bg-background border border-border shadow-xl overflow-hidden"
          : "flex flex-col size-full bg-background overflow-hidden"
      }
    >
      <div class="flex flex-row items-center justify-between gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5 min-w-0">
          <Icon name="sportscourt.fill" size={13} color="foreground" />
          <div class="text-xs font-semibold text-foreground whitespace-nowrap">
            Live Sports
          </div>
          {totalLive > 0 ? (
            <div class="px-1.5 py-0.5 rounded-full bg-surface border border-border text-[9px] font-semibold text-danger whitespace-nowrap">
              {totalLive} LIVE
            </div>
          ) : null}
        </div>

        <div class="flex flex-row items-center gap-0.5 shrink-0">
          <div
            class="flex flex-row items-center justify-center size-5 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100"
            onClick={props.onRefresh}
          >
            <Icon name="arrow.clockwise" size={11} color="foreground" />
          </div>
          <div
            class="flex flex-row items-center justify-center size-5 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100"
            onClick={props.onOpenSetup}
          >
            <Icon name="gearshape" size={11} color="foreground" />
          </div>
          {props.onClose ? (
            <div
              class="flex flex-row items-center justify-center size-5 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100"
              onClick={props.onClose}
            >
              <Icon name="xmark" size={11} color="foreground" />
            </div>
          ) : null}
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

      <div class={listClass}>
        {snap.error ? (
          <div class="px-2.5 py-1.5 rounded-[8px] bg-surface border border-danger text-[10px] text-danger">
            {snap.error}
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div class="px-2.5 py-4 text-center text-[11px] text-muted">
            {snap.loading ? "Loading live scores…" : "No games scheduled right now."}
          </div>
        ) : (
          <div class="flex flex-col gap-2.5">
            <PhaseGroup
              title="LIVE NOW"
              phase="live"
              games={liveGames}
              pinnedSet={pinnedSet}
              favoriteSet={favoriteSet}
              onTogglePin={props.onTogglePin}
              onOpenGame={props.onOpenGame}
            />
            <PhaseGroup
              title="UPCOMING"
              phase="pre"
              games={preGames}
              pinnedSet={pinnedSet}
              favoriteSet={favoriteSet}
              onTogglePin={props.onTogglePin}
              onOpenGame={props.onOpenGame}
            />
            <PhaseGroup
              title="FINAL"
              phase="post"
              games={postGames}
              pinnedSet={pinnedSet}
              favoriteSet={favoriteSet}
              onTogglePin={props.onTogglePin}
              onOpenGame={props.onOpenGame}
            />
          </div>
        )}
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-row items-center justify-between gap-2 px-3 py-1.5">
        <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
          {snap.loading ? "Refreshing…" : snap.updatedAt}
        </div>
        <div class="text-[9px] text-muted shrink-0">Pin for sidebar card</div>
      </div>
    </div>
  );
}
