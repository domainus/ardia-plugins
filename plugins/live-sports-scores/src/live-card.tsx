import type { ViewContext } from "ardia/ui";
import { Animated, Icon } from "ardia/widgets";
import {
  beginDragSwipe,
  consumeWheelGesture,
  createSwipeState,
  endDragSwipe,
  moveDragSwipe,
  shouldSuppressClick,
  stepClampedIndex,
} from "./gesture";
import type { MouseEventPayload, ScrollEventPayload } from "./gesture";
import {
  getSnapshot,
  openGameInTab,
  stepCardIndex,
  subscribeView,
  togglePinGame,
  togglePopover,
} from "./store";
import type { GameSummary } from "./leagues";

interface CardTransition {
  prevGame: GameSummary;
  prevIdx: number;
  prevTotal: number;
  direction: -1 | 1;
  fromX: number;
  phase: "start" | "run";
  seq: number;
}

interface MotionSpec {
  x: number;
  opacity: number;
  easing: "ease-out" | "spring";
  stiffness: number;
  damping: number;
  durationMs: number;
}

interface TimerBag {
  frame: ReturnType<typeof setTimeout> | null;
  settle: ReturnType<typeof setTimeout> | null;
  snap: ReturnType<typeof setTimeout> | null;
}

const SLIDE_ENTER_PX = 68;
const SLIDE_EXIT_PX = 72;
const FRAME_DELAY_MS = 18;
const SETTLE_FALLBACK_MS = 380;
const SNAPBACK_DELAY_MS = 135;

function clearTimer(id: ReturnType<typeof setTimeout> | null): null {
  if (id !== null) clearTimeout(id);
  return null;
}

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

function CardPager(props: {
  activeIdx: number;
  total: number;
  interactive: boolean;
  onStep?: (dir: -1 | 1) => void;
}) {
  const { activeIdx, total, interactive, onStep } = props;
  if (total <= 1) return null;
  const canPrev = interactive && activeIdx > 0;
  const canNext = interactive && activeIdx < total - 1;
  const prevClass = canPrev
    ? "flex flex-row items-center justify-center size-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
    : "flex flex-row items-center justify-center size-[14px] rounded-[4px] opacity-25";
  const nextClass = canNext
    ? "flex flex-row items-center justify-center size-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
    : "flex flex-row items-center justify-center size-[14px] rounded-[4px] opacity-25";

  return (
    <div class="flex flex-row items-center gap-0.5 shrink-0">
      <div class={prevClass} onClick={canPrev && onStep ? () => onStep(-1) : undefined}>
        <Icon name="chevron.left" size={9} color="muted" />
      </div>
      <div class="text-[10px] leading-[12px] text-muted whitespace-nowrap shrink-0">
        {`${activeIdx + 1}/${total}`}
      </div>
      <div class={nextClass} onClick={canNext && onStep ? () => onStep(1) : undefined}>
        <Icon name="chevron.right" size={9} color="muted" />
      </div>
    </div>
  );
}

function CardSlideContent(props: {
  game: GameSummary;
  activeIdx: number;
  total: number;
  logoCache: Record<string, string>;
  interactive: boolean;
  onOpenScoreboard?: () => void;
  onStep?: (dir: -1 | 1) => void;
}) {
  const { game, activeIdx, total, logoCache, interactive, onOpenScoreboard, onStep } = props;
  const isLive = game.phase === "live";

  return (
    <div class="w-full h-full flex flex-col justify-center gap-[2px] px-2.5">
      <div class="flex flex-row items-center justify-between gap-1.5 h-[14px] shrink-0 overflow-hidden">
        <div
          class={
            interactive
              ? "flex flex-row items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
              : "flex flex-row items-center gap-1.5 min-w-0 flex-1"
          }
          onClick={interactive ? onOpenScoreboard : undefined}
        >
          <div
            class={
              isLive
                ? "size-[5px] rounded-full bg-danger shrink-0"
                : "size-[5px] rounded-full bg-muted shrink-0"
            }
          />
          <div class="text-[10px] leading-[12px] font-semibold text-muted whitespace-nowrap shrink-0">
            {game.leagueLabel}
          </div>
          <div
            class={
              isLive
                ? "text-[10px] leading-[12px] font-semibold text-danger text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
                : "text-[10px] leading-[12px] text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
            }
          >
            {game.statusText}
          </div>
        </div>

        <div class="flex flex-row items-center gap-1 shrink-0">
          <CardPager
            activeIdx={activeIdx}
            total={total}
            interactive={interactive}
            onStep={onStep}
          />
          {game.url ? (
            <div
              class="flex flex-row items-center justify-center size-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
              onClick={interactive ? () => void openGameInTab(game.url) : undefined}
            >
              <Icon name="arrow.up.forward.square" size={10} color="muted" />
            </div>
          ) : null}
          <div
            class="flex flex-row items-center justify-end w-[12px] h-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
            onClick={interactive ? () => void togglePinGame(game.id) : undefined}
          >
            <Icon name="xmark" size={10} color="muted" />
          </div>
        </div>
      </div>

      <div
        class={
          interactive
            ? "w-full h-[15px] shrink-0 overflow-hidden flex flex-row items-center cursor-pointer"
            : "w-full h-[15px] shrink-0 overflow-hidden flex flex-row items-center"
        }
        onClick={interactive ? onOpenScoreboard : undefined}
      >
        <CompactMatchup game={game} logoCache={logoCache} />
      </div>
    </div>
  );
}

function computeActiveMotion(
  trans: CardTransition | null,
  dragX: number,
): MotionSpec {
  if (trans) {
    const start = trans.phase === "start";
    return {
      x: start ? trans.direction * SLIDE_ENTER_PX : 0,
      opacity: start ? 0 : 1,
      easing: "spring",
      stiffness: 320,
      damping: 26,
      durationMs: 260,
    };
  }
  if (dragX !== 0) {
    const pullFade = Math.max(0.84, 1 - Math.abs(dragX) * 0.005);
    return {
      x: dragX,
      opacity: pullFade,
      easing: "ease-out",
      stiffness: 420,
      damping: 24,
      durationMs: 45,
    };
  }
  return {
    x: 0,
    opacity: 1,
    easing: "spring",
    stiffness: 420,
    damping: 24,
    durationMs: 220,
  };
}

function OutgoingSlide(props: {
  trans: CardTransition | null;
  logoCache: Record<string, string>;
}) {
  const { trans, logoCache } = props;
  if (!trans) return null;
  const x = trans.phase === "start" ? trans.fromX : -trans.direction * SLIDE_EXIT_PX;
  const opacity = trans.phase === "start" ? 1 : 0;
  return (
    <Animated
      key={`out-${trans.seq}`}
      class="absolute top-0 left-0 w-full h-full"
      x={x}
      y={0}
      opacity={opacity}
      easing="ease-out"
      durationMs={190}
    >
      <CardSlideContent
        game={trans.prevGame}
        activeIdx={trans.prevIdx}
        total={trans.prevTotal}
        logoCache={logoCache}
        interactive={false}
      />
    </Animated>
  );
}

export default function LiveActivityCard(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const [dragX, setDragX] = cx.useState(0);
  const [trans, setTrans] = cx.useState<CardTransition | null>(null);
  const subRef = cx.useRef(false);
  const swipeRef = cx.useRef(createSwipeState());
  const seqRef = cx.useRef(0);
  const timersRef = cx.useRef<TimerBag>({ frame: null, settle: null, snap: null });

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
  const multiGame = games.length > 1;
  const canPrev = activeIdx > 0;
  const canNext = activeIdx < games.length - 1;

  const scheduleSnapBack = () => {
    timersRef.current.snap = clearTimer(timersRef.current.snap);
    timersRef.current.snap = setTimeout(() => {
      timersRef.current.snap = null;
      setDragX(0);
    }, SNAPBACK_DELAY_MS);
  };

  const commitStep = (dir: -1 | 1, fromX: number) => {
    const nextIdx = stepClampedIndex(activeIdx, games.length, dir);
    if (nextIdx === activeIdx) {
      scheduleSnapBack();
      return;
    }
    timersRef.current.frame = clearTimer(timersRef.current.frame);
    timersRef.current.settle = clearTimer(timersRef.current.settle);
    timersRef.current.snap = clearTimer(timersRef.current.snap);

    const nextSeq = seqRef.current + 1;
    seqRef.current = nextSeq;
    setDragX(0);
    setTrans({
      prevGame: current,
      prevIdx: activeIdx,
      prevTotal: games.length,
      direction: dir,
      fromX,
      phase: "start",
      seq: nextSeq,
    });
    stepCardIndex(dir);

    timersRef.current.frame = setTimeout(() => {
      timersRef.current.frame = null;
      setTrans((cur) => (cur && cur.seq === nextSeq ? { ...cur, phase: "run" } : cur));
    }, FRAME_DELAY_MS);
    timersRef.current.settle = setTimeout(() => {
      timersRef.current.settle = null;
      setTrans((cur) => (cur && cur.seq === nextSeq ? null : cur));
    }, SETTLE_FALLBACK_MS);
  };

  const handleSettle = () => {
    const seq = seqRef.current;
    timersRef.current.settle = clearTimer(timersRef.current.settle);
    setTrans((cur) => (cur && cur.seq === seq && cur.phase === "run" ? null : cur));
  };

  const handleCardClick = () => {
    if (shouldSuppressClick(swipeRef.current, Date.now())) return;
    togglePopover();
  };

  const handleScroll = (event?: ScrollEventPayload) => {
    if (!multiGame) return;
    const res = consumeWheelGesture(swipeRef.current, event, Date.now(), canPrev, canNext);
    if (res.dir !== 0) {
      commitStep(res.dir, res.previewX);
    } else if (res.previewX !== 0) {
      setDragX(res.previewX);
      scheduleSnapBack();
    }
  };

  const handleMouseDown = (event?: MouseEventPayload) => {
    if (multiGame) beginDragSwipe(swipeRef.current, event);
  };

  const handleMouseMove = (event?: MouseEventPayload) => {
    if (!multiGame) return;
    const offset = moveDragSwipe(swipeRef.current, event, canPrev, canNext);
    if (offset !== null) {
      timersRef.current.snap = clearTimer(timersRef.current.snap);
      setDragX(offset);
    }
  };

  const handleMouseUp = (event?: MouseEventPayload) => {
    if (!multiGame) return;
    const dir = endDragSwipe(swipeRef.current, event, Date.now());
    if (dir !== 0) commitStep(dir, dragX);
    else if (dragX !== 0) setDragX(0);
  };

  const motion = computeActiveMotion(trans, dragX);
  const activeKey = `in-${seqRef.current}`;
  const settleCb = trans && trans.phase === "run" ? handleSettle : undefined;

  return (
    <div class="w-full h-[42px] max-h-[42px] shrink-0 overflow-hidden flex flex-col justify-end pt-[4px]">
      <div
        class="relative w-full h-[38px] shrink-0 overflow-hidden rounded-[9px] bg-surface border border-border hover:bg-surface-hover"
        onScroll={multiGame ? handleScroll : undefined}
        onMouseDown={multiGame ? handleMouseDown : undefined}
        onMouseMove={multiGame ? handleMouseMove : undefined}
        onMouseUp={multiGame ? handleMouseUp : undefined}
      >
        <OutgoingSlide trans={trans} logoCache={snap.logoCache} />

        <Animated
          key={activeKey}
          class="absolute top-0 left-0 w-full h-full"
          x={motion.x}
          y={0}
          opacity={motion.opacity}
          easing={motion.easing}
          stiffness={motion.stiffness}
          damping={motion.damping}
          durationMs={motion.durationMs}
          onSettle={settleCb}
        >
          <CardSlideContent
            game={current}
            activeIdx={activeIdx}
            total={games.length}
            logoCache={snap.logoCache}
            interactive
            onOpenScoreboard={handleCardClick}
            onStep={(dir) => commitStep(dir, 0)}
          />
        </Animated>
      </div>
    </div>
  );
}
