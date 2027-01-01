import { spawn, output, exit } from "ardia/process";
import { paths } from "ardia/fs";

type ProcOutput = { id: number; stream: "stdout" | "stderr"; data: string };
type ProcExit = { id: number; code: number | null; signal: number | null };
type CliRunResult = { stdout: string; stderr: string; code: number | null };

export type CliApplyReply = {
  ok: boolean;
  results?: Array<{ group?: string; tab?: string }>;
  error?: string;
};

type Pending = {
  stdout: string;
  stderr: string;
  done: (res: CliRunResult) => void;
};

const CLI_TIMEOUT_MS = 10_000;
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

function getCandidateBins(): string[] {
  if (resolvedBin) return [resolvedBin];
  const bins: string[] = ["ardia"];
  try {
    const p = paths();
    if (p.homeDir) {
      bins.push(
        `${p.homeDir}/.local/bin/ardia`,
        `${p.homeDir}/.config/ardia/plugins/cli/bin/ardia`,
      );
    }
    if (p.configDir) {
      bins.push(
        `${p.configDir}/ardia/plugins/cli/bin/ardia`,
        `${p.configDir}/plugins/cli/bin/ardia`,
      );
    }
  } catch {}
  bins.push("/opt/homebrew/bin/ardia", "/usr/local/bin/ardia");
  return Array.from(new Set(bins));
}

function runSingleBin(bin: string, args: string[]): Promise<CliRunResult> {
  return new Promise<CliRunResult>((resolve, reject) => {
    let settled = false;
    let procId: number | null = null;
    const finish = (res: CliRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (procId !== null) pending.delete(procId);
      resolve(res);
    };
    const timer = setTimeout(() => {
      finish({ stdout: "", stderr: "ardia CLI timed out", code: -1 });
    }, CLI_TIMEOUT_MS);

    spawn(bin, args)
      .then((proc) => {
        procId = proc.id;
        const buf = earlyOut.get(proc.id) ?? { stdout: "", stderr: "" };
        earlyOut.delete(proc.id);
        if (earlyExit.has(proc.id)) {
          const code = earlyExit.get(proc.id) ?? null;
          earlyExit.delete(proc.id);
          finish({ stdout: buf.stdout, stderr: buf.stderr, code });
          return;
        }
        pending.set(proc.id, { stdout: buf.stdout, stderr: buf.stderr, done: finish });
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });
  });
}

async function runArdiaCli(args: string[]): Promise<CliRunResult> {
  ensureProcessEvents();
  const bins = getCandidateBins();
  let lastErr = "ardia CLI binary not found";

  for (const bin of bins) {
    try {
      const res = await runSingleBin(bin, args);
      resolvedBin = bin;
      return res;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  return { stdout: "", stderr: lastErr, code: -1 };
}

type RawCliReply = {
  ok?: boolean;
  results?: Array<{ group?: string; tab?: string }>;
  error?: { message?: string } | string;
};

function safeParseCliReply(stdout: string): RawCliReply | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as RawCliReply;
  } catch {
    return null;
  }
}

function parseApplyReply(stdout: string, stderr: string, code: number | null): CliApplyReply {
  const parsed = safeParseCliReply(stdout);
  if (parsed && parsed.ok !== false && (code === 0 || code === null)) {
    return { ok: true, results: parsed.results };
  }
  const errObj = parsed?.error;
  const msg =
    typeof errObj === "string"
      ? errObj
      : errObj?.message || stderr.trim() || stdout.trim() || `ardia CLI exited with code ${String(code)}`;
  return { ok: false, error: msg };
}

export async function callArdiaApply(ops: Record<string, unknown>[]): Promise<CliApplyReply> {
  const res = await runArdiaCli([
    "call",
    "--json",
    "apply",
    "--params",
    JSON.stringify({ ops }),
  ]);
  return parseApplyReply(res.stdout, res.stderr, res.code);
}

export async function callArdiaWorkspace(
  windowId?: string,
  profile?: string,
): Promise<unknown> {
  const params: Record<string, string> = {};
  if (windowId) params.window = windowId;
  if (profile) params.profile = profile;
  const args = ["call", "--json", "workspace"];
  if (Object.keys(params).length > 0) {
    args.push("--params", JSON.stringify(params));
  }
  const res = await runArdiaCli(args);
  if (res.code !== 0 && res.code !== null) return null;
  try {
    return JSON.parse(res.stdout.trim()) as unknown;
  } catch {
    return null;
  }
}
