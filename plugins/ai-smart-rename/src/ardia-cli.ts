import { spawn, output, exit } from "ardia/process";
import { paths } from "ardia/fs";
import { buildArdiaBinCandidates, parseCliApplyReply } from "./rename";
import type { CliApplyReply } from "./rename";

type ProcOutput = { id: number; stream: "stdout" | "stderr"; data: string };
type ProcExit = { id: number; code: number | null; signal: number | null };
type CliRunResult = { stdout: string; stderr: string; code: number | null };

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
  try {
    const p = paths();
    return buildArdiaBinCandidates(p.homeDir, p.configDir);
  } catch {
    return buildArdiaBinCandidates();
  }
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

export async function callArdiaApply(ops: Record<string, unknown>[]): Promise<CliApplyReply> {
  const res = await runArdiaCli([
    "call",
    "--json",
    "apply",
    "--params",
    JSON.stringify({ ops }),
  ]);
  return parseCliApplyReply(res.stdout, res.stderr, res.code);
}

export async function fetchArdiaWorkspace(): Promise<unknown | null> {
  const res = await runArdiaCli(["call", "--json", "workspace"]);
  if (res.code !== 0 || !res.stdout.trim()) return null;
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
}
