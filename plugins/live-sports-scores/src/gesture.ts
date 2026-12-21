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
  cooldownUntil: number;
  dragStart: { x: number; y: number } | null;
  suppressClickUntil: number;
}

const LINE_TO_PX = 28;
const WHEEL_THRESHOLD_PX = 26;
const WHEEL_RESET_MS = 180;
const WHEEL_COOLDOWN_MS = 320;
const DRAG_THRESHOLD_PX = 24;
const CLICK_SUPPRESS_MS = 220;

export function createSwipeState(): SwipeState {
  return {
    accumDx: 0,
    lastScrollAt: 0,
    cooldownUntil: 0,
    dragStart: null,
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

export function consumeWheelSwipe(
  state: SwipeState,
  event: ScrollEventPayload | undefined,
  nowMs: number,
): -1 | 0 | 1 {
  if (!event || nowMs < state.cooldownUntil) {
    state.accumDx = 0;
    return 0;
  }
  const scale = event.unit === "lines" ? LINE_TO_PX : 1;
  const sx = (typeof event.dx === "number" ? event.dx : 0) * scale;
  const sy = (typeof event.dy === "number" ? event.dy : 0) * scale;
  if (sx === 0 || Math.abs(sx) <= Math.abs(sy) * 0.85) return 0;

  if (nowMs - state.lastScrollAt > WHEEL_RESET_MS) state.accumDx = 0;
  state.accumDx += sx;
  state.lastScrollAt = nowMs;

  if (Math.abs(state.accumDx) < WHEEL_THRESHOLD_PX) return 0;
  const dir: -1 | 1 = state.accumDx < 0 ? 1 : -1;
  state.accumDx = 0;
  state.cooldownUntil = nowMs + WHEEL_COOLDOWN_MS;
  return dir;
}

export function beginDragSwipe(
  state: SwipeState,
  event: MouseEventPayload | undefined,
): void {
  if (typeof event?.x === "number" && typeof event?.y === "number") {
    state.dragStart = { x: event.x, y: event.y };
  }
}

export function endDragSwipe(
  state: SwipeState,
  event: MouseEventPayload | undefined,
  nowMs: number,
): -1 | 0 | 1 {
  const start = state.dragStart;
  state.dragStart = null;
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
