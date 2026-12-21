import { command } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import { OnboardingWizard } from "./onboarding";
import { ScoreboardPanel } from "./scoreboard";
import {
  bootStore,
  closeOverlays,
  completeOnboarding,
  getSnapshot,
  openGameInTab,
  openOnboarding,
  refreshScores,
  selectLeagueFilter,
  subscribe,
  togglePinGame,
  togglePopover,
} from "./store";

let commandsWired = false;

function handleCommandId(id: string): void {
  if (id === "live-sports-scores.toggle") togglePopover();
  else if (id === "live-sports-scores.refresh") void refreshScores();
  else if (id === "live-sports-scores.setup") openOnboarding();
}

function ensureCommandsWired(): void {
  if (commandsWired) return;
  commandsWired = true;
  command.on((e: { command: string }) => handleCommandId(e.command));
  fired.on((e: { command: string }) => handleCommandId(e.command));
}

function SportsFooterButton(props: {
  cornerClass: string;
  hasLive: boolean;
  needsSetup: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const stateClass = props.active
    ? "bg-surface-hover opacity-100"
    : "opacity-85 hover:opacity-100 hover:bg-surface-hover";

  const dotClass = props.needsSetup
    ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-accent"
    : props.hasLive
      ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-danger"
      : null;

  return (
    <div
      class={`absolute ${props.cornerClass} bottom-[8px] flex flex-row items-center justify-center size-7 rounded-[8px] cursor-pointer ${stateClass}`}
      onClick={props.onClick}
    >
      <Icon name="sportscourt" size={15} color="foreground" />
      {dotClass ? <div class={dotClass} /> : null}
    </div>
  );
}

export default function LiveSportsFooterOverlay(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const mountedRef = cx.useRef(false);

  if (!mountedRef.current) {
    mountedRef.current = true;
    ensureCommandsWired();
    subscribe(() => setSnap(getSnapshot()));
    void bootStore();
  }

  const anyOpen = snap.onboardingOpen || snap.popoverOpen;
  const hasLive = snap.games.some((g) => g.phase === "live");
  const needsSetup = snap.ready && !snap.prefs.onboarded;
  const cornerClass =
    snap.prefs.footerCorner === "far-right" ? "right-[0px]" : "right-[32px]";

  if (!anyOpen) {
    return (
      <SportsFooterButton
        cornerClass={cornerClass}
        hasLive={hasLive}
        needsSetup={needsSetup}
        active={false}
        onClick={togglePopover}
      />
    );
  }

  return (
    <div class="absolute inset-0">
      <div class="absolute inset-0" onClick={closeOverlays} />

      {snap.onboardingOpen ? (
        <div class="absolute bottom-[44px] left-[8px] right-[8px]">
          <OnboardingWizard
            initialPrefs={snap.prefs}
            onFinish={(next) => void completeOnboarding(next)}
            onCancel={closeOverlays}
          />
        </div>
      ) : (
        <div class="absolute bottom-[44px] left-[8px] right-[8px]">
          <ScoreboardPanel
            snap={snap}
            compact
            onSelectLeague={selectLeagueFilter}
            onTogglePin={(id) => void togglePinGame(id)}
            onOpenGame={(url) => void openGameInTab(url)}
            onRefresh={() => void refreshScores()}
            onOpenSetup={openOnboarding}
            onClose={closeOverlays}
          />
        </div>
      )}

      <SportsFooterButton
        cornerClass={cornerClass}
        hasLive={hasLive}
        needsSetup={needsSetup}
        active
        onClick={togglePopover}
      />
    </div>
  );
}
