export type SyncLevel = "ok" | "syncing" | "error" | "checking";

export type EndpointInfo = {
  url: string;
  shortUrl: string;
  connected: boolean;
  files: number | null;
  directories: number | null;
  size: string | null;
};

export type SyncSnapshot = {
  level: SyncLevel;
  label: string;
  detail: string;
  files: number | null;
  sessionName: string;
  rawStatus: string;
  lastError: string | null;
  hasConflicts: boolean;
  alpha: EndpointInfo | null;
  beta: EndpointInfo | null;
};

export function shortenEndpointUrl(rawUrl: string): string {
  const url = rawUrl.trim();
  const icloudMatch = url.match(/com~apple~CloudDocs\/(.+)$/);
  if (icloudMatch) return `iCloud/${icloudMatch[1]}`;

  const homeMatch = url.match(/^\/(?:Users|home)\/[^/]+\/(.+)$/);
  if (homeMatch) return `~/${homeMatch[1]}`;

  const remoteMatch = url.match(/^([^/:]+):(.+)$/);
  if (remoteMatch && url.length > 28) {
    const parts = remoteMatch[2].split("/").filter(Boolean);
    const tail = parts.slice(-2).join("/");
    return `${remoteMatch[1]}:…/${tail}`;
  }
  return url;
}

function extractSection(text: string, header: "Alpha" | "Beta"): string | null {
  const startMatch = text.match(new RegExp(`^${header}:\\s*[\\r\\n]+`, "m"));
  if (!startMatch || startMatch.index === undefined) return null;
  const body = text.slice(startMatch.index + startMatch[0].length);
  const stopPattern =
    header === "Alpha"
      ? /^(?:Beta:|Status:|Conflicts:|-{4,})/m
      : /^(?:Status:|Conflicts:|-{4,})/m;
  const endMatch = body.match(stopPattern);
  return endMatch && endMatch.index !== undefined ? body.slice(0, endMatch.index) : body;
}

function parseEndpoint(section: string | null): EndpointInfo | null {
  if (!section) return null;
  const url = section.match(/URL:\s*([^\r\n]+)/i)?.[1].trim();
  if (!url) return null;

  const connectedRaw = section.match(/Connected:\s*(Yes|No)/i)?.[1].toLowerCase();
  const filesMatch = section.match(/(\d+)\s+files?\s+\(([^)]+)\)/i);
  const dirsMatch = section.match(/(\d+)\s+director(?:y|ies)/i);

  return {
    url,
    shortUrl: shortenEndpointUrl(url),
    connected: connectedRaw === "yes",
    files: filesMatch ? Number(filesMatch[1]) : null,
    directories: dirsMatch ? Number(dirsMatch[1]) : null,
    size: filesMatch ? filesMatch[2].trim() : null,
  };
}

function makeError(
  detail: string,
  extra: Partial<SyncSnapshot> = {},
): SyncSnapshot {
  return {
    level: "error",
    label: "Sync !",
    detail,
    files: extra.files ?? null,
    sessionName: extra.sessionName ?? "ardia-sync",
    rawStatus: extra.rawStatus ?? detail,
    lastError: extra.lastError ?? detail,
    hasConflicts: extra.hasConflicts ?? false,
    alpha: extra.alpha ?? null,
    beta: extra.beta ?? null,
  };
}

function areAllEndpointsConnected(
  text: string,
  alpha: EndpointInfo | null,
  beta: EndpointInfo | null,
): boolean {
  if (alpha && beta) return alpha.connected && beta.connected;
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

function buildHealthySnapshot(
  files: number | null,
  sizeStr: string,
  meta: Pick<SyncSnapshot, "sessionName" | "rawStatus" | "alpha" | "beta">,
): SyncSnapshot {
  const suffix = files !== null ? ` · ${files}` : "";
  const detail =
    files !== null
      ? `Watching for changes (${files} files, ${sizeStr}) ↔ remote`
      : "Watching for changes ↔ remote";
  return {
    level: "ok",
    label: `Sync${suffix}`,
    detail,
    files,
    lastError: null,
    hasConflicts: false,
    ...meta,
  };
}

function evaluateStatusText(
  text: string,
  files: number | null,
  sizeStr: string,
  meta: Pick<SyncSnapshot, "sessionName" | "alpha" | "beta">,
): SyncSnapshot {
  const rawStatus = text.match(/Status:\s*([^\r\n]+)/i)?.[1].trim() ?? "Unknown";
  const lastError = text.match(/Last error:\s*([^\r\n]+)/i)?.[1].trim() ?? null;
  const allConnected = areAllEndpointsConnected(text, meta.alpha, meta.beta);
  const hasFailure =
    !allConnected ||
    Boolean(lastError) ||
    /halted|error|problem|paused/i.test(rawStatus);

  if (hasFailure) {
    const reason = !allConnected && !lastError ? "Endpoint disconnected" : (lastError ?? rawStatus);
    return makeError(`ardia-sync: ${reason}`, {
      ...meta,
      files,
      rawStatus,
      lastError: reason,
    });
  }
  if (/watching for changes/i.test(rawStatus)) {
    return buildHealthySnapshot(files, sizeStr, { ...meta, rawStatus });
  }
  return {
    level: "syncing",
    label: "Syncing…",
    detail: `ardia-sync: ${rawStatus}`,
    files,
    rawStatus,
    lastError: null,
    hasConflicts: false,
    ...meta,
  };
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

  const sessionName = text.match(/Name:\s*([^\r\n]+)/i)?.[1].trim() ?? "ardia-sync";
  const alpha = parseEndpoint(extractSection(text, "Alpha"));
  const beta = parseEndpoint(extractSection(text, "Beta"));
  const { files, sizeStr } = extractFileStats(text);
  const meta = { sessionName, alpha, beta };

  if (/\bConflicts:/i.test(text)) {
    return makeError("Conflict detected in ardia-sync — run `mutagen sync list` to inspect.", {
      ...meta,
      files,
      rawStatus: "Conflicts detected",
      hasConflicts: true,
    });
  }
  return evaluateStatusText(text, files, sizeStr, meta);
}
