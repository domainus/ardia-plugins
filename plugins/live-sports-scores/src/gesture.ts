export interface ScrollEventPayload {
  dx?: number;
  dy?: number;
  unit?: "pixels" | "lines";
}

export interface MouseEventPayload {
  x?: number;
  y?: number;
  clickCount?: number;
}

export interface SwipeState {
  accumDx: number;
  lastScrollAt: number;
  lastCommitAt: number;
  lastCommittedDir: -1 | 0 | 1;
  cooldownUntil: number;
  momentumTail: boolean;
  lastRawEventAt: number;
  dragStart: { x: number; y: number } | null;
  lastDragOffset: number;
  suppressClickUntil: number;
}

export interface SwipeStepOutcome {
  dir: -1 | 0 | 1;
  previewX: number;
  bounced: boolean;
}

const LINE_TO_PX = 28;
const WHEEL_THRESHOLD_PX = 26;
const WHEEL_RESET_MS = 180;
const SAME_DIR_COOLDOWN_MS = 420;
const REVERSE_DIR_COOLDOWN_MS = 160;
const MOMENTUM_SILENCE_MS = 95;
const MOMENTUM_MAX_MS = 900;
const DRAG_THRESHOLD_PX = 24;
const CLICK_SUPPRESS_MS = 220;
const MAX_PULL_PX = 26;
const MAX_RUBBER_BAND_PX = 10;

export function createSwipeState(): SwipeState {
  return {
    accumDx: 0,
    lastScrollAt: 0,
    lastCommitAt: 0,
    lastCommittedDir: 0,
    cooldownUntil: 0,
    momentumTail: false,
    lastRawEventAt: 0,
    dragStart: null,
    lastDragOffset: 0,
    suppressClickUntil: 0,
  };
}

export function stepClampedIndex(
  current: number,
  length: number,
  delta: number,
): number {
  if (length <= 1) return 0;
  return Math.max(0, Math.min(length - 1, current + delta));
}

export function rubberBandOffset(rawDx: number, canMove: boolean): number {
  if (rawDx === 0) return 0;
  const sign = rawDx < 0 ? -1 : 1;
  const mag = Math.abs(rawDx);
  const cap = canMove ? MAX_PULL_PX : MAX_RUBBER_BAND_PX;
  const curve = canMove ? 0.65 : 0.28;
  return Math.round(sign * ((mag * curve * cap) / (mag * curve + cap)));
}

export function canSwipeDir(
  rawDx: number,
  canPrev: boolean,
  canNext: boolean,
): boolean {
  if (rawDx < 0) return canNext;
  if (rawDx > 0) return canPrev;
  return false;
}

function normalizeHorizontalWheel(event: ScrollEventPayload | undefined): number {
  if (!event) return 0;
  const scale = event.unit === "lines" ? LINE_TO_PX : 1;
  const sx = (typeof event.dx === "number" ? event.dx : 0) * scale;
  const sy = (typeof event.dy === "number" ? event.dy : 0) * scale;
  if (sx === 0 || Math.abs(sx) <= Math.abs(sy) * 0.85) return 0;
  return sx;
}

function shouldSuppressWheelForMomentum(
  state: SwipeState,
  incomingDir: -1 | 1,
  nowMs: number,
): boolean {
  const sinceCommit = nowMs - state.lastCommitAt;
  if (state.lastCommittedDir !== 0 && incomingDir !== state.lastCommittedDir) {
    // Opposite-direction swipe is deliberate, never inertia — only enforce short bounce guard
    if (sinceCommit < REVERSE_DIR_COOLDOWN_MS) return true;
    state.momentumTail = false;
    state.cooldownUntil = 0;
    return false;
  }
  if (nowMs < state.cooldownUntil) {
    state.lastRawEventAt = nowMs;
    return true;
  }
  if (!state.momentumTail) return false;
  if (sinceCommit < MOMENTUM_MAX_MS && nowMs - state.lastRawEventAt < MOMENTUM_SILENCE_MS) {
    state.lastRawEventAt = nowMs;
    return true;
  }
  state.momentumTail = false;
  return false;
}

export function consumeWheelGesture(
  state: SwipeState,
  event: ScrollEventPayload | undefined,
  nowMs: number,
  canPrev: boolean,
  canNext: boolean,
): SwipeStepOutcome {
  const sx = normalizeHorizontalWheel(event);
  if (sx === 0) return { dir: 0, previewX: 0, bounced: false };

  const incomingDir: -1 | 1 = sx < 0 ? 1 : -1;
  if (shouldSuppressWheelForMomentum(state, incomingDir, nowMs)) {
    state.accumDx = 0;
    return { dir: 0, previewX: 0, bounced: false };
  }

  if (nowMs - state.lastScrollAt > WHEEL_RESET_MS) state.accumDx = 0;
  // Reset accumulator immediately when user reverses horizontal direction mid-gesture
  if (state.accumDx !== 0 && (state.accumDx < 0) !== (sx < 0)) state.accumDx = 0;
  state.accumDx += sx;
  state.lastScrollAt = nowMs;
  state.lastRawEventAt = nowMs;

  const canMove = canSwipeDir(state.accumDx, canPrev, canNext);
  const previewX = rubberBandOffset(state.accumDx, canMove);
  if (Math.abs(state.accumDx) < WHEEL_THRESHOLD_PX) {
    return { dir: 0, previewX, bounced: false };
  }

  const dir: -1 | 1 = state.accumDx < 0 ? 1 : -1;
  state.accumDx = 0;
  state.lastCommitAt = nowMs;
  state.lastCommittedDir = dir;
  state.cooldownUntil = nowMs + SAME_DIR_COOLDOWN_MS;
  state.momentumTail = true;
  if (!canMove) return { dir: 0, previewX, bounced: true };
  return { dir, previewX, bounced: false };
}

export function consumeWheelSwipe(
  state: SwipeState,
  event: ScrollEventPayload | undefined,
  nowMs: number,
): -1 | 0 | 1 {
  return consumeWheelGesture(state, event, nowMs, true, true).dir;
}

export function beginDragSwipe(
  state: SwipeState,
  event: MouseEventPayload | undefined,
): void {
  if (typeof event?.x === "number" && typeof event?.y === "number") {
    state.dragStart = { x: event.x, y: event.y };
    state.lastDragOffset = 0;
  }
}

export function moveDragSwipe(
  state: SwipeState,
  event: MouseEventPayload | undefined,
  canPrev: boolean,
  canNext: boolean,
): number | null {
  const start = state.dragStart;
  if (!start || typeof event?.x !== "number" || typeof event?.y !== "number") {
    return null;
  }
  const dx = event.x - start.x;
  const dy = event.y - start.y;
  if (Math.abs(dx) < 4 || Math.abs(dx) <= Math.abs(dy)) return null;
  const nextOffset = rubberBandOffset(dx, canSwipeDir(dx, canPrev, canNext));
  if (Math.abs(nextOffset - state.lastDragOffset) < 3) return null;
  state.lastDragOffset = nextOffset;
  return nextOffset;
}

export function endDragSwipe(
  state: SwipeState,
  event: MouseEventPayload | undefined,
  nowMs: number,
): -1 | 0 | 1 {
  const start = state.dragStart;
  state.dragStart = null;
  state.lastDragOffset = 0;
  if (!start || typeof event?.x !== "number" || typeof event?.y !== "number") {
    return 0;
  }
  const dx = event.x - start.x;
  const dy = event.y - start.y;
  if (Math.abs(dx) < DRAG_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy) * 1.2) {
    return 0;
  }
  state.suppressClickUntil = nowMs + CLICK_SUPPRESS_MS;
  return dx < 0 ? 1 : -1;
}

export function shouldSuppressClick(state: SwipeState, nowMs: number): boolean {
  return nowMs < state.suppressClickUntil;
}

export function extractHoverBool(event: unknown): boolean {
  if (typeof event === "boolean") return event;
  if (event && typeof event === "object") {
    const obj = event as { hovered?: unknown; hover?: unknown };
    if (typeof obj.hovered === "boolean") return obj.hovered;
    if (typeof obj.hover === "boolean") return obj.hover;
  }
  return false;
}
