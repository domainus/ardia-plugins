import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import {
  getPanelSnapshot,
  loadIconSlotState,
  subscribePanel,
  togglePanel,
} from "./controller";
import type { PanelSnapshot } from "./controller";

export default function AiSmartRenameFooterIcon(
  _props: Record<string, never>,
  cx: ViewContext<Record<string, never>>,
) {
  const [snap, setSnap] = cx.useState<PanelSnapshot>(() => getPanelSnapshot());
  const wired = cx.useRef<boolean>(false);

  if (!wired.current) {
    wired.current = true;
    subscribePanel(() => setSnap(getPanelSnapshot()));
    void loadIconSlotState();
  }

  if (snap.iconSlot === "hidden") return null;

  const rightClass = snap.iconSlot === "second" ? "right-[32px]" : "right-[64px]";
  const stateClass = snap.panelOpen
    ? "bg-surface-hover opacity-100"
    : "opacity-85 hover:opacity-100 hover:bg-surface-hover";
  const iconColor = snap.panelOpen || snap.batchBusy || snap.busyId ? "accent" : "foreground";

  return (
    <div
      class={`absolute ${rightClass} bottom-[8px] flex flex-row items-center justify-center size-7 rounded-[8px] cursor-pointer ${stateClass}`}
      onClick={() => void togglePanel()}
    >
      <Icon name="sparkles" size={15} color={iconColor} />
    </div>
  );
}
