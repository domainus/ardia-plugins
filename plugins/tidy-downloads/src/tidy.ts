export type DownloadEntry = {
  id: string;
  url: string;
  filename: string;
  path: string;
  state: string;
};

export type TabContext = {
  id: string;
  url: string;
  title: string;
  active: boolean;
  lastActiveAt: number;
  private?: boolean;
  discarded?: boolean;
  asleep?: boolean;
  unloaded?: boolean;
};

export type RenameRecord = {
  id: string;
  from: string;
  to: string;
  at: number;
};

export type LanguageMode = "original" | "english";

export const DEFAULT_LLM_URL = "http://127.0.0.1:18434/v1/chat/completions";
export const DEFAULT_LLM_MODEL = "ardia-tiny";

export function hasNonAscii(text: string): boolean {
  return /[^\x00-\x7f]/.test(text);
}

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

export function extractSnapshotSnippet(snapshot: unknown, maxChars = 160): string {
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

const COMPOUND_EXTS = [".tar.gz", ".tar.xz", ".tar.bz2", ".tar.zst", ".user.js", ".d.ts"];

const GENERIC_STEMS = new Set([
  "download", "downloads", "document", "doc", "file", "attachment", "untitled",
  "image", "img", "photo", "picture", "pic", "screenshot", "screen shot", "capture",
  "export", "output", "report", "invoice", "receipt", "statement", "index", "page",
  "content", "media", "video", "audio", "archive", "data", "blob", "tmp", "temp",
]);

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
};

export function imageMimeForFilename(filename: string): string | null {
  const { ext } = splitExt(filename);
  return IMAGE_MIME_BY_EXT[ext.toLowerCase()] ?? null;
}

const GENERIC_PATTERNS: RegExp[] = [
  /^(img|dsc|pxl|mvimg|screenshot|screen[-_ ]?shot|cleanshot|photo|vid|mov|rec|scan)[-_ ]?\d{4,}/i,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^[0-9a-f]{16,}$/i,
  /^\d{6,}$/,
  /^(download|document|file|image|untitled|unnamed|attachment|export|report|invoice)(\s*\(\d+\)|\s*[-_]\s*\d+)?$/i,
];

const SITE_SUFFIX_RE =
  /\s*[-|–—·•]\s*(YouTube|GitHub|Reddit|Google Drive|Google Docs|Dropbox|Notion|Wikipedia|Ardia|X|Twitter|Stack Overflow|Medium|Substack|Twitch|Discord|Gmail|Proton Drive)$/i;

export function splitPath(fullPath: string): { dir: string; base: string } {
  const idx = fullPath.lastIndexOf("/");
  if (idx < 0) return { dir: "", base: fullPath };
  return { dir: fullPath.slice(0, idx), base: fullPath.slice(idx + 1) };
}

export function splitExt(filename: string): { stem: string; ext: string } {
  const lower = filename.toLowerCase();
  for (const cext of COMPOUND_EXTS) {
    if (lower.endsWith(cext) && filename.length > cext.length) {
      return {
        stem: filename.slice(0, filename.length - cext.length),
        ext: filename.slice(filename.length - cext.length),
      };
    }
  }
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return { stem: filename, ext: "" };
  return { stem: filename.slice(0, dot), ext: filename.slice(dot) };
}

export function isMessyStem(stem: string): boolean {
  const trimmed = stem.trim();
  if (!trimmed || trimmed.length <= 2) return true;
  if (/%[0-9a-f]{2}/i.test(trimmed) || /\u00a0/.test(trimmed) || /[_]{2,}|\s{2,}/.test(trimmed)) {
    return true;
  }
  const normalized = trimmed.toLowerCase().replace(/\s*\(\d+\)$/, "").trim();
  if (GENERIC_STEMS.has(normalized)) return true;
  return GENERIC_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function shouldTidyEntry(
  entry: DownloadEntry,
  languageMode: LanguageMode = "original",
): boolean {
  const { base } = splitPath(entry.path || entry.filename);
  const { stem } = splitExt(base);
  if (isMessyStem(stem)) return true;
  return languageMode === "english" && hasNonAscii(stem);
}

export function tryInstantCleanFilename(
  entry: DownloadEntry,
  languageMode: LanguageMode = "original",
): string | null {
  const { base } = splitPath(entry.path || entry.filename);
  const { stem, ext } = splitExt(base);
  if (!isMessyStem(stem)) return null;

  const cleaned = sanitizeFilenameStem(stem);
  if (languageMode === "english" && hasNonAscii(cleaned)) return null;

  const isGeneric =
    cleaned.length < 3 ||
    GENERIC_STEMS.has(cleaned.toLowerCase()) ||
    GENERIC_PATTERNS.some((p) => p.test(cleaned));

  if (!isGeneric && cleaned !== stem) {
    const candidate = `${cleaned}${ext}`;
    return candidate !== base ? candidate : null;
  }
  return null;
}

export function sanitizeFilenameStem(raw: string): string {
  let s = raw;
  try {
    if (/%[0-9a-f]{2}/i.test(s)) s = decodeURIComponent(s);
  } catch {}
  s = s
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .replace(SITE_SUFFIX_RE, "")
    .replace(/[\u00a0\t\r\n]+/g, " ")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/[_]+/g, " ")
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[.\-\s]+|[.\-\s]+$/g, "");
  if (s.length > 80) {
    s = s.slice(0, 80).replace(/\s+\S*$/, "").trim() || s.slice(0, 80).trim();
  }
  return s;
}

export function hostOf(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url);
  return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
}

function urlSlug(url: string): string {
  const noQuery = url.split(/[?#]/)[0] || "";
  const parts = noQuery
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, "")
    .split("/")
    .filter((p) => p && !/^(download|downloads|files|file|raw|blob|assets|media|v\d+|uc|export)$/i.test(p));
  if (parts.length === 0) return "";

  const cleaned = sanitizeFilenameStem(splitExt(parts[parts.length - 1]).stem.replace(/-/g, " "));
  if (cleaned && !isMessyStem(cleaned)) return cleaned;
  if (parts.length < 2) return "";

  const parent = sanitizeFilenameStem(parts[parts.length - 2].replace(/-/g, " "));
  return parent && !isMessyStem(parent) ? parent : "";
}

export function findBestTab(downloadUrl: string, tabs: TabContext[]): TabContext | null {
  const dlHost = hostOf(downloadUrl);
  const candidates = tabs.filter(
    (t) =>
      !t.private &&
      Boolean(t.title) &&
      /^https?:\/\//i.test(t.url) &&
      !/^new tab$/i.test(t.title.trim()),
  );
  const active = candidates.find((t) => t.active);
  if (active && dlHost && (hostOf(active.url) === dlHost || dlHost.endsWith(`.${hostOf(active.url)}`))) {
    return active;
  }
  if (dlHost) {
    const sameHost = candidates
      .filter((t) => hostOf(t.url) === dlHost)
      .sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
    if (sameHost.length > 0) return sameHost[0];
  }
  return active ?? null;
}

export function findBestTabTitle(downloadUrl: string, tabs: TabContext[]): string {
  return findBestTab(downloadUrl, tabs)?.title || "";
}

function dateStamp(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function buildSystemPrompt(languageMode: LanguageMode, hasImage: boolean): string {
  const languageRule =
    languageMode === "english"
      ? "Always translate and write the filename stem in English (short 2-6 word English Title Case)."
      : "CRITICAL: Write the filename stem in the EXACT same language and script as the page title/file (for example, Japanese page title -> Japanese filename stem, Spanish -> Spanish, English -> English). NEVER translate non-English text into English.";

  if (hasImage) {
    return `You rename messy downloaded images into clean, concise, descriptive 2-5 word file names based primarily on what is visible in the image, enriched by the URL, page title, and page excerpt when relevant. Output JSON {"name":"..."} without any file extension, quotes, or slashes. Always use at least 2 descriptive words; NEVER output single generic words like Download, Document, File, Image, Photo, Icon, or Screenshot. ${languageRule}`;
  }

  return `You rename messy browser downloads into clean, concise, human-readable file names using the original name, URL, page title, and page excerpt. Output JSON {"name":"..."} without any file extension, quotes, slashes, or generic words like Download, Document, File, or Image. ${languageRule}`;
}

export type LlmRenameOptions = {
  pageSnippet?: string;
  languageMode?: LanguageMode;
  imageDataUrl?: string | null;
};

function buildUserPromptText(
  entry: DownloadEntry,
  tabs: TabContext[],
  pageSnippet: string,
): string {
  const { base } = splitPath(entry.path || entry.filename);
  const { ext } = splitExt(base);
  const tabTitle = findBestTabTitle(entry.url || "", tabs).slice(0, 140);
  const url = (entry.url || "").slice(0, 220);
  const excerpt = pageSnippet.replace(/\s+/g, " ").trim().slice(0, 160);

  const lines = [
    `Original file: ${base}`,
    `Extension: ${ext || "none"}`,
    `Source URL: ${url || "unknown"}`,
    `Page title: ${tabTitle || "unknown"}`,
  ];
  if (excerpt) lines.push(`Page excerpt: ${excerpt}`);
  return lines.join("\n");
}

export function buildLlmRenamePayload(
  entry: DownloadEntry,
  tabs: TabContext[],
  model: string,
  options: LlmRenameOptions = {},
): Record<string, unknown> {
  const { pageSnippet = "", languageMode = "original", imageDataUrl = null } = options;
  const userText = buildUserPromptText(entry, tabs, pageSnippet);
  const userContent = imageDataUrl
    ? [
        { type: "image_url", image_url: { url: imageDataUrl } },
        { type: "text", text: userText },
      ]
    : userText;

  return {
    model,
    temperature: 0,
    max_tokens: 32,
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: buildSystemPrompt(languageMode, Boolean(imageDataUrl)) },
      { role: "user", content: userContent },
    ],
  };
}

function extractRawNameField(rawContent: string): string {
  try {
    const obj = JSON.parse(rawContent) as { name?: unknown };
    if (typeof obj.name === "string") return obj.name;
  } catch {
    const match = rawContent.match(/"name"\s*:\s*"([^"]+)"/);
    return match ? match[1] : rawContent.split("\n")[0] || "";
  }
  return "";
}

function extractCompletionContent(responseBody: string): string {
  try {
    const parsed = JSON.parse(responseBody) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return (parsed.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
  } catch {
    return "";
  }
}

export function parseLlmFilenameResponse(
  responseBody: string,
  entry: DownloadEntry,
): string | null {
  const rawContent = extractCompletionContent(responseBody);
  if (!rawContent) return null;

  const { base } = splitPath(entry.path || entry.filename);
  const { ext } = splitExt(base);
  let rawName = extractRawNameField(rawContent);
  if (ext && rawName.toLowerCase().endsWith(ext.toLowerCase())) {
    rawName = rawName.slice(0, rawName.length - ext.length);
  }

  const cleaned = sanitizeFilenameStem(rawName);
  if (cleaned.length < 3 || isMessyStem(cleaned)) return null;

  const candidate = `${cleaned}${ext}`;
  return candidate === base ? null : candidate;
}

function chooseHeuristicStem(entry: DownloadEntry, tabs: TabContext[]): string {
  const tabTitle = sanitizeFilenameStem(findBestTabTitle(entry.url || "", tabs));
  if (tabTitle.length >= 3 && !GENERIC_STEMS.has(tabTitle.toLowerCase())) return tabTitle;

  const slug = urlSlug(entry.url || "");
  if (slug.length >= 3) return slug;

  const host = hostOf(entry.url || "").split(".")[0] || "";
  return host.length >= 2 ? `${host} ${dateStamp()}` : "";
}

export function suggestCleanFilename(entry: DownloadEntry, tabs: TabContext[]): string | null {
  const instant = tryInstantCleanFilename(entry);
  if (instant) return instant;

  const { base } = splitPath(entry.path || entry.filename);
  const { stem, ext } = splitExt(base);
  if (!isMessyStem(stem)) return null;

  const chosen = chooseHeuristicStem(entry, tabs);
  if (!chosen) return null;

  const candidate = `${chosen}${ext}`;
  return candidate === base ? null : candidate;
}
