export type SyncLevel = "ok" | "syncing" | "error" | "checking";

export type SyncSnapshot = {
  level: SyncLevel;
  label: string;
  detail: string;
  files: number | null;
};

function makeError(detail: string, files: number | null = null): SyncSnapshot {
  return { level: "error", label: "Sync !", detail, files };
}

function areAllEndpointsConnected(text: string): boolean {
  const matches = Array.from(text.matchAll(/Connected:\s*(Yes|No)/gi));
  return matches.length >= 2 && matches.every((m) => m[1].toLowerCase() === "yes");
}

function extractFileStats(text: string): { files: number | null; sizeStr: string } {
  const filesMatch = text.match(/(\d+)\s+files?\s+\(([^)]+)\)/i);
  return {
    files: filesMatch ? Number(filesMatch[1]) : null,
    sizeStr: filesMatch ? filesMatch[2] : "",
  };
}

function buildHealthySnapshot(files: number | null, sizeStr: string): SyncSnapshot {
  const suffix = files !== null ? ` · ${files}` : "";
  const detail =
    files !== null
      ? `Watching for changes (${files} files, ${sizeStr}) ↔ remote`
      : "Watching for changes ↔ remote";
  return { level: "ok", label: `Sync${suffix}`, detail, files };
}

function evaluateStatusText(
  text: string,
  files: number | null,
  sizeStr: string,
): SyncSnapshot {
  const rawStatus = text.match(/Status:\s*([^\r\n]+)/i)?.[1].trim() ?? "Unknown";
  const lastError = text.match(/Last error:\s*([^\r\n]+)/i)?.[1].trim();
  const hasFailure =
    !areAllEndpointsConnected(text) ||
    Boolean(lastError) ||
    /halted|error|problem|paused/i.test(rawStatus);

  if (hasFailure) return makeError(`ardia-sync: ${lastError ?? rawStatus}`, files);
  if (/watching for changes/i.test(rawStatus)) return buildHealthySnapshot(files, sizeStr);
  return { level: "syncing", label: "Syncing…", detail: `ardia-sync: ${rawStatus}`, files };
}

export function parseMutagenList(
  stdout: string,
  stderr: string,
  code: number | null,
): SyncSnapshot {
  if (code !== 0) {
    const firstLine = (stderr || stdout || "").trim().split("\n")[0];
    return makeError(firstLine || `mutagen exited (${code ?? "?"})`);
  }

  const text = stdout || "";
  if (!text.includes("Name: ardia-sync")) {
    return makeError("Session 'ardia-sync' not found.");
  }

  const { files, sizeStr } = extractFileStats(text);
  if (/\bConflicts:/i.test(text)) {
    return makeError("Conflict detected in ardia-sync — run `mutagen sync list` to inspect.", files);
  }
  return evaluateStatusText(text, files, sizeStr);
}
