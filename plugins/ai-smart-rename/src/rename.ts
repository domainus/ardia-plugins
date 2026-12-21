export type LanguageMode = "original" | "english";
export type NamingStyle = "concise" | "with-site" | "minimal";
export type GroupColor =
  | "grey"
  | "blue"
  | "red"
  | "yellow"
  | "green"
  | "pink"
  | "purple"
  | "cyan"
  | "orange";

export type FolderStyle = {
  icon: string;
  color: GroupColor;
};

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
  icon?: string | null;
  color?: string | null;
  autoNamed?: boolean;
  pinned?: boolean;
  tabs: SiteTab[];
};

export type RenameOptions = {
  pageSnippet?: string;
  languageMode?: LanguageMode;
  namingStyle?: NamingStyle;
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
  "option", "menuitem", "menubar", "navigation", "banner", "contentinfo",
  "scrollbar", "slider", "switch", "tab", "tablist", "toolbar", "img", "image",
]);

const LOGIN_OR_ERROR_RE =
  /^(ログイン|sign\s*in|log\s*in|login|access denied|403 forbidden|404 not found|just a moment|verify you are human|age verification)/i;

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

export function stripNotificationBadge(title: string): string {
  return (title || "").replace(NOTIF_PREFIX_RE, "").trim();
}

export function hasNotificationBadge(title: string): boolean {
  return NOTIF_PREFIX_RE.test((title || "").trim());
}

export function healthUrlFromChatUrl(chatUrl: string): string {
  const trimmed = (chatUrl || "").trim();
  const m = /^(https?:\/\/[^/]+)/i.exec(trimmed);
  return m ? `${m[1]}/health` : "http://127.0.0.1:18434/health";
}

export function matchesSearchQuery(haystack: string, query: string): boolean {
  const needle = (query || "").trim().toLowerCase();
  if (!needle) return true;
  return (haystack || "").toLowerCase().includes(needle);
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

export function extractSnapshotSnippet(snapshot: unknown, maxChars = 320): string {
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
  return joinChunksWithinBudget([...headings.slice(0, 4), ...texts], maxChars);
}

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[::1\])|\.(local|internal|lan|home|selfhosted)$/i;

export function isPublicHttpUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url || "")) return false;
  const host = hostOf(url);
  return Boolean(host) && !PRIVATE_HOST_RE.test(host);
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchMetaContent(head: string, key: string): string {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const forward = new RegExp(
    `<meta[^>]+(?:property|name)=["']${esc}["'][^>]+content=["']([^"']{3,300})["']`,
    "i",
  );
  const reverse = new RegExp(
    `<meta[^>]+content=["']([^"']{3,300})["'][^>]+(?:property|name)=["']${esc}["']`,
    "i",
  );
  const m = forward.exec(head) || reverse.exec(head);
  return m ? decodeHtmlEntities(m[1]) : "";
}

export function extractSnapshotTitle(snapshot: unknown): string {
  if (!snapshot || typeof snapshot !== "object") return "";
  const title = (snapshot as { title?: unknown }).title;
  return typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
}

export function extractHtmlMetadataSnippet(html: string, maxChars = 320): string {
  if (!html || typeof html !== "string") return "";
  const slice = html.slice(0, 80_000);
  const h1Match = /<h1[^>]*>([\s\S]{3,300}?)<\/h1>/i.exec(slice);
  const titleMatch = /<title[^>]*>([\s\S]{3,240}?)<\/title>/i.exec(slice);
  const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : "";
  if (rawTitle && LOGIN_OR_ERROR_RE.test(rawTitle)) return "";

  const candidates = [
    matchMetaContent(slice, "og:title"),
    h1Match ? decodeHtmlEntities(h1Match[1]) : "",
    matchMetaContent(slice, "og:description"),
    matchMetaContent(slice, "description"),
    rawTitle,
  ].filter((c) => c.length >= 4 && !CHROME_NOISE_RE.test(c) && !LOGIN_OR_ERROR_RE.test(c));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const text of candidates) {
    const k = text.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(text);
  }
  return joinChunksWithinBudget(unique, maxChars);
}

function buildRenameResponseFormat(
  mode: LanguageMode,
  maxLen: number,
  includeSubject = false,
): Record<string, unknown> {
  if (mode !== "english") return { type: "json_object" };
  const nameField = { type: "string", pattern: `^[A-Za-z0-9 &:+/().'-]{2,${maxLen}}$` };
  const properties = includeSubject
    ? { subject: { type: "string" }, name: nameField }
    : { name: nameField };
  return {
    type: "json_schema",
    json_schema: {
      name: includeSubject ? "rename_en_cot" : "rename_en",
      strict: true,
      schema: {
        type: "object",
        properties,
        required: includeSubject ? ["subject", "name"] : ["name"],
        additionalProperties: false,
      },
    },
  };
}

function styleRuleFor(style: NamingStyle): { maxLen: number; rule: string } {
  if (style === "minimal") {
    return {
      maxLen: 20,
      rule: "Use an ultra-compact 1-2 word label (max 20 chars).",
    };
  }
  if (style === "with-site") {
    return {
      maxLen: 36,
      rule: 'Prefix the short specific title with the recognizable site/brand name and a middot when helpful (e.g. "YouTube · Rasterflesh AR", "GitHub · Bun PRs", max 36 chars).',
    };
  }
  return {
    maxLen: 34,
    rule: "Use a crisp, specific 1-5 word label (max 34 chars).",
  };
}

export function buildSiteRenamePayload(
  tab: SiteTab,
  model: string,
  options: RenameOptions = {},
): Record<string, unknown> {
  const languageMode = options.languageMode ?? "original";
  const namingStyle = options.namingStyle ?? "concise";
  const { maxLen, rule: styleRule } = styleRuleFor(namingStyle);
  const snippet = (options.pageSnippet ?? tab.snippet ?? "").replace(/\s+/g, " ").trim().slice(0, 320);
  const host = hostOf(tab.url) || "web";
  const lines: string[] = [];
  if (snippet) lines.push(`Page content: ${snippet}`);
  lines.push(`Page title: ${(tab.title || "").slice(0, 200)}`);
  lines.push(`Site (secondary): ${host}`);

  const systemPrompt =
    languageMode === "english"
      ? `Create a short, specific English browser tab label from the page title and content. ${styleRule}\n` +
        "Step 1 (subject): Extract ONLY the core specific book, product, video, article, repo, or page title in its original language (strip store names, author lists, publisher names, free-preview slogans, and notification counts).\n" +
        `Step 2 (name): Always translate that exact "subject" into English Title Case (max ${maxLen} chars). If already English, shorten cleanly. NEVER fall back to just the website/store name.`
      : `You create short, specific sidebar labels for browser tabs. ${styleRule}\n` +
        "- Focus on the SPECIFIC book, product, video, article, repo, or page subject shown in the page content/title.\n" +
        "- NEVER name a specific item/product/book/video page after just the storefront or website domain.\n" +
        "- CRITICAL: Keep the EXACT same language and script as the page content/title (Japanese -> Japanese, Spanish -> Spanish, English -> English). NEVER translate non-English text into English.\n" +
        "- Strip notification counts like (5), store names, author lists, publisher tags, and SEO suffixes.\n" +
        'Output ONLY JSON {"name":"..."}.';

  return {
    model,
    temperature: 0,
    max_tokens: languageMode === "english" ? 72 : 40,
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: buildRenameResponseFormat(languageMode, maxLen, languageMode === "english"),
    messages: [
      { role: "system", content: systemPrompt },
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
    const title = (t.title || host).replace(/\s+/g, " ").trim().slice(0, 96);
    const snippet = (t.snippet || "").replace(/\s+/g, " ").trim().slice(0, 140);
    return snippet
      ? `${idx + 1}. ${title} — ${snippet} [${host}]`
      : `${idx + 1}. ${title} [${host}]`;
  });

  const header = folder.name ? `Current folder name: ${folder.name}\n` : "";
  const footer = languageMode === "english" ? "\nWrite the folder name in ENGLISH:" : "";
  const langRule =
    languageMode === "english"
      ? "Always translate and write the folder name in concise ASCII English Title Case."
      : "CRITICAL: Write the name in the EXACT same language and script as the tabs (Japanese -> Japanese, English -> English). NEVER translate non-English text into English.";

  return {
    model,
    temperature: 0,
    max_tokens: 36,
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: buildRenameResponseFormat(languageMode, 28),
    messages: [
      {
        role: "system",
        content:
          `You name browser tab groups and pinned folders based on the actual content and titles of the tabs inside them. Produce one crisp, accurate 1-3 word label (max 28 chars) describing what the pages are about (e.g. "AI Dev", "Light Novels", "Tokyo Trip", "Home Server"). Avoid generic words like Folder, Group, Tabs, Bookmarks, or crude subdomain fragments like "R18 Book". Output JSON {"name":"..."} with no quotes or emojis. ${langRule}`,
      },
      { role: "user", content: `${header}Tabs inside:\n${tabLines.join("\n")}${footer}` },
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
  customTitle?: string | null;
  icon?: string | null;
  color?: string | null;
  url?: string;
  active?: boolean;
  pinned?: boolean;
  items?: WorkspaceNode[];
};

function collectCustomTitledIds(nodes: WorkspaceNode[] | undefined, out: Set<string>): void {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (node.id && typeof node.customTitle === "string" && node.customTitle.trim()) {
      out.add(node.id);
    }
    if (Array.isArray(node.items)) collectCustomTitledIds(node.items, out);
  }
}

export function extractWorkspaceCustomTitledIds(workspace: unknown): string[] {
  const windows =
    workspace && typeof workspace === "object"
      ? (workspace as { windows?: Array<{ spaces?: Array<{ topApps?: WorkspaceNode[]; pinned?: WorkspaceNode[]; tabs?: WorkspaceNode[] }> }> }).windows
      : null;
  if (!Array.isArray(windows)) return [];
  const out = new Set<string>();
  for (const win of windows) {
    for (const space of win.spaces || []) {
      collectCustomTitledIds(space.topApps, out);
      collectCustomTitledIds(space.pinned, out);
      collectCustomTitledIds(space.tabs, out);
    }
  }
  return Array.from(out);
}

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
        icon: node.icon ?? null,
        color: node.color ?? null,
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

const VALID_GROUP_COLORS: GroupColor[] = [
  "blue", "purple", "cyan", "green", "orange", "pink", "yellow", "red", "grey",
];

export const QUICK_STYLE_ICONS = [
  "symbol:film.fill",
  "symbol:book.closed.fill",
  "symbol:terminal.fill",
  "symbol:gamecontroller.fill",
  "symbol:server.rack",
  "symbol:brain",
  "symbol:cart.fill",
  "symbol:music.note",
  "symbol:briefcase.fill",
  "symbol:star.fill",
];

const FOLDER_STYLE_ICONS = [
  ...QUICK_STYLE_ICONS,
  "symbol:banknote.fill",
  "symbol:newspaper.fill",
  "symbol:mountain.2.fill",
  "symbol:flask.fill",
  "symbol:lightbulb.fill",
  "symbol:house.fill",
  "symbol:paintpalette.fill",
  "symbol:graduationcap.fill",
  "symbol:heart.fill",
  "symbol:flame.fill",
];

const STYLE_RULES: Array<[RegExp, FolderStyle]> = [
  [/(youtube|video|stream|twitch|netflix|watch|movie|anime|tv)/i, { icon: "symbol:film.fill", color: "red" }],
  [/(book|novel|manga|bookwalker|read|wiki|paper|study|docs)/i, { icon: "symbol:book.closed.fill", color: "purple" }],
  [/(github|gitlab|code|dev|rust|bun|typescript|python|terminal|api)/i, { icon: "symbol:terminal.fill", color: "blue" }],
  [/(game|gaming|steam|itch\.io|proton|rpg|mod|playstation|nintendo)/i, { icon: "symbol:gamecontroller.fill", color: "orange" }],
  [/(server|homelab|truenas|netbird|docker|proxmox|nas|infra|cloud)/i, { icon: "symbol:server.rack", color: "cyan" }],
  [/(ai|llm|agent|claude|gemini|openai|qwen|hugging|model)/i, { icon: "symbol:brain", color: "purple" }],
  [/(shop|amazon|cart|buy|store|deal|ebay|price)/i, { icon: "symbol:cart.fill", color: "yellow" }],
  [/(bank|finance|money|tax|invoice|budget|stock|crypto)/i, { icon: "symbol:banknote.fill", color: "green" }],
  [/(travel|trip|hotel|flight|tokyo|kyoto|map|vacation)/i, { icon: "symbol:mountain.2.fill", color: "cyan" }],
  [/(music|spotify|audio|podcast|soundcloud)/i, { icon: "symbol:music.note", color: "pink" }],
  [/(news|reddit|hacker news|blog|substack|article)/i, { icon: "symbol:newspaper.fill", color: "grey" }],
];

export function suggestHeuristicFolderStyle(folder: FolderTarget): FolderStyle {
  const corpus = [
    folder.label,
    folder.name,
    ...folder.tabs.slice(0, 8).map((t) => `${t.title} ${hostOf(t.url)}`),
  ].join(" ");
  const matched = STYLE_RULES.find(([re]) => re.test(corpus));
  return matched ? matched[1] : { icon: "symbol:star.fill", color: "blue" };
}

export function buildFolderStylePayload(folder: FolderTarget, model: string): Record<string, unknown> {
  const sample = folder.tabs
    .slice(0, 8)
    .map((t, i) => `${i + 1}. ${(t.title || hostOf(t.url)).slice(0, 72)} (${hostOf(t.url)})`)
    .join("\n");
  return {
    model,
    temperature: 0,
    max_tokens: 32,
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "folder_style",
        strict: true,
        schema: {
          type: "object",
          properties: {
            icon: { type: "string", enum: FOLDER_STYLE_ICONS },
            color: { type: "string", enum: VALID_GROUP_COLORS },
          },
          required: ["icon", "color"],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: "system",
        content:
          "Pick the most fitting SF Symbol icon and matching group color for a browser tab folder.\n" +
          "Icon guide: film.fill=video/YouTube/movies, book.closed.fill=books/manga/novels/reading, terminal.fill=GitHub/code/dev, gamecontroller.fill=games/Steam/Itch, server.rack=homelab/servers, brain=AI/ML, cart.fill=shopping, banknote.fill=finance, music.note=music/audio, newspaper.fill=news/articles, mountain.2.fill=travel, briefcase.fill=work, flask.fill=science, lightbulb.fill=ideas, paintpalette.fill=design/art, graduationcap.fill=study, house.fill=home, star.fill=favorites.",
      },
      {
        role: "user",
        content: `Folder: ${folder.label || folder.name || "Untitled"}\nTabs:\n${sample}`,
      },
    ],
  };
}

export function parseFolderStyleResponse(responseBody: string): FolderStyle | null {
  try {
    const parsed = JSON.parse(responseBody) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = (parsed.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
    if (!raw) return null;
    const obj = JSON.parse(raw) as { icon?: unknown; color?: unknown };
    if (
      typeof obj.icon === "string" &&
      FOLDER_STYLE_ICONS.includes(obj.icon) &&
      typeof obj.color === "string" &&
      VALID_GROUP_COLORS.includes(obj.color as GroupColor)
    ) {
      return { icon: obj.icon, color: obj.color as GroupColor };
    }
  } catch {}
  return null;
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
