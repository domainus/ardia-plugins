import type { ViewContext } from "ardia/ui";
import { Animated, Icon } from "ardia/widgets";
import { formatLiveStatusText } from "./espn";
import {
  beginDragSwipe,
  consumeWheelGesture,
  createSwipeState,
  endDragSwipe,
  extractHoverBool,
  moveDragSwipe,
  shouldSuppressClick,
  stepClampedIndex,
} from "./gesture";
import type { MouseEventPayload, ScrollEventPayload } from "./gesture";
import {
  getSnapshot,
  openGameInTab,
  setCardHovered,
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

const SLIDE_ENTER_PX = 64;
const SLIDE_EXIT_PX = 68;
const FRAME_DELAY_MS = 22;
const SETTLE_FALLBACK_MS = 380;
const SNAPBACK_DELAY_MS = 140;
// Critically damped spring (zeta ~ 1.01) for silky zero-overshoot settle
const SPRING_STIFFNESS = 300;
const SPRING_DAMPING = 35;

function clearTimer(id: ReturnType<typeof setTimeout> | null): null {
  if (id !== null) clearTimeout(id);
  return null;
}

function BreathingLiveDot(props: {
  isLive: boolean;
  hovered: boolean;
  pulseDim: boolean;
  onFlip: () => void;
}) {
  if (!props.isLive) {
    return <div class="size-[5px] rounded-full bg-muted shrink-0" />;
  }
  if (props.hovered) {
    return <div class="size-[5px] rounded-full bg-danger shrink-0" />;
  }
  return (
    <Animated
      key="live-dot"
      width={5}
      height={5}
      radius={3}
      opacity={props.pulseDim ? 0.35 : 1}
      easing="ease-in-out"
      durationMs={1100}
      onSettle={props.onFlip}
      class="bg-danger shrink-0"
    />
  );
}

function resolvePillScoreClass(flashing: boolean, bold: boolean): string {
  if (flashing) return "text-[12px] leading-[14px] font-bold text-success whitespace-nowrap shrink-0";
  if (bold) return "text-[12px] leading-[14px] font-bold text-foreground whitespace-nowrap shrink-0";
  return "text-[12px] leading-[14px] font-medium text-muted whitespace-nowrap shrink-0";
}

function PossessionDot(props: { active: boolean; isRedZone: boolean }) {
  if (!props.active) return null;
  return (
    <div
      class={
        props.isRedZone
          ? "size-[4px] rounded-full bg-danger shrink-0"
          : "size-[4px] rounded-full bg-warning shrink-0"
      }
    />
  );
}

function SideScorePill(props: {
  abbr: string;
  logoData: string | null;
  hasPossession: boolean;
  isRedZone: boolean;
  isHost?: boolean;
  score: string;
  flashing: boolean;
  showScore: boolean;
  bold: boolean;
  reverse?: boolean;
}) {
  const abbrClass = props.bold
    ? "text-[11px] leading-[14px] font-bold text-foreground text-ellipsis whitespace-nowrap overflow-hidden min-w-0"
    : "text-[11px] leading-[14px] font-medium text-muted text-ellipsis whitespace-nowrap overflow-hidden min-w-0";
  const scoreEl = props.showScore ? (
    <div class={resolvePillScoreClass(props.flashing, props.bold)}>{props.score}</div>
  ) : null;
  const logoEl = props.logoData ? <img src={props.logoData} class="size-[14px] shrink-0" /> : null;
  const possEl = <PossessionDot active={props.hasPossession} isRedZone={props.isRedZone} />;
  const hostEl = props.isHost ? (
    <div class="flex flex-row items-center opacity-60 shrink-0">
      <Icon name="house.fill" size={8} color="muted" />
    </div>
  ) : null;

  if (props.reverse) {
    return (
      <div class="flex flex-row items-center gap-1 min-w-0">
        {scoreEl}
        {possEl}
        {hostEl}
        <div class={abbrClass}>{props.abbr}</div>
        {logoEl}
      </div>
    );
  }
  return (
    <div class="flex flex-row items-center gap-1.5 min-w-0">
      {logoEl}
      <div class={abbrClass}>{props.abbr}</div>
      {possEl}
      {scoreEl}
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

function resolveLogo(
  url: string | null | undefined,
  logoCache: Record<string, string>,
): string | null {
  return url ? (logoCache[url] ?? null) : null;
}

function resolveMatchupSeparator(showScore: boolean, isNeutral: boolean): string {
  if (showScore) return "–";
  return isNeutral ? "vs" : "@";
}

function CompactMatchup(props: {
  game: GameSummary;
  logoCache: Record<string, string>;
  scoreFlashes: Record<string, number>;
}) {
  const { game, logoCache, scoreFlashes } = props;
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
  const isRedZone = game.phase === "live" && game.situation?.isRedZone === true;
  const isNeutral = game.venue?.neutralSite === true;

  return (
    <div class="w-full flex flex-row items-center justify-between gap-2">
      <SideScorePill
        abbr={game.away.abbr}
        logoData={resolveLogo(game.away.logo, logoCache)}
        hasPossession={game.away.hasPossession === true}
        isRedZone={isRedZone}
        score={game.away.score}
        flashing={Boolean(scoreFlashes[`${game.id}:away`])}
        showScore={showScore}
        bold={awayBold}
      />
      <div class="text-[10px] leading-[12px] text-muted whitespace-nowrap shrink-0">
        {resolveMatchupSeparator(showScore, isNeutral)}
      </div>
      <SideScorePill
        abbr={game.home.abbr}
        logoData={resolveLogo(game.home.logo, logoCache)}
        hasPossession={game.home.hasPossession === true}
        isRedZone={isRedZone}
        isHost={!isNeutral}
        score={game.home.score}
        flashing={Boolean(scoreFlashes[`${game.id}:home`])}
        showScore={showScore}
        bold={homeBold}
        reverse
      />
    </div>
  );
}

function PagerIndicators(props: { activeIdx: number; total: number }) {
  if (props.total > 4) {
    return (
      <div class="text-[10px] leading-[12px] text-muted whitespace-nowrap shrink-0">
        {`${props.activeIdx + 1}/${props.total}`}
      </div>
    );
  }
  const indices = Array.from({ length: props.total }, (_, idx) => idx);
  return (
    <div class="flex flex-row items-center gap-[3px] px-0.5 shrink-0">
      {indices.map((idx) => {
        const active = idx === props.activeIdx;
        return (
          <Animated
            key={`dot-${idx}`}
            width={active ? 10 : 4}
            height={4}
            radius={2}
            opacity={active ? 0.95 : 0.35}
            easing="spring"
            stiffness={320}
            damping={34}
            class={active ? "bg-foreground shrink-0" : "bg-muted shrink-0"}
          />
        );
      })}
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
      <PagerIndicators activeIdx={activeIdx} total={total} />
      <div class={nextClass} onClick={canNext && onStep ? () => onStep(1) : undefined}>
        <Icon name="chevron.right" size={9} color="muted" />
      </div>
    </div>
  );
}

function HoverUtilityButtons(props: {
  game: GameSummary;
  visible: boolean;
  interactive: boolean;
}) {
  if (!props.visible) return null;
  return (
    <div class="flex flex-row items-center gap-1 shrink-0">
      {props.game.url ? (
        <div
          class="flex flex-row items-center justify-center size-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
          onClick={props.interactive ? () => void openGameInTab(props.game.url) : undefined}
        >
          <Icon name="arrow.up.forward.square" size={10} color="muted" />
        </div>
      ) : null}
      <div
        class="flex flex-row items-center justify-end w-[12px] h-[14px] rounded-[4px] hover:bg-surface cursor-pointer opacity-80 hover:opacity-100"
        onClick={props.interactive ? () => void togglePinGame(props.game.id) : undefined}
      >
        <Icon name="xmark" size={10} color="muted" />
      </div>
    </div>
  );
}

function resolveCardHeaderMeta(
  game: GameSummary,
  clockNowMs: number,
  hovered: boolean,
): { isLive: boolean; statusLabel: string; statusClass: string; venueHint: string } {
  const isLive = game.phase === "live";
  const liveText = formatLiveStatusText(game, clockNowMs);
  const statusLabel = isLive && game.situation?.isRedZone ? `RZ · ${liveText}` : liveText;
  const statusClass = isLive
    ? "text-[10px] leading-[12px] font-semibold text-danger whitespace-nowrap shrink-0"
    : "text-[10px] leading-[12px] text-muted whitespace-nowrap shrink-0";
  const venueHint = hovered ? "" : (game.venue?.city || game.venue?.name || "");
  return { isLive, statusLabel, statusClass, venueHint };
}

function CardSlideContent(props: {
  game: GameSummary;
  activeIdx: number;
  total: number;
  clockNowMs: number;
  logoCache: Record<string, string>;
  scoreFlashes: Record<string, number>;
  hovered: boolean;
  pulseDim: boolean;
  interactive: boolean;
  onFlipPulse: () => void;
  onOpenScoreboard?: () => void;
  onStep?: (dir: -1 | 1) => void;
}) {
  const { game, activeIdx, total, clockNowMs, logoCache, scoreFlashes, hovered, interactive } = props;
  const { isLive, statusLabel, statusClass, venueHint } = resolveCardHeaderMeta(
    game,
    clockNowMs,
    hovered,
  );
  const openHandler = interactive ? props.onOpenScoreboard : undefined;
  const cursorCls = interactive ? " cursor-pointer" : "";

  return (
    <div class="w-full h-full flex flex-col justify-center gap-[2px] px-2.5">
      <div class="flex flex-row items-center justify-between gap-1.5 h-[14px] shrink-0 overflow-hidden">
        <div
          class={`flex flex-row items-center gap-1.5 min-w-0 flex-1${cursorCls}`}
          onClick={openHandler}
        >
          <BreathingLiveDot
            isLive={isLive}
            hovered={hovered}
            pulseDim={props.pulseDim}
            onFlip={props.onFlipPulse}
          />
          <div class="text-[10px] leading-[12px] font-semibold text-muted whitespace-nowrap shrink-0">
            {game.leagueLabel}
          </div>
          <div class={statusClass}>{statusLabel}</div>
          {venueHint ? (
            <div class="text-[9px] leading-[12px] text-muted opacity-75 text-ellipsis whitespace-nowrap overflow-hidden min-w-0 flex-1">
              {`· ${venueHint}`}
            </div>
          ) : null}
        </div>

        <div class="flex flex-row items-center gap-1 shrink-0">
          <CardPager
            activeIdx={activeIdx}
            total={total}
            interactive={interactive}
            onStep={props.onStep}
          />
          <HoverUtilityButtons
            game={game}
            visible={hovered}
            interactive={interactive}
          />
        </div>
      </div>

      <div
        class={`w-full h-[15px] shrink-0 overflow-hidden flex flex-row items-center${cursorCls}`}
        onClick={openHandler}
      >
        <CompactMatchup
          game={game}
          logoCache={logoCache}
          scoreFlashes={scoreFlashes}
        />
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
      stiffness: SPRING_STIFFNESS,
      damping: SPRING_DAMPING,
      durationMs: 240,
    };
  }
  if (dragX !== 0) {
    const pullFade = Math.max(0.86, 1 - Math.abs(dragX) * 0.004);
    return {
      x: dragX,
      opacity: pullFade,
      easing: "ease-out",
      stiffness: SPRING_STIFFNESS,
      damping: SPRING_DAMPING,
      durationMs: 40,
    };
  }
  return {
    x: 0,
    opacity: 1,
    easing: "spring",
    stiffness: SPRING_STIFFNESS,
    damping: SPRING_DAMPING,
    durationMs: 240,
  };
}

function OutgoingSlide(props: {
  trans: CardTransition | null;
  clockNowMs: number;
  logoCache: Record<string, string>;
  scoreFlashes: Record<string, number>;
}) {
  const { trans, clockNowMs, logoCache, scoreFlashes } = props;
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
      durationMs={185}
    >
      <CardSlideContent
        game={trans.prevGame}
        activeIdx={trans.prevIdx}
        total={trans.prevTotal}
        clockNowMs={clockNowMs}
        logoCache={logoCache}
        scoreFlashes={scoreFlashes}
        hovered={false}
        pulseDim={false}
        interactive={false}
        onFlipPulse={() => {}}
      />
    </Animated>
  );
}

function resolveActiveCardContext(
  games: readonly GameSummary[],
  activeCardGameId: string | null,
): { activeIdx: number; current: GameSummary; multiGame: boolean; canPrev: boolean; canNext: boolean; borderClass: string } {
  const foundIdx = games.findIndex((g) => g.id === activeCardGameId);
  const activeIdx = foundIdx === -1 ? 0 : foundIdx;
  const current = games[activeIdx];
  const isRedZone = current.phase === "live" && current.situation?.isRedZone === true;
  return {
    activeIdx,
    current,
    multiGame: games.length > 1,
    canPrev: activeIdx > 0,
    canNext: activeIdx < games.length - 1,
    borderClass: isRedZone ? "border-danger" : "border-border",
  };
}

function clearAllTimers(bag: TimerBag): void {
  bag.frame = clearTimer(bag.frame);
  bag.settle = clearTimer(bag.settle);
  bag.snap = clearTimer(bag.snap);
}

export default function LiveActivityCard(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const [dragX, setDragX] = cx.useState(0);
  const [hovered, setHovered] = cx.useState(false);
  const [pulseDim, setPulseDim] = cx.useState(false);
  const [trans, setTrans] = cx.useState<CardTransition | null>(null);
  const subRef = cx.useRef(false);
  const swipeRef = cx.useRef(createSwipeState());
  const seqRef = cx.useRef(0);
  const lastPulseRef = cx.useRef(0);
  const prevShownRef = cx.useRef<{ game: GameSummary; idx: number; total: number } | null>(null);
  const timersRef = cx.useRef<TimerBag>({ frame: null, settle: null, snap: null });

  if (!subRef.current) {
    subRef.current = true;
    subscribeView("live-card", () => setSnap(getSnapshot()));
  }

  const games = snap.liveCardGames;
  if (games.length === 0) return <div class="w-full h-0 shrink-0 overflow-hidden" />;

  const { activeIdx, current, multiGame, canPrev, canNext, borderClass } =
    resolveActiveCardContext(games, snap.activeCardGameId);

  const scheduleSnapBack = () => {
    timersRef.current.snap = clearTimer(timersRef.current.snap);
    timersRef.current.snap = setTimeout(() => {
      timersRef.current.snap = null;
      setDragX(0);
    }, SNAPBACK_DELAY_MS);
  };

  const launchTransition = (
    prev: { game: GameSummary; idx: number; total: number },
    dir: -1 | 1,
    fromX: number,
  ) => {
    clearAllTimers(timersRef.current);
    const nextSeq = seqRef.current + 1;
    seqRef.current = nextSeq;
    setDragX(0);
    setTrans({
      prevGame: prev.game,
      prevIdx: prev.idx,
      prevTotal: prev.total,
      direction: dir,
      fromX,
      phase: "start",
      seq: nextSeq,
    });
    timersRef.current.frame = setTimeout(() => {
      timersRef.current.frame = null;
      setTrans((cur) => (cur && cur.seq === nextSeq ? { ...cur, phase: "run" } : cur));
    }, FRAME_DELAY_MS);
    timersRef.current.settle = setTimeout(() => {
      timersRef.current.settle = null;
      setTrans((cur) => (cur && cur.seq === nextSeq ? null : cur));
    }, SETTLE_FALLBACK_MS);
  };

  const commitStep = (dir: -1 | 1, fromX: number) => {
    const nextIdx = stepClampedIndex(activeIdx, games.length, dir);
    if (nextIdx === activeIdx) {
      scheduleSnapBack();
      return;
    }
    launchTransition({ game: current, idx: activeIdx, total: games.length }, dir, fromX);
    stepCardIndex(dir);
  };

  if (snap.cardPulseSeq !== lastPulseRef.current) {
    lastPulseRef.current = snap.cardPulseSeq;
    const prev = prevShownRef.current;
    if (prev && prev.game.id !== current.id) launchTransition(prev, snap.cardPulseDir, 0);
  }
  prevShownRef.current = { game: current, idx: activeIdx, total: games.length };

  const handleSettle = () => {
    const seq = seqRef.current;
    timersRef.current.settle = clearTimer(timersRef.current.settle);
    setTrans((cur) => (cur && cur.seq === seq && cur.phase === "run" ? null : cur));
  };

  const handleScroll = (event?: ScrollEventPayload) => {
    const res = consumeWheelGesture(swipeRef.current, event, Date.now(), canPrev, canNext);
    if (res.dir !== 0) {
      commitStep(res.dir, 0);
    } else if (res.bounced && res.previewX !== 0) {
      setDragX(res.previewX);
      scheduleSnapBack();
    }
  };

  const handleMouseMove = (event?: MouseEventPayload) => {
    const offset = moveDragSwipe(swipeRef.current, event, canPrev, canNext);
    if (offset !== null) {
      timersRef.current.snap = clearTimer(timersRef.current.snap);
      setDragX(offset);
    }
  };

  const handleMouseUp = (event?: MouseEventPayload) => {
    const dir = endDragSwipe(swipeRef.current, event, Date.now());
    if (dir !== 0) commitStep(dir, dragX);
    else if (dragX !== 0) setDragX(0);
  };

  const motion = computeActiveMotion(trans, dragX);
  const settleCb = trans?.phase === "run" ? handleSettle : undefined;

  return (
    <div class="w-full h-[42px] max-h-[42px] shrink-0 overflow-hidden flex flex-col justify-end pt-[4px]">
      <div
        class={`relative w-full h-[38px] shrink-0 overflow-hidden rounded-[9px] bg-surface border ${borderClass} hover:bg-surface-hover`}
        onHover={(ev) => {
          const next = extractHoverBool(ev);
          setHovered(next);
          setCardHovered(next);
        }}
        onScroll={multiGame ? handleScroll : undefined}
        onMouseDown={multiGame ? (ev) => beginDragSwipe(swipeRef.current, ev) : undefined}
        onMouseMove={multiGame ? handleMouseMove : undefined}
        onMouseUp={multiGame ? handleMouseUp : undefined}
      >
        <OutgoingSlide
          trans={trans}
          clockNowMs={snap.clockNowMs}
          logoCache={snap.logoCache}
          scoreFlashes={snap.scoreFlashes}
        />

        <Animated
          key={`in-${seqRef.current}`}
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
            clockNowMs={snap.clockNowMs}
            logoCache={snap.logoCache}
            scoreFlashes={snap.scoreFlashes}
            hovered={hovered}
            pulseDim={pulseDim}
            interactive
            onFlipPulse={() => setPulseDim((p) => !p)}
            onOpenScoreboard={() => {
              if (!shouldSuppressClick(swipeRef.current, Date.now())) togglePopover();
            }}
            onStep={(dir) => commitStep(dir, 0)}
          />
        </Animated>
      </div>
    </div>
  );
}
