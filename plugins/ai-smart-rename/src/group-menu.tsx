import type { ViewContext } from "ardia/ui";
import { renameFolderById, runExclusive } from "./controller";
import { extractTargetId } from "./rename";
import { MenuActionRow } from "./menu-row";

export default function GroupSmartRenameMenuItem(
  props: Record<string, unknown>,
  cx: ViewContext<Record<string, unknown>>,
) {
  const [busy, setBusy] = cx.useState<boolean>(false);
  const targetId = extractTargetId(props, "group");

  return (
    <MenuActionRow
      label="AI Smart Rename Folder"
      busy={busy}
      onClick={() => {
        setBusy(true);
        runExclusive(() => renameFolderById(targetId))
          .catch(() => {})
          .finally(() => setBusy(false));
      }}
    />
  );
}
