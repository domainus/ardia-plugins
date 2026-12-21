import type { ViewContext } from "ardia/ui";
import { ScoreboardPanel } from "./scoreboard";
import {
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

  return (
    <ScoreboardPanel
      snap={snap}
      compact={false}
      onSelectLeague={selectLeagueFilter}
      onTogglePin={(id) => void togglePinGame(id)}
      onOpenGame={(url) => void openGameInTab(url)}
      onRefresh={() => void refreshScores()}
      onOpenSetup={openOnboarding}
    />
  );
}
