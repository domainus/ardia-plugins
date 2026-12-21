import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import { spawn, output, exit } from "ardia/process";
import { command, notify } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import { parseMutagenList } from "./parser";
import type { SyncSnapshot } from "./parser";
import { SyncPopoverMenu } from "./menu";

type ProcOutput = { id: number; stream: "stdout" | "stderr"; data: string };
type ProcExit = { id: number; code: number | null; signal: number | null };

// Adaptive polling: 60s when idle/healthy, 5s while actively syncing, 15s on error
const POLL_OK_MS = 60_000;
const POLL_SYNCING_MS = 5_000;
const POLL_ERROR_MS = 15_000;

const CANDIDATE_BINS = [
  "mutagen",
  "/home/linuxbrew/.linuxbrew/bin/mutagen",
  "/opt/homebrew/bin/mutagen",
];

const INITIAL_SNAPSHOT: SyncSnapshot = {
  level: "checking",
  label: "Sync…",
  detail: "Checking Mutagen ardia-sync status…",
  files: null,
  sessionName: "ardia-sync",
  rawStatus: "Checking status…",
  lastError: null,
  hasConflicts: false,
  alpha: null,
  beta: null,
};

type Pending = {
  stdout: string;
  stderr: string;
  done: (res: { stdout: string; stderr: string; code: number | null }) => void;
};

const pending = new Map<number, Pending>();
const earlyOut = new Map<number, { stdout: string; stderr: string }>();
const earlyExit = new Map<number, number | null>();
let eventsWired = false;
let resolvedBin: string | null = null;

function ensureProcessEvents(): void {
  if (eventsWired) return;
  eventsWired = true;
  output.on((e: ProcOutput) => {
    const p = pending.get(e.id);
    if (p) {
      if (e.stream === "stderr") p.stderr += e.data;
      else p.stdout += e.data;
      return;
    }
    if (earlyOut.size > 16) earlyOut.clear();
    const buf = earlyOut.get(e.id) ?? { stdout: "", stderr: "" };
    if (e.stream === "stderr") buf.stderr += e.data;
    else buf.stdout += e.data;
    earlyOut.set(e.id, buf);
  });
  exit.on((e: ProcExit) => {
    const p = pending.get(e.id);
    if (p) {
      pending.delete(e.id);
      p.done({ stdout: p.stdout, stderr: p.stderr, code: e.code });
      return;
    }
    if (earlyExit.size > 16) earlyExit.clear();
    earlyExit.set(e.id, e.code);
  });
}

async function runMutagen(
  args: string[],
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  ensureProcessEvents();
  const bins = resolvedBin ? [resolvedBin] : CANDIDATE_BINS;
  let lastError = "mutagen binary not found";

  for (const bin of bins) {
    try {
      const result = await new Promise<{
        stdout: string;
        stderr: string;
        code: number | null;
      }>((resolve, reject) => {
        spawn(bin, args, {})
          .then((started: { id: number }) => {
            resolvedBin = bin;
            const buf = earlyOut.get(started.id) ?? { stdout: "", stderr: "" };
            earlyOut.delete(started.id);
            if (earlyExit.has(started.id)) {
              const code = earlyExit.get(started.id) ?? null;
              earlyExit.delete(started.id);
              resolve({ stdout: buf.stdout, stderr: buf.stderr, code });
              return;
            }
            pending.set(started.id, {
              stdout: buf.stdout,
              stderr: buf.stderr,
              done: resolve,
            });
          })
          .catch(reject);
      });
      return result;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { stdout: "", stderr: lastError, code: -1 };
}

function nextPollDelay(level: SyncSnapshot["level"]): number {
  if (level === "syncing" || level === "checking") return POLL_SYNCING_MS;
  if (level === "error") return POLL_ERROR_MS;
  return POLL_OK_MS;
}

function formatClockTime(date: Date): string {
  const hours24 = date.getHours();
  const suffix = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  const mins = String(date.getMinutes()).padStart(2, "0");
  return `${hours12}:${mins} ${suffix}`;
}

function snapshotFingerprint(s: SyncSnapshot): string {
  return JSON.stringify([
    s.level,
    s.label,
    s.detail,
    s.files,
    s.rawStatus,
    s.hasConflicts,
    s.alpha,
    s.beta,
  ]);
}

function snapshotsDiffer(a: SyncSnapshot, b: SyncSnapshot): boolean {
  return snapshotFingerprint(a) !== snapshotFingerprint(b);
}

function SyncIconButton(props: {
  snap: SyncSnapshot;
  open: boolean;
  onClick: () => void;
}) {
  const isError = props.snap.level === "error";
  const isSyncing = props.snap.level === "syncing" || props.snap.level === "checking";
  const iconName = isError ? "exclamationmark.circle" : "arrow.triangle.2.circlepath";
  const iconColor = isError ? "danger" : isSyncing ? "accent" : "foreground";
  const dotClass = isError
    ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-danger"
    : isSyncing
      ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-warning"
      : "absolute right-1 bottom-1 size-[5px] rounded-full bg-success opacity-90";
  const stateClass = props.open
    ? "bg-surface-hover opacity-100"
    : "opacity-85 hover:opacity-100 hover:bg-surface-hover";

  return (
    <div
      class={`absolute right-[0px] bottom-[8px] flex flex-row items-center justify-center size-7 rounded-[8px] cursor-pointer ${stateClass}`}
      onClick={props.onClick}
    >
      <Icon name={iconName} size={15} color={iconColor} />
      <div class={dotClass} />
    </div>
  );
}

export default function MutagenSyncFooter(
  _props: Record<string, never>,
  cx: ViewContext<Record<string, never>>,
) {
  const [snap, setSnap] = cx.useState<SyncSnapshot>(INITIAL_SNAPSHOT);
  const [menuOpen, setMenuOpen] = cx.useState<boolean>(false);
  const [busy, setBusy] = cx.useState<boolean>(false);
  const [checkedAt, setCheckedAt] = cx.useState<string>("just now");
  const [feedback, setFeedback] = cx.useState<string | null>(null);

  const wired = cx.useRef<boolean>(false);
  const inFlight = cx.useRef<boolean>(false);
  const timerRef = cx.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSnapRef = cx.useRef<SyncSnapshot>(snap);

  const scheduleNext = (level: SyncSnapshot["level"]) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      refresh(false).catch(() => {});
    }, nextPollDelay(level));
  };

  const refresh = async (announce: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    let nextLevel: SyncSnapshot["level"] = lastSnapRef.current.level;
    try {
      const res = await runMutagen(["sync", "list", "ardia-sync"]);
      const next = parseMutagenList(res.stdout, res.stderr, res.code);
      nextLevel = next.level;
      setCheckedAt(formatClockTime(new Date()));
      if (snapshotsDiffer(lastSnapRef.current, next)) {
        lastSnapRef.current = next;
        setSnap(next);
      }
      if (announce) {
        await notify("Mutagen Sync", next.detail);
      }
    } finally {
      inFlight.current = false;
      scheduleNext(nextLevel);
    }
  };

  const flushNow = async (announce: boolean) => {
    setBusy(true);
    setFeedback("Flushing changes…");
    const syncingSnap: SyncSnapshot = {
      ...lastSnapRef.current,
      level: "syncing",
      label: "Syncing…",
      rawStatus: "Flushing changes…",
    };
    lastSnapRef.current = syncingSnap;
    setSnap(syncingSnap);

    try {
      const res = await runMutagen(["sync", "flush", "ardia-sync"]);
      if (res.code !== 0) {
        const msg = (res.stderr || res.stdout || "Flush failed").trim().split("\n")[0];
        setFeedback(`Flush failed: ${msg}`);
        if (announce) await notify("Mutagen Sync", msg);
      } else {
        setFeedback(`Synced at ${formatClockTime(new Date())}`);
      }
      await refresh(announce);
    } finally {
      setBusy(false);
    }
  };

  if (!wired.current) {
    wired.current = true;
    refresh(false).catch(() => {});

    const onCmd = (id: string) => {
      if (id === "mutagen-sync-status.refresh") {
        refresh(true).catch(() => {});
      } else if (id === "mutagen-sync-status.flush") {
        flushNow(true).catch(() => {});
      }
    };
    command.on((e: { command: string }) => onCmd(e.command));
    fired.on((e: { command: string }) => onCmd(e.command));
  }

  const toggleMenu = () => {
    const nextOpen = !menuOpen;
    setMenuOpen(nextOpen);
    if (nextOpen) {
      setFeedback(null);
      refresh(false).catch(() => {});
    }
  };

  if (!menuOpen) {
    return <SyncIconButton snap={snap} open={false} onClick={toggleMenu} />;
  }

  return (
    <div class="absolute inset-0">
      <div
        class="absolute inset-0"
        onClick={() => {
          setMenuOpen(false);
        }}
      />
      <SyncPopoverMenu
        snap={snap}
        busy={busy}
        checkedAt={checkedAt}
        feedback={feedback}
        onFlush={() => {
          flushNow(false).catch(() => {});
        }}
        onRefresh={() => {
          setFeedback("Refreshing…");
          refresh(false)
            .then(() => setFeedback(null))
            .catch(() => {});
        }}
        onClose={() => {
          setMenuOpen(false);
        }}
      />
      <SyncIconButton snap={snap} open={true} onClick={toggleMenu} />
    </div>
  );
}
