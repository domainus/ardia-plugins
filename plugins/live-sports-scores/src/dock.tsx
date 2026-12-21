import type { ViewContext } from "ardia/ui";
import { OnboardingWizard } from "./onboarding";
import { ScoreboardPanel } from "./scoreboard";
import {
  closeOverlays,
  completeOnboarding,
  ensureLeagueTeams,
  getSnapshot,
  openGameInTab,
  openOnboarding,
  refreshScores,
  selectDateSlate,
  selectLeagueFilter,
  subscribeView,
  toggleFavoriteTeam,
  togglePinGame,
} from "./store";

export default function LiveSportsDock(_props: unknown, cx: ViewContext) {
  const [snap, setSnap] = cx.useState(() => getSnapshot());
  const subRef = cx.useRef(false);

  if (!subRef.current) {
    subRef.current = true;
    subscribeView("dock", () => setSnap(getSnapshot()));
  }

  if (snap.onboardingOpen) {
    return (
      <OnboardingWizard
        initialPrefs={snap.prefs}
        teamsByLeague={snap.teamsByLeague}
        loadingTeams={snap.loadingTeams}
        teamErrors={snap.teamErrors}
        onLoadLeagueTeams={(league, retry) => void ensureLeagueTeams(league, retry)}
        onFinish={(edits) => void completeOnboarding(edits)}
        onCancel={closeOverlays}
      />
    );
  }

  return (
    <ScoreboardPanel
      snap={snap}
      onSelectLeague={selectLeagueFilter}
      onSelectSlate={(slate) => void selectDateSlate(slate)}
      onTogglePin={(id) => void togglePinGame(id)}
      onToggleFavoriteTeam={(key) => void toggleFavoriteTeam(key)}
      onOpenGame={(url) => void openGameInTab(url)}
      onRefresh={() => {
        if (snap.selectedSlate === "today") void refreshScores(true);
        else void selectDateSlate(snap.selectedSlate);
      }}
      onOpenSetup={openOnboarding}
      onClose={closeOverlays}
    />
  );
}
