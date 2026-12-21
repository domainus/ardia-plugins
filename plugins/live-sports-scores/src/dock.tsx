import type { ViewContext } from "ardia/ui";
import { OnboardingWizard } from "./onboarding";
import { ScoreboardPanel } from "./scoreboard";
import {
  closeOverlays,
  completeOnboarding,
  getSnapshot,
  openGameInTab,
  openOnboarding,
  refreshScores,
  selectLeagueFilter,
  subscribe,
  togglePinGame,
} from "./store";

export default function LiveSportsDock(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const subRef = cx.useRef(false);

  if (!subRef.current) {
    subRef.current = true;
    subscribe(() => setSnap(getSnapshot()));
  }

  if (snap.onboardingOpen) {
    return (
      <OnboardingWizard
        initialPrefs={snap.prefs}
        onFinish={(next) => void completeOnboarding(next)}
        onCancel={closeOverlays}
      />
    );
  }

  return (
    <ScoreboardPanel
      snap={snap}
      onSelectLeague={selectLeagueFilter}
      onTogglePin={(id) => void togglePinGame(id)}
      onOpenGame={(url) => void openGameInTab(url)}
      onRefresh={() => void refreshScores()}
      onOpenSetup={openOnboarding}
      onClose={closeOverlays}
    />
  );
}
