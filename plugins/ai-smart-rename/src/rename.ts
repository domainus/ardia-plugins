export type LanguageMode = "original" | "english";

export type SiteTab = {
  id: string;
  windowId?: string;
  profile?: string;
  url: string;
  title: string;
  active?: boolean;
  pinned?: boolean;
  groupId?: string | null;
  private?: boolean;
  discarded?: boolean;
  asleep?: boolean;
  unloaded?: boolean;
  snippet?: string;
};

export type FolderTarget = {
  kind: "group" | "tileFolder";
  id: string;
  windowId?: string;
  name: string;
  label: string;
  autoNamed?: boolean;
  pinned?: boolean;
  tabs: SiteTab[];
};

export type RenameOptions = {
  pageSnippet?: string;
  languageMode?: LanguageMode;
};

export const DEFAULT_LLM_URL = "http://127.0.0.1:18434/v1/chat/completions";
export const DEFAULT_LLM_MODEL = "ardia-tiny";

type SnapshotRow = {
  role?: unknown;
  name?: unknown;
  value?: unknown;
  redacted?: unknown;
};

const CHROME_NOISE_RE =
  /^(skip to( main)? content|menu|navigation|search|sign in|log in|login|sign up|register|home|close|accept( all)?|reject( all)?|cookies?|privacy|terms|share|subscribe|follow|loading\.{0,3}|back|next|previous)$/i;

const SKIP_ROLES = new Set([
  "button", "checkbox", "radio", "textbox", "searchbox", "combobox", "listbox",
  "menuitem", "menubar", "navigation", "banner", "contentinfo", "scrollbar",
  "slider", "switch", "tab", "tablist", "toolbar", "img", "image",
]);

const HEADING_ROLES = new Set(["heading", "h1", "h2", "h3"]);
const TEXT_ROLES = new Set([
  "statictext", "text", "paragraph", "article", "main", "blockquote",
  "listitem", "caption", "description", "generic", "none",
]);

const GENERIC_FOLDER_RE =
  /^(new folder|untitled( folder| group)?|folder|group|tabs|pinned|bookmarks|misc|other|stuff|temp|links|sites|workspace)(\s*#?\d+)?$/i;

const NOTIF_PREFIX_RE = /^\(\d+\+?\)\s*|^\[[^\]]{1,12}\]\s*/;

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "your", "into", "about",
  "home", "page", "index", "login", "sign", "dashboard", "docs", "official",
  "welcome", "untitled", "new", "tab", "www", "http", "https", "com", "org", "net",
]);

export function hostOf(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url || "");
  return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
}

export function hasNonAscii(text: string): boolean {
  return /[^\x00-\x7f]/.test(text);
}

export function isGenericFolderName(name: string): boolean {
  const trimmed = (name || "").trim();
  if (!trimmed || trimmed.length <= 1) return true;
  if (GENERIC_FOLDER_RE.test(trimmed)) return true;
  return trimmed.length > 26;
}

export function isMessySiteTitle(title: string): boolean {
  const trimmed = (title || "").trim();
  if (!trimmed || trimmed.length <= 2) return true;
  if (NOTIF_PREFIX_RE.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.length > 24) return true;
  return /\s[|–—-]\s/.test(trimmed);
}

export function sanitizeDisplayName(raw: string, maxLen = 28): string {
  let s = (raw || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
    .trim()
    .replace(NOTIF_PREFIX_RE, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (s.length > maxLen) {
    s = s.slice(0, maxLen).replace(/\s+\S*$/, "").trim() || s.slice(0, maxLen).trim();
  }
  return s;
}

function extractRowCandidate(item: unknown): { role: string; text: string } | null {
  if (!item || typeof item !== "object") return null;
  const row = item as SnapshotRow;
  if (row.redacted === true) return null;

  const role = typeof row.role === "string" ? row.role.toLowerCase().trim() : "";
  if (SKIP_ROLES.has(role)) return null;

  const rawText =
    typeof row.name === "string" && row.name.trim()
      ? row.name
      : typeof row.value === "string"
        ? row.value
        : "";
  const text = rawText.replace(/\s+/g, " ").trim();
  if (text.length < 4 || CHROME_NOISE_RE.test(text)) return null;
  return { role, text };
}

function joinChunksWithinBudget(chunks: string[], maxChars: number): string {
  const parts: string[] = [];
  let total = 0;

  for (const chunk of chunks) {
    const remaining = maxChars - total;
    if (remaining <= 12 || parts.length >= 4) break;
    const piece = chunk.length > remaining ? `${chunk.slice(0, remaining - 1).trim()}…` : chunk;
    parts.push(piece);
    total += piece.length + 3;
  }
  return parts.join(" · ").slice(0, maxChars).trim();
}

export function extractSnapshotSnippet(snapshot: unknown, maxChars = 180): string {
  const rawRefs =
    snapshot && typeof snapshot === "object" ? (snapshot as { refs?: unknown }).refs : null;
  if (!Array.isArray(rawRefs) || rawRefs.length === 0) return "";

  const headings: string[] = [];
  const texts: string[] = [];
  const seen = new Set<string>();

  for (const item of rawRefs) {
    const candidate = extractRowCandidate(item);
    if (!candidate) continue;
    const key = candidate.text.toLowerCase();
    if (seen.has(key)) continue;

    if (HEADING_ROLES.has(candidate.role)) {
      seen.add(key);
      headings.push(candidate.text);
    } else if (TEXT_ROLES.has(candidate.role) || candidate.text.length >= 24) {
      seen.add(key);
      texts.push(candidate.text);
    }
  }
  return joinChunksWithinBudget([...headings.slice(0, 3), ...texts], maxChars);
}

function languageRuleFor(mode: LanguageMode): string {
  return mode === "english"
    ? "Always translate and write the name in concise English Title Case."
    : "CRITICAL: Write the name in the EXACT same language and script as the page/tabs (e.g. Japanese -> Japanese, Spanish -> Spanish, English -> English). NEVER translate non-English text into English.";
}

export function buildSiteRenamePayload(
  tab: SiteTab,
  model: string,
  options: RenameOptions = {},
): Record<string, unknown> {
  const languageMode = options.languageMode ?? "original";
  const snippet = (options.pageSnippet ?? tab.snippet ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
  const host = hostOf(tab.url) || "web";
  const lines = [
    `Domain: ${host}`,
    `URL: ${(tab.url || "").slice(0, 220)}`,
    `Current title: ${(tab.title || "").slice(0, 140)}`,
  ];
  if (snippet) lines.push(`Page excerpt: ${snippet}`);

  return {
    model,
    temperature: 0,
    max_tokens: 28,
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          languageMode === "english"
            ? `You rename browser tabs and pinned sites into crisp, scannable 1-4 word sidebar labels (max 26 chars). Strip notification counts like (5), URLs, and bloated SEO suffixes, while keeping the specific app, repo, document, or topic recognizable (e.g. "Pull requests · oven-sh/bun · GitHub" -> "Bun PRs", "AWS Console - EC2 Instances" -> "AWS EC2"). Output JSON {"name":"..."} with no quotes or emojis. ${languageRuleFor(languageMode)}`
            : `You rename browser tabs and pinned sites into crisp, scannable 1-4 word sidebar labels (max 26 chars). Strip notification counts like (5), URLs, and bloated SEO suffixes, while keeping the specific app, repo, document, or topic recognizable (e.g. "Pull requests · oven-sh/bun · GitHub" -> "Bun PRs", "【最新】東京ラーメン屋ランキング | 食べログ" -> "東京ラーメン"). Output JSON {"name":"..."} with no quotes or emojis. ${languageRuleFor(languageMode)}`,
      },
      { role: "user", content: lines.join("\n") },
    ],
  };
}

export function buildFolderRenamePayload(
  folder: FolderTarget,
  model: string,
  options: RenameOptions = {},
): Record<string, unknown> {
  const languageMode = options.languageMode ?? "original";
  const tabLines = folder.tabs.slice(0, 16).map((t, idx) => {
    const host = hostOf(t.url) || "web";
    const title = (t.title || host).replace(/\s+/g, " ").trim().slice(0, 80);
    const snippet = (t.snippet || "").replace(/\s+/g, " ").trim().slice(0, 90);
    return snippet
      ? `${idx + 1}. ${title} (${host}) — ${snippet}`
      : `${idx + 1}. ${title} (${host})`;
  });

  const header = folder.name ? `Current folder name: ${folder.name}\n` : "";

  return {
    model,
    temperature: 0,
    max_tokens: 28,
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You name browser tab groups and pinned folders based on the sites inside them. Produce one crisp, scannable 1-3 word category label (max 24 chars) that captures the shared theme of the tabs (e.g. "AI Dev", "Tokyo Trip", "Finances", "Home Server"). Output JSON {"name":"..."} with no quotes, emojis, or generic words like Folder, Group, Tabs, or Bookmarks. ${languageRuleFor(languageMode)}`,
      },
      { role: "user", content: `${header}Tabs inside:\n${tabLines.join("\n")}` },
    ],
  };
}

function extractNameField(raw: string): string {
  try {
    const obj = JSON.parse(raw) as { name?: unknown };
    if (typeof obj.name === "string") return obj.name;
  } catch {
    const match = raw.match(/"name"\s*:\s*"([^"]+)"/);
    return match ? match[1] : raw.split("\n")[0] || "";
  }
  return "";
}

export function parseRenameResponse(responseBody: string, maxLen = 28): string | null {
  try {
    const parsed = JSON.parse(responseBody) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = (parsed.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
    if (!raw) return null;
    const cleaned = sanitizeDisplayName(extractNameField(raw), maxLen);
    return cleaned.length >= 2 ? cleaned : null;
  } catch {
    return null;
  }
}

function titleCase(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1) : "";
}

export function suggestHeuristicSiteName(tab: SiteTab): string | null {
  const cleaned = sanitizeDisplayName(tab.title || "", 60);
  const firstSegment = cleaned.split(/\s+[|–—·•]\s+|\s+-\s+/)[0]?.trim() || "";
  const chosen = firstSegment.length >= 2 ? firstSegment : cleaned;
  const trimmed = sanitizeDisplayName(chosen, 26);
  if (trimmed.length >= 2 && trimmed !== tab.title) return trimmed;

  const host = hostOf(tab.url).split(".")[0] || "";
  return host.length >= 2 ? titleCase(host) : null;
}

export function shouldCleanFolder(folder: FolderTarget, languageMode: LanguageMode): boolean {
  if (folder.autoNamed) return false;
  const shown = (folder.label || folder.name || "").trim();
  if (isGenericFolderName(shown)) return true;
  return languageMode === "english" && hasNonAscii(shown);
}

type WorkspaceNode = {
  type?: string;
  id?: string;
  name?: string;
  label?: string;
  title?: string;
  url?: string;
  active?: boolean;
  pinned?: boolean;
  items?: WorkspaceNode[];
};

function collectTabsFromNode(node: WorkspaceNode, out: SiteTab[]): void {
  for (const child of node.items || []) {
    if (child.type === "group") {
      collectTabsFromNode(child, out);
    } else if (child.id) {
      out.push({
        id: child.id,
        url: child.url || "",
        title: child.title || child.label || "",
        active: Boolean(child.active),
        pinned: Boolean(child.pinned),
      });
    }
  }
}

function walkWorkspaceGroups(
  nodes: WorkspaceNode[] | undefined,
  windowId: string | undefined,
  byId: Map<string, SiteTab>,
  out: FolderTarget[],
): void {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (node.type !== "group" || !node.id) continue;
    const rawTabs: SiteTab[] = [];
    collectTabsFromNode(node, rawTabs);
    const tabs = rawTabs.map((t) => byId.get(t.id) ?? t);
    if (tabs.length > 0) {
      const name = (node.name || "").trim();
      const label = (node.label || name || "").trim();
      out.push({
        kind: "group",
        id: node.id,
        windowId,
        name,
        label,
        autoNamed: !name && Boolean(label),
        pinned: Boolean(node.pinned),
        tabs,
      });
    }
    walkWorkspaceGroups(node.items, windowId, byId, out);
  }
}

export function extractWorkspaceFolders(
  workspace: unknown,
  allTabs: SiteTab[],
  targetWindow?: string,
): FolderTarget[] {
  const windows =
    workspace && typeof workspace === "object"
      ? (workspace as { windows?: Array<{ id?: string; spaces?: Array<{ pinned?: WorkspaceNode[]; tabs?: WorkspaceNode[] }> }> }).windows
      : null;
  if (!Array.isArray(windows)) return [];

  const byId = new Map(allTabs.map((t) => [t.id, t]));
  const out: FolderTarget[] = [];
  for (const win of windows) {
    if (targetWindow && win.id && win.id !== targetWindow) continue;
    for (const space of win.spaces || []) {
      walkWorkspaceGroups(space.pinned, win.id, byId, out);
      walkWorkspaceGroups(space.tabs, win.id, byId, out);
    }
  }
  return out;
}

export function extractTargetId(
  props: Record<string, unknown> | undefined,
  kind: "tab" | "group",
): string | null {
  if (!props || typeof props !== "object") return null;
  const keys = kind === "tab" ? ["tabId", "id", "key"] : ["groupId", "folderId", "id", "key"];
  for (const k of keys) {
    const val = props[k];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  const nested = props[kind] as { id?: unknown } | undefined;
  return nested && typeof nested.id === "string" && nested.id.trim() ? nested.id.trim() : null;
}

export function suggestHeuristicFolderName(tabs: SiteTab[]): string | null {
  if (tabs.length === 0) return null;
  const counts = new Map<string, number>();

  for (const tab of tabs) {
    const tokens = `${tab.title || ""} ${hostOf(tab.url).split(".")[0] || ""}`
      .toLowerCase()
      .split(/[^a-z0-9\p{L}]+/u)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

    for (const token of new Set(tokens)) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }

  const top = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([word]) => titleCase(word));
  return top.length > 0 ? sanitizeDisplayName(top.join(" "), 24) : null;
}

export type CliApplyReply = {
  ok: boolean;
  results?: Array<{ group?: string; tab?: string }>;
  error?: string;
};

export function buildArdiaBinCandidates(
  homeDir?: string | null,
  configDir?: string | null,
): string[] {
  const candidates: string[] = ["ardia"];
  if (homeDir) {
    candidates.push(
      `${homeDir}/.local/bin/ardia`,
      `${homeDir}/.config/ardia/plugins/cli/bin/ardia`,
    );
  }
  if (configDir) {
    candidates.push(
      `${configDir}/ardia/plugins/cli/bin/ardia`,
      `${configDir}/plugins/cli/bin/ardia`,
    );
  }
  candidates.push("/opt/homebrew/bin/ardia", "/usr/local/bin/ardia");
  return Array.from(new Set(candidates));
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

export function parseCliApplyReply(
  stdout: string,
  stderr: string,
  exitCode: number | null,
): CliApplyReply {
  const parsed = safeParseCliReply(stdout);
  if (parsed && parsed.ok !== false && (exitCode === 0 || exitCode === null)) {
    return { ok: true, results: parsed.results };
  }
  const errObj = parsed?.error;
  const errMsg =
    typeof errObj === "string"
      ? errObj
      : errObj?.message || stderr.trim() || stdout.trim() || `ardia CLI exited with code ${String(exitCode)}`;
  return { ok: false, error: errMsg };
}
