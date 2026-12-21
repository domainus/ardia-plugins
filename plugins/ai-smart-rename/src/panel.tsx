import type { ViewContext } from "ardia/ui";
import { Icon, TextInput } from "ardia/widgets";
import {
  cleanAllFolders,
  cleanAllPinnedSites,
  closePanel,
  cycleNamingStyle,
  getPanelSnapshot,
  refreshPanelData,
  renameFolderById,
  renameTabById,
  renameTabsInFolder,
  resetFolderName,
  resetTabTitle,
  runExclusive,
  setFolderStyle,
  styleFolderById,
  subscribePanel,
  toggleAutoStripBadges,
  toggleLanguage,
  toggleLock,
  undoLastRename,
} from "./controller";
import type { LlmHealthState, PanelSnapshot } from "./controller";
import {
  hasNonAscii,
  hostOf,
  isMessySiteTitle,
  matchesSearchQuery,
  shouldCleanFolder,
} from "./rename";
import type { NamingStyle } from "./rename";
import { FolderCard, TabRow } from "./panel-rows";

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

function styleLabelFor(style: NamingStyle): string {
  if (style === "with-site") return "Site";
  if (style === "minimal") return "Min";
  return "Concise";
}

function llmDotClass(status: LlmHealthState): string {
  if (status === "online") return "bg-success";
  if (status === "offline") return "bg-warning";
  return "bg-subtle";
}

function extractInputText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const obj = value as { value?: unknown; text?: unknown; target?: { value?: unknown } };
    if (typeof obj.value === "string") return obj.value;
    if (typeof obj.text === "string") return obj.text;
    if (typeof obj.target?.value === "string") return obj.target.value;
  }
  return "";
}

function renderFolderList(
  snap: PanelSnapshot,
  query: string,
  messyOnly: boolean,
  expandedId: string | null,
  onToggleExpand: (id: string) => void,
) {
  const anyBusy = snap.batchBusy || snap.busyId !== null;
  const lockedSet = new Set(snap.lockedIds);
  const customSet = new Set(snap.customTitledIds);
  const folders = snap.folders.filter((f) => {
    if (messyOnly && !shouldCleanFolder(f, snap.languageMode)) return false;
    const hay = `${f.label} ${f.name} ${f.tabs.map((t) => `${t.title} ${hostOf(t.url)}`).join(" ")}`;
    return matchesSearchQuery(hay, query);
  });

  if (folders.length === 0) {
    return (
      <div class="px-3 py-6 text-center text-xs text-muted">
        {query || messyOnly ? "No matching folders." : "No folders or tab groups in this window."}
      </div>
    );
  }

  return folders.map((folder) => {
    const tabsBusy = snap.busyId === `${folder.id}:tabs`;
    const progressText =
      tabsBusy && snap.progress && snap.progress.total > 0
        ? `${snap.progress.done}/${snap.progress.total}…`
        : null;
    return (
      <FolderCard
        key={folder.id}
        folder={folder}
        expanded={expandedId === folder.id}
        locked={lockedSet.has(folder.id)}
        diff={snap.recentDiffs[folder.id]}
        folderBusy={snap.busyId === folder.id}
        tabsBusy={tabsBusy}
        styleBusy={snap.busyId === `${folder.id}:style`}
        progressText={progressText}
        disabled={anyBusy}
        lockedSet={lockedSet}
        customSet={customSet}
        recentDiffs={snap.recentDiffs}
        busyId={snap.busyId}
        onToggleExpand={() => onToggleExpand(folder.id)}
        onToggleLock={() => void toggleLock(folder.id)}
        onResetFolder={() => void runExclusive(() => resetFolderName(folder.id, true))}
        onRenameFolder={() => void runExclusive(() => renameFolderById(folder.id, true))}
        onRenameTabs={() => void runExclusive(() => renameTabsInFolder(folder.id, true))}
        onStyleFolder={() => void runExclusive(() => styleFolderById(folder.id, true))}
        onPickFolderIcon={(icon) => void runExclusive(() => setFolderStyle(folder.id, { icon }, true))}
        onRenameTab={(id) => void runExclusive(() => renameTabById(id, true))}
        onResetTab={(id) => void runExclusive(() => resetTabTitle(id, true))}
        onToggleTabLock={(id) => void toggleLock(id)}
      />
    );
  });
}

function renderTabList(
  snap: PanelSnapshot,
  filter: "pinned" | "tabs",
  query: string,
  messyOnly: boolean,
) {
  const anyBusy = snap.batchBusy || snap.busyId !== null;
  const lockedSet = new Set(snap.lockedIds);
  const customSet = new Set(snap.customTitledIds);
  const source = filter === "pinned" ? snap.pinnedTabs : snap.openTabs;
  const list = source.filter((t) => {
    if (
      messyOnly &&
      !isMessySiteTitle(t.title) &&
      !(snap.languageMode === "english" && hasNonAscii(t.title))
    ) {
      return false;
    }
    return matchesSearchQuery(`${t.title} ${hostOf(t.url)}`, query);
  });

  if (list.length === 0) {
    return (
      <div class="px-3 py-6 text-center text-xs text-muted">
        {query || messyOnly
          ? "No matching tabs."
          : filter === "pinned"
            ? "No pinned sites in this window."
            : "No open tabs in this window."}
      </div>
    );
  }

  return list.map((tab) => (
    <TabRow
      key={tab.id}
      tab={tab}
      icon={filter === "pinned" ? "pin" : "globe"}
      locked={lockedSet.has(tab.id)}
      hasCustomTitle={customSet.has(tab.id)}
      diff={snap.recentDiffs[tab.id]}
      busy={snap.busyId === tab.id}
      disabled={anyBusy}
      onRename={() => void runExclusive(() => renameTabById(tab.id, true))}
      onReset={() => void runExclusive(() => resetTabTitle(tab.id, true))}
      onToggleLock={() => void toggleLock(tab.id)}
    />
  ));
}

function ToggleChip(props: { label: string; active: boolean; onClick: () => void }) {
  const cls = props.active
    ? "bg-surface-hover text-foreground border-border"
    : "bg-background text-muted hover:bg-surface-hover border-border";
  return (
    <div
      class={`px-2 py-1 rounded-[7px] border cursor-pointer text-[10px] font-medium whitespace-nowrap ${cls}`}
      onClick={props.onClick}
    >
      {props.label}
    </div>
  );
}

function PanelHeader(props: { snap: PanelSnapshot }) {
  const { snap } = props;
  const langLabel = snap.languageMode === "english" ? "EN" : "Orig";
  return (
    <div class="flex flex-row items-center justify-between gap-1.5 px-3 py-2.5">
      <div class="flex flex-row items-center gap-1.5 min-w-0">
        <Icon name="sparkles" size={14} color="foreground" />
        <div class="text-xs font-semibold text-foreground whitespace-nowrap">AI Rename</div>
        <div class={`size-2 rounded-full shrink-0 ${llmDotClass(snap.llmStatus)}`} />
      </div>
      <div class="flex flex-row items-center gap-1 shrink-0">
        <div
          class="px-1.5 py-0.5 rounded-[6px] bg-background border border-border hover:bg-surface-hover cursor-pointer text-[10px] font-medium text-foreground"
          onClick={() => void toggleLanguage(true)}
        >
          {langLabel}
        </div>
        <div
          class="px-1.5 py-0.5 rounded-[6px] bg-background border border-border hover:bg-surface-hover cursor-pointer text-[10px] font-medium text-foreground"
          onClick={() => void cycleNamingStyle(true)}
        >
          {styleLabelFor(snap.namingStyle)}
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
  );
}

function StatusFooter(props: { text: string | null }) {
  if (!props.text) return null;
  return (
    <div class="flex flex-col">
      <div class="h-[1px] w-full bg-border" />
      <div class="px-3 py-2 text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
        {props.text}
      </div>
    </div>
  );
}

function formatProgressText(snap: PanelSnapshot): string | null {
  if (snap.progress && snap.progress.total > 0) {
    return `${snap.progress.label} ${snap.progress.done}/${snap.progress.total}…`;
  }
  return snap.lastMessage;
}

export default function AiSmartRenamePanel(
  _props: Record<string, never>,
  cx: ViewContext<Record<string, never>>,
) {
  const [snap, setSnap] = cx.useState<PanelSnapshot>(() => getPanelSnapshot());
  const [filter, setFilter] = cx.useState<FilterKind>("folders");
  const [query, setQuery] = cx.useState<string>("");
  const [messyOnly, setMessyOnly] = cx.useState<boolean>(false);
  const [expandedId, setExpandedId] = cx.useState<string | null>(null);
  const wired = cx.useRef<boolean>(false);

  if (!wired.current) {
    wired.current = true;
    subscribePanel(() => setSnap(getPanelSnapshot()));
    void refreshPanelData();
  }

  const anyBusy = snap.batchBusy || snap.busyId !== null;
  const footerText = formatProgressText(snap);

  return (
    <div class="h-full w-full flex flex-col bg-surface text-foreground">
      <PanelHeader snap={snap} />

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-col gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5">
          <div class="flex-1 min-w-0">
            <TextInput
              value={query}
              placeholder="Search folders & tabs…"
              class="w-full px-2 py-1 rounded-[7px] bg-background border border-border text-[11px] text-foreground"
              onChange={(val) => setQuery(extractInputText(val))}
            />
          </div>
          <ToggleChip label="Messy" active={messyOnly} onClick={() => setMessyOnly((prev) => !prev)} />
          <ToggleChip label="(N)" active={snap.autoStripBadges} onClick={() => void toggleAutoStripBadges(true)} />
        </div>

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
        {filter === "folders"
          ? renderFolderList(snap, query, messyOnly, expandedId, (id) =>
              setExpandedId((prev) => (prev === id ? null : id)),
            )
          : renderTabList(snap, filter, query, messyOnly)}
      </div>

      <StatusFooter text={footerText} />
    </div>
  );
}
