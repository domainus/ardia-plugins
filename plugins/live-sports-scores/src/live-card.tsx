import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import {
  getSnapshot,
  openGameInTab,
  stepCardIndex,
  subscribe,
  togglePinGame,
  togglePopover,
} from "./store";
import type { GameSummary } from "./leagues";

function SideScorePill(props: {
  abbr: string;
  score: string;
  showScore: boolean;
  bold: boolean;
  reverse?: boolean;
}) {
  const abbrClass = props.bold
    ? "text-[11px] font-bold text-foreground whitespace-nowrap shrink-0"
    : "text-[11px] font-medium text-muted whitespace-nowrap shrink-0";
  const scoreClass = props.bold
    ? "text-[12px] font-bold text-foreground whitespace-nowrap shrink-0"
    : "text-[12px] font-medium text-muted whitespace-nowrap shrink-0";

  return (
    <div class="flex flex-row items-center gap-1.5 shrink-0">
      {props.reverse && props.showScore ? <div class={scoreClass}>{props.score}</div> : null}
      <div class={abbrClass}>{props.abbr}</div>
      {!props.reverse && props.showScore ? <div class={scoreClass}>{props.score}</div> : null}
    </div>
  );
}

function CompactMatchup(props: { game: GameSummary }) {
  const { game } = props;
  if (game.kind !== "team" || !game.away || !game.home) {
    return (
      <div class="text-[11px] font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
        {game.shortName}
      </div>
    );
  }
  const showScore = game.phase !== "pre";
  const awayNum = Number(game.away.score);
  const homeNum = Number(game.home.score);

  return (
    <div class="flex flex-row items-center justify-between gap-2 pt-0.5">
      <SideScorePill
        abbr={game.away.abbr}
        score={game.away.score}
        showScore={showScore}
        bold={showScore && awayNum >= homeNum}
      />
      <div class="text-[10px] text-muted whitespace-nowrap shrink-0">
        {showScore ? "–" : "@"}
      </div>
      <SideScorePill
        abbr={game.home.abbr}
        score={game.home.score}
        showScore={showScore}
        bold={showScore && homeNum >= awayNum}
        reverse
      />
    </div>
  );
}

export default function LiveActivityCard(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const subRef = cx.useRef(false);

  if (!subRef.current) {
    subRef.current = true;
    subscribe(() => setSnap(getSnapshot()));
  }

  const games = snap.liveCardGames;
  if (games.length === 0) return null;

  const activeIdx = Math.min(snap.cardIndex, games.length - 1);
  const current = games[activeIdx];
  const isLive = current.phase === "live";

  return (
    <div class="px-2 py-1.5 w-full">
      <div class="flex flex-col gap-1 px-2.5 py-2 rounded-[10px] bg-surface border border-border hover:bg-surface-hover">
        <div class="flex flex-row items-center justify-between gap-1.5">
          <div
            class="flex flex-row items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
            onClick={togglePopover}
          >
            <div
              class={
                isLive
                  ? "size-[5px] rounded-full bg-danger shrink-0"
                  : "size-[5px] rounded-full bg-muted shrink-0"
              }
            />
            <div class="text-[9px] font-semibold text-muted whitespace-nowrap shrink-0">
              {current.leagueLabel}
            </div>
            <div
              class={
                isLive
                  ? "text-[10px] font-semibold text-danger text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
                  : "text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
              }
            >
              {current.statusText}
            </div>
          </div>

          <div class="flex flex-row items-center gap-0.5 shrink-0">
            {games.length > 1 ? (
              <div
                class="flex flex-row items-center gap-0.5 px-1 h-4 rounded-[4px] hover:bg-background cursor-pointer opacity-75 hover:opacity-100"
                onClick={() => stepCardIndex(1)}
              >
                <div class="text-[9px] text-muted whitespace-nowrap">
                  {activeIdx + 1}/{games.length}
                </div>
                <Icon name="chevron.right" size={8} color="muted" />
              </div>
            ) : null}
            {current.url ? (
              <div
                class="flex flex-row items-center justify-center size-4 rounded-[4px] hover:bg-background cursor-pointer opacity-75 hover:opacity-100"
                onClick={() => void openGameInTab(current.url)}
              >
                <Icon name="arrow.up.forward.square" size={9} color="muted" />
              </div>
            ) : null}
            <div
              class="flex flex-row items-center justify-center size-4 rounded-[4px] hover:bg-background cursor-pointer opacity-75 hover:opacity-100"
              onClick={() => void togglePinGame(current.id)}
            >
              <Icon name="xmark" size={9} color="muted" />
            </div>
          </div>
        </div>

        <div class="cursor-pointer" onClick={togglePopover}>
          <CompactMatchup game={current} />
        </div>
      </div>
    </div>
  );
}
