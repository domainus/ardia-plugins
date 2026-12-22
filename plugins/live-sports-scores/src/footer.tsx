import { command } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import {
  bootStore,
  cycleAutoDismissFinalMins,
  getSnapshot,
  openOnboarding,
  refreshScores,
  restoreAutoPinnedGames,
  subscribeView,
  toggleAutoCycleLiveCard,
  togglePopover,
  triggerCardStepCommand,
} from "./store";

function handleCommandId(id: string): void {
  if (id === "live-sports-scores.toggle") togglePopover();
  else if (id === "live-sports-scores.refresh") void refreshScores(true);
  else if (id === "live-sports-scores.setup") openOnboarding();
  else if (id === "live-sports-scores.next") triggerCardStepCommand(1);
  else if (id === "live-sports-scores.prev") triggerCardStepCommand(-1);
  else if (id === "live-sports-scores.restore-pins") void restoreAutoPinnedGames();
  else if (id === "live-sports-scores.toggle-cycle") void toggleAutoCycleLiveCard();
  else if (id === "live-sports-scores.cycle-auto-dismiss") void cycleAutoDismissFinalMins();
}

export default function LiveSportsFooterOverlay(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const mountedRef = cx.useRef(false);

  if (!mountedRef.current) {
    mountedRef.current = true;
    command.on((e: { command: string }) => handleCommandId(e.command));
    fired.on((e: { command: string }) => handleCommandId(e.command));
    subscribeView("footer", () => setSnap(getSnapshot()));
    void bootStore();
  }

  const anyOpen = snap.onboardingOpen || snap.popoverOpen;
  const hasLive = snap.games.some((g) => g.phase === "live");
  const needsSetup = snap.ready && !snap.prefs.onboarded;
  const hasError = Boolean(snap.error);
  const cornerClass =
    snap.prefs.footerCorner === "far-right" ? "right-[0px]" : "right-[32px]";
  const stateClass = anyOpen
    ? "bg-surface-hover opacity-100"
    : "opacity-85 hover:opacity-100 hover:bg-surface-hover";
  const dotClass = needsSetup
    ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-accent"
    : hasError
      ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-warning"
      : hasLive
        ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-danger"
        : null;

  return (
    <div
      class={`absolute ${cornerClass} bottom-[8px] flex flex-row items-center justify-center size-7 rounded-[8px] cursor-pointer ${stateClass}`}
      onClick={togglePopover}
    >
      <Icon name={anyOpen ? "sportscourt.fill" : "sportscourt"} size={15} color="foreground" />
      {dotClass ? <div class={dotClass} /> : null}
    </div>
  );
}
