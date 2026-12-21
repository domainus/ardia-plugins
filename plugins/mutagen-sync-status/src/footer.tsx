import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import { spawn, output, exit } from "ardia/process";
import { command, notify } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import { parseMutagenList } from "./parser";
import type { SyncSnapshot } from "./parser";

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

export default function MutagenSyncFooter(
  _props: Record<string, never>,
  cx: ViewContext<Record<string, never>>,
) {
  const [snap, setSnap] = cx.useState<SyncSnapshot>({
    level: "checking",
    label: "Sync…",
    detail: "Checking Mutagen ardia-sync status…",
    files: null,
  });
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
      const prev = lastSnapRef.current;
      if (
        prev.level !== next.level ||
        prev.label !== next.label ||
        prev.detail !== next.detail ||
        prev.files !== next.files
      ) {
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

  const flushNow = async () => {
    const syncingSnap: SyncSnapshot = {
      ...lastSnapRef.current,
      level: "syncing",
      label: "Syncing…",
    };
    lastSnapRef.current = syncingSnap;
    setSnap(syncingSnap);
    const res = await runMutagen(["sync", "flush", "ardia-sync"]);
    if (res.code !== 0) {
      await notify(
        "Mutagen Sync",
        (res.stderr || res.stdout || "Flush failed").trim().split("\n")[0],
      );
    }
    await refresh(true);
  };

  if (!wired.current) {
    wired.current = true;
    refresh(false).catch(() => {});

    const onCmd = (id: string) => {
      if (id === "mutagen-sync-status.refresh") {
        refresh(true).catch(() => {});
      } else if (id === "mutagen-sync-status.flush") {
        flushNow().catch(() => {});
      }
    };
    command.on((e: { command: string }) => onCmd(e.command));
    fired.on((e: { command: string }) => onCmd(e.command));
  }

  const isError = snap.level === "error";
  const isSyncing = snap.level === "syncing" || snap.level === "checking";

  const iconName = isError ? "exclamationmark.circle" : "arrow.triangle.2.circlepath";
  const iconColor = isError ? "danger" : isSyncing ? "accent" : "muted";
  const dotClass = isError
    ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-danger"
    : isSyncing
      ? "absolute right-1 bottom-1 size-[5px] rounded-full bg-warning"
      : "absolute right-1 bottom-1 size-[5px] rounded-full bg-success opacity-85";

  return (
    <div
      class="absolute right-[0px] bottom-[8px] flex flex-row items-center justify-center size-7 rounded-[8px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100"
      onClick={() => {
        refresh(true).catch(() => {});
      }}
    >
      <Icon name={iconName} size={14} color={iconColor} />
      <div class={dotClass} />
    </div>
  );
}
