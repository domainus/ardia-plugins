import { Icon } from "ardia/widgets";
import type { EndpointInfo, SyncSnapshot } from "./parser";

export type SyncMenuProps = {
  snap: SyncSnapshot;
  busy: boolean;
  checkedAt: string;
  feedback: string | null;
  onFlush: () => void;
  onRefresh: () => void;
  onClose: () => void;
};

function statusTone(level: SyncSnapshot["level"]): {
  dotClass: string;
  badgeTextClass: string;
  badgeLabel: string;
} {
  if (level === "error") {
    return {
      dotClass: "size-[6px] rounded-full bg-danger shrink-0",
      badgeTextClass: "text-[10px] font-medium text-danger",
      badgeLabel: "Attention",
    };
  }
  if (level === "syncing" || level === "checking") {
    return {
      dotClass: "size-[6px] rounded-full bg-warning shrink-0",
      badgeTextClass: "text-[10px] font-medium text-warning",
      badgeLabel: "Syncing",
    };
  }
  return {
    dotClass: "size-[6px] rounded-full bg-success shrink-0",
    badgeTextClass: "text-[10px] font-medium text-success",
    badgeLabel: "Healthy",
  };
}

function formatEndpointStats(endpoint: EndpointInfo): string {
  if (endpoint.files === null) return endpoint.connected ? "Connected" : "Disconnected";
  const fileWord = endpoint.files === 1 ? "file" : "files";
  return endpoint.size
    ? `${endpoint.files} ${fileWord} · ${endpoint.size}`
    : `${endpoint.files} ${fileWord}`;
}

function EndpointRow(props: {
  title: string;
  icon: string;
  endpoint: EndpointInfo | null;
}) {
  const { title, icon, endpoint } = props;
  const online = endpoint?.connected ?? false;
  const dotClass = online
    ? "size-[5px] rounded-full bg-success shrink-0"
    : "size-[5px] rounded-full bg-danger shrink-0";
  const stateLabel = endpoint ? (online ? "Online" : "Offline") : "Unknown";
  const stateTextClass = online ? "text-[10px] text-success" : "text-[10px] text-danger";

  return (
    <div class="flex flex-col gap-0.5 px-2.5 py-2 rounded-[8px] bg-surface border border-border">
      <div class="flex flex-row items-center justify-between gap-2">
        <div class="flex flex-row items-center gap-1.5 min-w-0">
          <Icon name={icon} size={12} color="foreground" />
          <div class="text-[11px] font-medium text-foreground">{title}</div>
        </div>
        <div class="flex flex-row items-center gap-1 shrink-0">
          <div class={dotClass} />
          <div class={stateTextClass}>{stateLabel}</div>
        </div>
      </div>
      {endpoint ? (
        <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
          {endpoint.shortUrl}
        </div>
      ) : null}
      {endpoint ? (
        <div class="text-[10px] text-subtle">{formatEndpointStats(endpoint)}</div>
      ) : null}
    </div>
  );
}

function ActionButton(props: {
  label: string;
  icon: string;
  disabled: boolean;
  grow?: boolean;
  onClick: () => void;
}) {
  const widthClass = props.grow ? "flex-1" : "shrink-0";
  const opacityClass = props.disabled
    ? "opacity-50 cursor-default"
    : "hover:bg-surface-hover cursor-pointer";
  return (
    <div
      class={`${widthClass} flex flex-row items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-surface border border-border ${opacityClass}`}
      onClick={() => {
        if (!props.disabled) props.onClick();
      }}
    >
      <Icon name={props.icon} size={12} color="foreground" />
      <div class="text-[11px] font-medium text-foreground whitespace-nowrap">
        {props.label}
      </div>
    </div>
  );
}

export function SyncPopoverMenu(props: SyncMenuProps) {
  const { snap, busy, checkedAt, feedback, onFlush, onRefresh, onClose } = props;
  const tone = statusTone(snap.level);
  const showErrorCallout = snap.level === "error" || snap.hasConflicts;
  const footerNote = feedback ?? `Checked ${checkedAt}`;
  const fileSummary =
    snap.alpha?.files != null && snap.alpha.size
      ? `${snap.alpha.files} files · ${snap.alpha.size}`
      : snap.files != null
        ? `${snap.files} files`
        : null;

  return (
    <div class="absolute left-[4px] right-[4px] bottom-[44px] flex flex-col rounded-[12px] bg-background border border-border shadow-xl overflow-hidden">
      <div class="flex flex-row items-center justify-between gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5 min-w-0">
          <div class={tone.dotClass} />
          <div class="text-xs font-semibold text-foreground whitespace-nowrap">
            Mutagen Sync
          </div>
          <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
            {snap.sessionName}
          </div>
        </div>
        <div
          class="flex flex-row items-center justify-center size-5 rounded-[6px] hover:bg-surface-hover cursor-pointer shrink-0 opacity-75 hover:opacity-100"
          onClick={onClose}
        >
          <Icon name="xmark" size={11} color="foreground" />
        </div>
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-col gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center justify-between gap-2">
          <div class="text-[11px] font-medium text-foreground text-ellipsis whitespace-nowrap overflow-hidden">
            {snap.rawStatus}
          </div>
          <div class={tone.badgeTextClass}>{fileSummary ?? tone.badgeLabel}</div>
        </div>

        <EndpointRow title="Local" icon="folder" endpoint={snap.alpha} />
        <EndpointRow title="Remote" icon="server.rack" endpoint={snap.beta} />

        {showErrorCallout ? (
          <div class="px-2.5 py-1.5 rounded-[8px] bg-surface border border-danger text-[10px] text-danger">
            {snap.detail}
          </div>
        ) : null}
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-col gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5">
          <ActionButton
            label={busy ? "Syncing…" : "Sync Now"}
            icon="arrow.triangle.2.circlepath"
            disabled={busy}
            grow
            onClick={onFlush}
          />
          <ActionButton
            label="Refresh"
            icon="arrow.clockwise"
            disabled={busy}
            onClick={onRefresh}
          />
        </div>
        <div class="text-[10px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
          {footerNote}
        </div>
      </div>
    </div>
  );
}
