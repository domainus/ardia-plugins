import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import {
  getSnapshot,
  openGameInTab,
  stepCardIndex,
  subscribeView,
  togglePinGame,
  togglePopover,
} from "./store";
import type { GameSummary } from "./leagues";

function SideScorePill(props: {
  abbr: string;
  logoData: string | null;
  score: string;
  showScore: boolean;
  bold: boolean;
  reverse?: boolean;
}) {
  const abbrClass = props.bold
    ? "text-[11px] leading-[14px] font-bold text-foreground text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
    : "text-[11px] leading-[14px] font-medium text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0";
  const scoreClass = props.bold
    ? "text-[12px] leading-[14px] font-bold text-foreground whitespace-nowrap shrink-0"
    : "text-[12px] leading-[14px] font-medium text-muted whitespace-nowrap shrink-0";

  return (
    <div class="flex flex-row items-center gap-1.5 min-w-0">
      {props.reverse && props.showScore ? <div class={scoreClass}>{props.score}</div> : null}
      {!props.reverse && props.logoData ? (
        <img src={props.logoData} class="size-[14px] shrink-0" />
      ) : null}
      <div class={abbrClass}>{props.abbr}</div>
      {props.reverse && props.logoData ? (
        <img src={props.logoData} class="size-[14px] shrink-0" />
      ) : null}
      {!props.reverse && props.showScore ? <div class={scoreClass}>{props.score}</div> : null}
    </div>
  );
}

function isLeadingSide(
  phase: GameSummary["phase"],
  mine: number,
  other: number,
  winner: boolean,
): boolean {
  if (phase === "pre") return false;
  if (phase === "post") return winner || mine > other;
  return mine > other;
}

function CompactMatchup(props: {
  game: GameSummary;
  logoCache: Record<string, string>;
}) {
  const { game, logoCache } = props;
  if (game.kind !== "team" || !game.away || !game.home) {
    return (
      <div class="w-full text-[11px] leading-[14px] font-semibold text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
        {game.shortName}
      </div>
    );
  }
  const showScore = game.phase !== "pre";
  const awayNum = Number(game.away.score);
  const homeNum = Number(game.home.score);
  const awayBold = isLeadingSide(game.phase, awayNum, homeNum, game.away.winner);
  const homeBold = isLeadingSide(game.phase, homeNum, awayNum, game.home.winner);
  const awayLogo = game.away.logo ? (logoCache[game.away.logo] ?? null) : null;
  const homeLogo = game.home.logo ? (logoCache[game.home.logo] ?? null) : null;

  return (
    <div class="w-full flex flex-row items-center justify-between gap-2">
      <SideScorePill
        abbr={game.away.abbr}
        logoData={awayLogo}
        score={game.away.score}
        showScore={showScore}
        bold={awayBold}
      />
      <div class="text-[10px] leading-[12px] text-muted whitespace-nowrap shrink-0">
        {showScore ? "–" : "@"}
      </div>
      <SideScorePill
        abbr={game.home.abbr}
        logoData={homeLogo}
        score={game.home.score}
        showScore={showScore}
        bold={homeBold}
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
    subscribeView("live-card", () => setSnap(getSnapshot()));
  }

  const games = snap.liveCardGames;
  if (games.length === 0) {
    return <div class="w-full h-0 shrink-0 overflow-hidden" />;
  }

  const foundIdx = games.findIndex((g) => g.id === snap.activeCardGameId);
  const activeIdx = foundIdx === -1 ? 0 : foundIdx;
  const current = games[activeIdx];
  const isLive = current.phase === "live";

  return (
    <div class="w-full h-[42px] max-h-[42px] shrink-0 overflow-hidden flex flex-col justify-end pt-[4px]">
      <div class="w-full h-[38px] shrink-0 overflow-hidden flex flex-col justify-center gap-[2px] px-2.5 rounded-[9px] bg-surface border border-border hover:bg-surface-hover">
        <div class="flex flex-row items-center justify-between gap-1.5 h-[14px] shrink-0 overflow-hidden">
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
            <div class="text-[10px] leading-[12px] font-semibold text-muted whitespace-nowrap shrink-0">
              {current.leagueLabel}
            </div>
            <div
              class={
                isLive
                  ? "text-[10px] leading-[12px] font-semibold text-danger text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
                  : "text-[10px] leading-[12px] text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
              }
            >
              {current.statusText}
            </div>
          </div>

          <div class="flex flex-row items-center gap-1 shrink-0">
            {games.length > 1 ? (
              <div
                class="flex flex-row items-center gap-0.5 px-1 h-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
                onClick={() => stepCardIndex(1)}
              >
                <div class="text-[10px] leading-[12px] text-muted whitespace-nowrap shrink-0">
                  {`${activeIdx + 1}/${games.length}`}
                </div>
                <Icon name="chevron.right" size={9} color="muted" />
              </div>
            ) : null}
            {current.url ? (
              <div
                class="flex flex-row items-center justify-center size-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
                onClick={() => void openGameInTab(current.url)}
              >
                <Icon name="arrow.up.forward.square" size={10} color="muted" />
              </div>
            ) : null}
            <div
              class="flex flex-row items-center justify-end w-[12px] h-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
              onClick={() => void togglePinGame(current.id)}
            >
              <Icon name="xmark" size={10} color="muted" />
            </div>
          </div>
        </div>

        <div
          class="w-full h-[15px] shrink-0 overflow-hidden flex flex-row items-center cursor-pointer"
          onClick={togglePopover}
        >
          <CompactMatchup game={current} logoCache={snap.logoCache} />
        </div>
      </div>
    </div>
  );
}
