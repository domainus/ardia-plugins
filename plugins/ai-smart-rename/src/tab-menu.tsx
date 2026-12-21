import type { ViewContext } from "ardia/ui";
import { renameTabById, runExclusive } from "./controller";
import { extractTargetId } from "./rename";
import { MenuActionRow } from "./menu-row";

export default function TabSmartRenameMenuItem(
  props: Record<string, unknown>,
  cx: ViewContext<Record<string, unknown>>,
) {
  const [busy, setBusy] = cx.useState<boolean>(false);
  const targetId = extractTargetId(props, "tab");

  return (
    <MenuActionRow
      label="AI Smart Rename"
      busy={busy}
      onClick={() => {
        setBusy(true);
        runExclusive(() => renameTabById(targetId))
          .catch(() => {})
          .finally(() => setBusy(false));
      }}
    />
  );
}
