import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import {
  cleanAllFolders,
  cleanAllPinnedSites,
  closePanel,
  getPanelSnapshot,
  refreshPanelData,
  renameFolderById,
  renameTabById,
  renameTabsInFolder,
  runExclusive,
  subscribePanel,
  toggleLanguage,
  undoLastRename,
} from "./controller";
import type { PanelSnapshot } from "./controller";
import { hostOf } from "./rename";

type FilterKind = "folders" | "pinned" | "tabs";

function FilterPill(props: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  const cls = props.active
    ? "bg-surface-hover text-foreground border-border"
    : "bg-background text-muted hover:bg-surface-hover border-border";
  return (
    <div
      class={`flex-1 flex flex-row items-center justify-center gap-1 px-2 py-1.5 rounded-[8px] border cursor-pointer ${cls}`}
      onClick={props.onClick}
    >
      <div class="text-[11px] font-medium whitespace-nowrap">{props.label}</div>
      <div class="text-[10px] text-subtle">{props.count}</div>
    </div>
  );
}

function QuickActionButton(props: {
  label: string;
  icon: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const stateCls = props.disabled
    ? "opacity-45 cursor-default"
    : "hover:bg-surface-hover cursor-pointer";
  return (
    <div
      class={`flex-1 flex flex-row items-center justify-center gap-1 px-2 py-1.5 rounded-[8px] bg-background border border-border ${stateCls}`}
      onClick={() => {
        if (!props.disabled) props.onClick();
      }}
    >
      <Icon name={props.icon} size={11} color="foreground" />
      <div class="text-[11px] font-medium text-foreground whitespace-nowrap">{props.label}</div>
    </div>
  );
}

function RenameRow(props: {
  icon: string;
  title: string;
  subtitle: string;
  busy: boolean;
  disabled: boolean;
  onRename: () => void;
}) {
  const btnCls = props.disabled
    ? "opacity-45 cursor-default"
    : "hover:bg-surface-hover cursor-pointer";
  return (
    <div class="flex flex-row items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] bg-background border border-border">
      <div class="flex flex-row items-center gap-2 min-w-0 flex-1">
        <Icon name={props.icon} size={13} color="muted" />
        <div class="flex flex-col min-w-0 flex-1">
          <div class="text-xs font-medium text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
            {props.title}
          </div>
          <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
            {props.subtitle}
          </div>
        </div>
      </div>
      <div
        class={`flex flex-row items-center gap-1 px-2 py-1 rounded-[7px] bg-surface border border-border shrink-0 ${btnCls}`}
        onClick={() => {
          if (!props.disabled) props.onRename();
        }}
      >
        <Icon name="sparkles" size={11} color={props.busy ? "accent" : "foreground"} />
        <div class="text-[11px] font-medium text-foreground whitespace-nowrap">
          {props.busy ? "…" : "Rename"}
        </div>
      </div>
    </div>
  );
}

function FolderCard(props: {
  title: string;
  subtitle: string;
  tabCount: number;
  folderBusy: boolean;
  tabsBusy: boolean;
  disabled: boolean;
  onRenameFolder: () => void;
  onRenameTabs: () => void;
}) {
  const btnCls = props.disabled
    ? "opacity-45 cursor-default"
    : "hover:bg-surface-hover cursor-pointer";
  const tabsLabel = props.tabsBusy
    ? "Renaming…"
    : `Rename ${props.tabCount} Tab${props.tabCount === 1 ? "" : "s"}`;
  return (
    <div class="flex flex-col gap-1.5 px-2.5 py-2 rounded-[10px] bg-background border border-border">
      <div class="flex flex-row items-center justify-between gap-2 min-w-0">
        <div class="flex flex-row items-center gap-2 min-w-0 flex-1">
          <Icon name="folder" size={13} color="muted" />
          <div class="text-xs font-medium text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
            {props.title}
          </div>
        </div>
        <div class="text-[10px] text-muted whitespace-nowrap shrink-0">{props.subtitle}</div>
      </div>
      <div class="flex flex-row items-center gap-1.5">
        <div
          class={`flex-1 flex flex-row items-center justify-center gap-1 px-2 py-1 rounded-[7px] bg-surface border border-border ${btnCls}`}
          onClick={() => {
            if (!props.disabled) props.onRenameFolder();
          }}
        >
          <Icon name="sparkles" size={11} color={props.folderBusy ? "accent" : "foreground"} />
          <div class="text-[11px] font-medium text-foreground whitespace-nowrap">
            {props.folderBusy ? "Renaming…" : "Rename Folder"}
          </div>
        </div>
        <div
          class={`flex-1 flex flex-row items-center justify-center gap-1 px-2 py-1 rounded-[7px] bg-surface border border-border ${btnCls}`}
          onClick={() => {
            if (!props.disabled) props.onRenameTabs();
          }}
        >
          <Icon name="sparkles" size={11} color={props.tabsBusy ? "accent" : "foreground"} />
          <div class="text-[11px] font-medium text-foreground whitespace-nowrap">{tabsLabel}</div>
        </div>
      </div>
    </div>
  );
}

function renderListItems(snap: PanelSnapshot, filter: FilterKind) {
  const anyBusy = snap.batchBusy || snap.busyId !== null;
  if (filter === "folders") {
    if (snap.folders.length === 0) {
      return (
        <div class="px-3 py-6 text-center text-xs text-muted">
          No folders or tab groups in this window.
        </div>
      );
    }
    return snap.folders.map((folder) => {
      const tags = [
        `${folder.tabs.length} tab${folder.tabs.length === 1 ? "" : "s"}`,
        ...(folder.pinned ? ["Pinned"] : []),
        ...(folder.autoNamed ? ["Auto"] : []),
      ];
      return (
        <FolderCard
          key={folder.id}
          title={folder.label || folder.name || "Untitled Folder"}
          subtitle={tags.join(" · ")}
          tabCount={folder.tabs.length}
          folderBusy={snap.busyId === folder.id}
          tabsBusy={snap.busyId === `${folder.id}:tabs`}
          disabled={anyBusy}
          onRenameFolder={() => void runExclusive(() => renameFolderById(folder.id, true))}
          onRenameTabs={() => void runExclusive(() => renameTabsInFolder(folder.id, true))}
        />
      );
    });
  }

  const list = filter === "pinned" ? snap.pinnedTabs : snap.openTabs;
  if (list.length === 0) {
    return (
      <div class="px-3 py-6 text-center text-xs text-muted">
        {filter === "pinned" ? "No pinned sites in this window." : "No open tabs in this window."}
      </div>
    );
  }
  return list.map((tab) => (
    <RenameRow
      key={tab.id}
      icon={filter === "pinned" ? "pin" : "globe"}
      title={tab.title || hostOf(tab.url) || "Untitled"}
      subtitle={hostOf(tab.url) || tab.url}
      busy={snap.busyId === tab.id}
      disabled={anyBusy}
      onRename={() => void runExclusive(() => renameTabById(tab.id, true))}
    />
  ));
}

export default function AiSmartRenamePanel(
  _props: Record<string, never>,
  cx: ViewContext<Record<string, never>>,
) {
  const [snap, setSnap] = cx.useState<PanelSnapshot>(() => getPanelSnapshot());
  const [filter, setFilter] = cx.useState<FilterKind>("folders");
  const wired = cx.useRef<boolean>(false);

  if (!wired.current) {
    wired.current = true;
    subscribePanel(() => setSnap(getPanelSnapshot()));
    void refreshPanelData();
  }

  const anyBusy = snap.batchBusy || snap.busyId !== null;
  const langLabel = snap.languageMode === "english" ? "EN" : "Orig";

  return (
    <div class="h-full w-full flex flex-col bg-surface text-foreground">
      <div class="flex flex-row items-center justify-between gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5 min-w-0">
          <Icon name="sparkles" size={14} color="foreground" />
          <div class="text-xs font-semibold text-foreground whitespace-nowrap">
            AI Smart Rename
          </div>
        </div>
        <div class="flex flex-row items-center gap-1 shrink-0">
          <div
            class="px-2 py-0.5 rounded-[6px] bg-background border border-border hover:bg-surface-hover cursor-pointer text-[10px] font-medium text-foreground"
            onClick={() => void toggleLanguage(true)}
          >
            {langLabel}
          </div>
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer"
            onClick={() => void refreshPanelData(null)}
          >
            <Icon name="arrow.clockwise" size={12} color="foreground" />
          </div>
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer"
            onClick={() => void closePanel()}
          >
            <Icon name="xmark" size={12} color="foreground" />
          </div>
        </div>
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-col gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5">
          <QuickActionButton
            label="Clean Folders"
            icon="sparkles"
            disabled={anyBusy}
            onClick={() => void runExclusive(() => cleanAllFolders(true))}
          />
          <QuickActionButton
            label="Clean Pinned"
            icon="sparkles"
            disabled={anyBusy}
            onClick={() => void runExclusive(() => cleanAllPinnedSites(true))}
          />
          <QuickActionButton
            label="Undo"
            icon="arrow.uturn.backward"
            disabled={anyBusy || !snap.canUndo}
            onClick={() => void runExclusive(() => undoLastRename(true))}
          />
        </div>

        <div class="flex flex-row items-center gap-1.5">
          <FilterPill
            label="Folders"
            count={snap.folders.length}
            active={filter === "folders"}
            onClick={() => setFilter("folders")}
          />
          <FilterPill
            label="Pinned"
            count={snap.pinnedTabs.length}
            active={filter === "pinned"}
            onClick={() => setFilter("pinned")}
          />
          <FilterPill
            label="Tabs"
            count={snap.openTabs.length}
            active={filter === "tabs"}
            onClick={() => setFilter("tabs")}
          />
        </div>
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex-1 min-h-0 overflow-y-scroll flex flex-col gap-1.5 px-3 py-2.5">
        {renderListItems(snap, filter)}
      </div>

      {snap.lastMessage ? (
        <div class="flex flex-col">
          <div class="h-[1px] w-full bg-border" />
          <div class="px-3 py-2 text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
            {snap.lastMessage}
          </div>
        </div>
      ) : null}
    </div>
  );
}
