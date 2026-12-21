import { Icon } from "ardia/widgets";
import type { FolderTarget, SiteTab } from "./rename";
import { QUICK_STYLE_ICONS, hostOf } from "./rename";
import type { RenameDiff } from "./controller";

function MiniIconButton(props: {
  icon: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const cls = props.disabled
    ? "opacity-40 cursor-default"
    : "hover:bg-surface-hover cursor-pointer";
  return (
    <div
      class={`flex flex-row items-center justify-center size-6 rounded-[6px] shrink-0 ${cls}`}
      onClick={() => {
        if (!props.disabled) props.onClick();
      }}
    >
      <Icon name={props.icon} size={11} color={props.active ? "accent" : "muted"} />
    </div>
  );
}

function ActionChip(props: {
  icon: string;
  label: string;
  busy?: boolean;
  disabled?: boolean;
  flex?: boolean;
  onClick: () => void;
}) {
  const stateCls = props.disabled
    ? "opacity-45 cursor-default"
    : "hover:bg-surface-hover cursor-pointer";
  const widthCls = props.flex ? "flex-1 justify-center" : "shrink-0";
  return (
    <div
      class={`flex flex-row items-center gap-1 px-2 py-1 rounded-[7px] bg-surface border border-border ${widthCls} ${stateCls}`}
      onClick={() => {
        if (!props.disabled) props.onClick();
      }}
    >
      <Icon name={props.icon} size={11} color={props.busy ? "accent" : "foreground"} />
      <div class="text-[11px] font-medium text-foreground whitespace-nowrap">{props.label}</div>
    </div>
  );
}

function DiffStrip(props: { diff?: RenameDiff }) {
  if (!props.diff) return null;
  return (
    <div class="text-[10px] text-subtle text-ellipsis whitespace-nowrap overflow-hidden">
      {`${props.diff.from} → ${props.diff.to}`}
    </div>
  );
}

export function TabRow(props: {
  tab: SiteTab;
  icon: string;
  compact?: boolean;
  locked: boolean;
  hasCustomTitle: boolean;
  diff?: RenameDiff;
  busy: boolean;
  disabled: boolean;
  onRename: () => void;
  onReset: () => void;
  onToggleLock: () => void;
}) {
  const padCls = props.compact ? "px-2 py-1.5 rounded-[8px] bg-surface" : "px-2.5 py-2 rounded-[10px] bg-background";
  const title = props.tab.title || hostOf(props.tab.url) || "Untitled";
  const subtitle = hostOf(props.tab.url) || props.tab.url;
  return (
    <div class={`flex flex-col gap-1 border border-border ${padCls}`}>
      <div class="flex flex-row items-center justify-between gap-1.5">
        <div class="flex flex-row items-center gap-2 min-w-0 flex-1">
          <Icon name={props.icon} size={12} color="muted" />
          <div class="flex flex-col min-w-0 flex-1">
            <div class="text-xs font-medium text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
              {title}
            </div>
            <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
              {subtitle}
            </div>
          </div>
        </div>
        <div class="flex flex-row items-center gap-0.5 shrink-0">
          <MiniIconButton
            icon={props.locked ? "lock.fill" : "lock.open"}
            active={props.locked}
            disabled={props.disabled}
            onClick={props.onToggleLock}
          />
          {props.hasCustomTitle ? (
            <MiniIconButton
              icon="arrow.uturn.backward"
              disabled={props.disabled}
              onClick={props.onReset}
            />
          ) : null}
          <ActionChip
            icon="sparkles"
            label={props.busy ? "…" : "Rename"}
            busy={props.busy}
            disabled={props.disabled}
            onClick={props.onRename}
          />
        </div>
      </div>
      <DiffStrip diff={props.diff} />
    </div>
  );
}

function buildFolderTabsLabel(
  tabCount: number,
  tabsBusy: boolean,
  progressText: string | null,
): string {
  if (tabsBusy) return progressText ?? "Renaming…";
  return `${tabCount} Tab${tabCount === 1 ? "" : "s"}`;
}

function folderDisplayIcon(icon?: string | null): string {
  if (!icon) return "folder";
  if (icon.startsWith("symbol:")) return icon.slice(7) || "folder";
  return "folder";
}

function QuickIconPicker(props: {
  currentIcon?: string | null;
  disabled: boolean;
  onPickIcon: (icon: string | null) => void;
}) {
  return (
    <div class="flex flex-row items-center justify-between gap-0.5 px-1.5 py-1 rounded-[8px] bg-surface border border-border">
      {QUICK_STYLE_ICONS.map((sym) => {
        const name = sym.slice(7);
        const active = props.currentIcon === sym;
        return (
          <MiniIconButton
            key={sym}
            icon={name}
            active={active}
            disabled={props.disabled}
            onClick={() => props.onPickIcon(sym)}
          />
        );
      })}
      <MiniIconButton
        icon="xmark"
        disabled={props.disabled}
        onClick={() => props.onPickIcon(null)}
      />
    </div>
  );
}

function ExpandedFolderBody(props: {
  folder: FolderTarget;
  disabled: boolean;
  lockedSet: Set<string>;
  customSet: Set<string>;
  recentDiffs: Record<string, RenameDiff>;
  busyId: string | null;
  onPickFolderIcon: (icon: string | null) => void;
  onRenameTab: (id: string) => void;
  onResetTab: (id: string) => void;
  onToggleTabLock: (id: string) => void;
}) {
  const { folder } = props;
  return (
    <div class="flex flex-col gap-1 pt-1">
      {folder.kind === "group" ? (
        <QuickIconPicker
          currentIcon={folder.icon}
          disabled={props.disabled}
          onPickIcon={props.onPickFolderIcon}
        />
      ) : null}
      {folder.tabs.map((tab) => (
        <TabRow
          key={tab.id}
          tab={tab}
          icon={tab.pinned ? "pin" : "globe"}
          compact
          locked={props.lockedSet.has(tab.id)}
          hasCustomTitle={props.customSet.has(tab.id)}
          diff={props.recentDiffs[tab.id]}
          busy={props.busyId === tab.id}
          disabled={props.disabled}
          onRename={() => props.onRenameTab(tab.id)}
          onReset={() => props.onResetTab(tab.id)}
          onToggleLock={() => props.onToggleTabLock(tab.id)}
        />
      ))}
    </div>
  );
}

export function FolderCard(props: {
  folder: FolderTarget;
  expanded: boolean;
  locked: boolean;
  diff?: RenameDiff;
  folderBusy: boolean;
  tabsBusy: boolean;
  styleBusy: boolean;
  progressText: string | null;
  disabled: boolean;
  lockedSet: Set<string>;
  customSet: Set<string>;
  recentDiffs: Record<string, RenameDiff>;
  busyId: string | null;
  onToggleExpand: () => void;
  onToggleLock: () => void;
  onResetFolder: () => void;
  onRenameFolder: () => void;
  onRenameTabs: () => void;
  onStyleFolder: () => void;
  onPickFolderIcon: (icon: string | null) => void;
  onRenameTab: (id: string) => void;
  onResetTab: (id: string) => void;
  onToggleTabLock: (id: string) => void;
}) {
  const { folder } = props;
  const tags = [
    `${folder.tabs.length} tab${folder.tabs.length === 1 ? "" : "s"}`,
    ...(folder.pinned ? ["Pinned"] : []),
    ...(folder.autoNamed ? ["Auto"] : []),
  ];
  const tabsLabel = buildFolderTabsLabel(folder.tabs.length, props.tabsBusy, props.progressText);

  return (
    <div class="flex flex-col gap-1.5 px-2.5 py-2 rounded-[10px] bg-background border border-border">
      <div class="flex flex-row items-center justify-between gap-1.5 min-w-0">
        <div
          class="flex flex-row items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
          onClick={props.onToggleExpand}
        >
          <Icon name={props.expanded ? "chevron.down" : "chevron.right"} size={10} color="muted" />
          <Icon name={folderDisplayIcon(folder.icon)} size={13} color="muted" />
          <div class="text-xs font-medium text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
            {folder.label || folder.name || "Untitled Folder"}
          </div>
        </div>
        <div class="flex flex-row items-center gap-0.5 shrink-0">
          <div class="text-[10px] text-muted whitespace-nowrap px-1">{tags.join(" · ")}</div>
          <MiniIconButton
            icon={props.locked ? "lock.fill" : "lock.open"}
            active={props.locked}
            disabled={props.disabled}
            onClick={props.onToggleLock}
          />
          {folder.name ? (
            <MiniIconButton
              icon="arrow.uturn.backward"
              disabled={props.disabled}
              onClick={props.onResetFolder}
            />
          ) : null}
        </div>
      </div>

      <DiffStrip diff={props.diff} />

      <div class="flex flex-row items-center gap-1">
        <ActionChip
          icon="sparkles"
          label={props.folderBusy ? "…" : "Name"}
          busy={props.folderBusy}
          disabled={props.disabled}
          flex
          onClick={props.onRenameFolder}
        />
        <ActionChip
          icon="sparkles"
          label={tabsLabel}
          busy={props.tabsBusy}
          disabled={props.disabled}
          flex
          onClick={props.onRenameTabs}
        />
        <ActionChip
          icon="paintbrush"
          label={props.styleBusy ? "…" : "Style"}
          busy={props.styleBusy}
          disabled={props.disabled}
          flex
          onClick={props.onStyleFolder}
        />
      </div>

      {props.expanded ? (
        <ExpandedFolderBody
          folder={folder}
          disabled={props.disabled}
          lockedSet={props.lockedSet}
          customSet={props.customSet}
          recentDiffs={props.recentDiffs}
          busyId={props.busyId}
          onPickFolderIcon={props.onPickFolderIcon}
          onRenameTab={props.onRenameTab}
          onResetTab={props.onResetTab}
          onToggleTabLock={props.onToggleTabLock}
        />
      ) : null}
    </div>
  );
}
