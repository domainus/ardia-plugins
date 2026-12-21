export type LooseTab = {
  id: string;
  windowId: string;
  profile: string;
  url: string;
  title: string;
  pinned: boolean;
  groupId: string | null;
  private: boolean;
  discarded?: boolean;
  asleep?: boolean;
  unloaded?: boolean;
  snippet?: string;
};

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

export type TopicCluster = {
  name: string;
  color: GroupColor;
  icon: string;
  tabIds: string[];
};

export type LanguageMode = "original" | "english";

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

export function extractSnapshotSnippet(snapshot: unknown, maxChars = 140): string {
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

type TopicRule = {
  name: string;
  color: GroupColor;
  icon: string;
  hosts: RegExp;
  keywords: RegExp;
};

const TOPIC_RULES: TopicRule[] = [
  {
    name: "AI & Agents",
    color: "purple",
    icon: "symbol:sparkles",
    hosts:
      /(^|\.)(claude\.ai|anthropic\.com|chatgpt\.com|openai\.com|gemini\.google\.com|aistudio\.google\.com|huggingface\.co|deepseek\.com|perplexity\.ai|t3\.chat|openrouter\.ai|ollama\.com|lmarena\.ai|poe\.com|cursor\.com|antigravity\.google)$/i,
    keywords: /\b(llm|gpt|claude|gemini|deepseek|agent|prompt|transformer|diffusion|mlx|vllm|llamacpp|ollama|mcp)\b/i,
  },
  {
    name: "Code & Dev",
    color: "blue",
    icon: "symbol:chevron.left.forwardslash.chevron.right",
    hosts:
      /(^|\.)(github\.com|gitlab\.com|bitbucket\.org|stackoverflow\.com|stackexchange\.com|npmjs\.com|crates\.io|docs\.rs|pypi\.org|developer\.mozilla\.org|devdocs\.io|vercel\.com|netlify\.com|supabase\.com|docker\.com|kubernetes\.io|rust-lang\.org|typescriptlang\.org|python\.org|go\.dev|localhost|127\.0\.0\.1)$/i,
    keywords: /\b(pull request|commit|issue #|repository|api docs|documentation|typescript|rust|python|docker|systemd|linux|git|cargo|homebrew)\b/i,
  },
  {
    name: "Homelab & Infra",
    color: "cyan",
    icon: "symbol:server.rack",
    hosts:
      /(^|\.)(netbird\.io|netbird\.selfhosted|tailscale\.com|cloudflare\.com|truenas\.com|proxmox\.com|home-assistant\.io|homey\.app|synology\.com|ubiquiti\.com|ui\.com|grafana\.com)$|^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/i,
    keywords: /\b(truenas|netbird|wireguard|homelab|zfs|nas|proxmox|traefik|reverse proxy|home assistant|mutagen|syncthing|selfhosted)\b/i,
  },
  {
    name: "Media & Streams",
    color: "red",
    icon: "symbol:play.rectangle.fill",
    hosts:
      /(^|\.)(youtube\.com|youtu\.be|twitch\.tv|spotify\.com|music\.apple\.com|soundcloud\.com|netflix\.com|disneyplus\.com|crunchyroll\.com|hulu\.com|max\.com|plex\.tv|vimeo\.com|kick\.com|bandcamp\.com)$/i,
    keywords: /\b(watch|livestream|episode|playlist|podcast|trailer|jellyfin|plex)\b/i,
  },
  {
    name: "Gaming",
    color: "orange",
    icon: "symbol:gamecontroller.fill",
    hosts:
      /(^|\.)(steampowered\.com|steamcommunity\.com|protondb\.com|steamdb\.info|nexusmods\.com|ign\.com|pcgamer\.com|eurogamer\.net|epicgames\.com|gog\.com|itch\.io|howlongtobeat\.com|fandom\.com|wiki\.gg|fextralife\.com|bazzite\.gg)$/i,
    keywords: /\b(steam|proton|bazzite|walkthrough|boss guide|modding|mods|fps|rpg|dlc|patch notes|tier list|playstation|nintendo|xbox)\b/i,
  },
  {
    name: "Shopping",
    color: "yellow",
    icon: "symbol:cart.fill",
    hosts:
      /(^|\.)(amazon\.com|newegg\.com|bestbuy\.com|ebay\.com|aliexpress\.com|microcenter\.com|walmart\.com|target\.com|bhphotovideo\.com|etsy\.com|ikea\.com|apple\.com|shopify\.com|slickdeals\.net)$/i,
    keywords: /\b(checkout|shopping cart|buy now|price|deal|order status|shipping|track package)\b/i,
  },
  {
    name: "Social & News",
    color: "pink",
    icon: "symbol:bubble.left.and.bubble.right.fill",
    hosts:
      /(^|\.)(reddit\.com|old\.reddit\.com|x\.com|twitter\.com|news\.ycombinator\.com|bsky\.app|mastodon\.social|threads\.net|discord\.com|instagram\.com|linkedin\.com|substack\.com|theverge\.com|arstechnica\.com|techcrunch\.com|nytimes\.com|reuters\.com|bloomberg\.com)$/i,
    keywords: /\b(breaking news|hacker news|subreddit|thread|newsletter)\b/i,
  },
  {
    name: "Mail & Work",
    color: "green",
    icon: "symbol:tray.full.fill",
    hosts:
      /(^|\.)(mail\.google\.com|mail\.proton\.me|drive\.proton\.me|calendar\.google\.com|docs\.google\.com|drive\.google\.com|sheets\.google\.com|notion\.so|linear\.app|slack\.com|figma\.com|miro\.com|jira\.atlassian\.com|trello\.com|zoom\.us|meet\.google\.com)$/i,
    keywords: /\b(inbox|calendar|meeting|spreadsheet|roadmap|sprint|workspace|invoice)\b/i,
  },
  {
    name: "Reading & Research",
    color: "grey",
    icon: "symbol:book.fill",
    hosts:
      /(^|\.)(wikipedia\.org|arxiv\.org|medium\.com|goodreads\.com|archive\.org|scholar\.google\.com|nature\.com|sciencedirect\.com)$/i,
    keywords: /\b(paper|research|study|wikipedia|essay|article|handbook|guide)\b/i,
  },
];

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "your", "you", "are",
  "was", "have", "has", "how", "what", "why", "when", "where", "who", "all",
  "new", "home", "page", "tab", "site", "web", "app", "com", "org", "net",
  "www", "http", "https", "html", "about", "login", "sign", "free", "best",
  "top", "online", "official", "index", "search", "view", "open", "edit",
]);

const FALLBACK_COLORS: GroupColor[] = ["blue", "purple", "cyan", "green", "orange", "pink", "yellow", "grey"];
const ALL_COLORS: GroupColor[] = ["blue", "purple", "cyan", "green", "orange", "pink", "yellow", "red", "grey"];

const ICON_MATCHERS: Array<[RegExp, string]> = [
  [/(ai|llm|agent|model|ml|prompt)/, "symbol:sparkles"],
  [/(code|dev|git|rust|python|linux|script|api|tech|program)/, "symbol:chevron.left.forwardslash.chevron.right"],
  [/(homelab|infra|server|nas|network|truenas|zfs|docker|sync|vpn|ssh)/, "symbol:server.rack"],
  [/(video|media|stream|music|youtube|watch|podcast|movie)/, "symbol:play.rectangle.fill"],
  [/(game|gaming|steam|play|mod|elden|rpg|fps)/, "symbol:gamecontroller.fill"],
  [/(shop|buy|store|cart|deal|order|hardware|gpu)/, "symbol:cart.fill"],
  [/(mail|work|doc|calendar|chat|slack|office|task)/, "symbol:tray.full.fill"],
  [/(news|social|reddit|forum|post|feed)/, "symbol:bubble.left.and.bubble.right.fill"],
  [/(read|research|study|wiki|book|paper|learn|guide)/, "symbol:book.fill"],
];

export function hostOf(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:]+)/i.exec(url);
  return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
}

function titleTokens(tab: LooseTab): string[] {
  const text = `${tab.title || ""} ${tab.snippet || ""} ${hostOf(tab.url).split(".")[0] || ""}`.toLowerCase();
  return Array.from(
    new Set(
      text
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w)),
    ),
  );
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function iconForTopicName(name: string): string {
  const lower = name.toLowerCase();
  const matched = ICON_MATCHERS.find(([re]) => re.test(lower));
  return matched ? matched[1] : "symbol:sparkles";
}

const VAGUE_TOPICS = new Set([
  "none", "other", "misc", "general", "various", "tabs", "websites", "sites",
  "pages", "web", "browser", "tools", "software", "tech", "reading", "media",
  "platforms", "apps", "links", "untitled", "unknown",
]);

function cleanTopicLabel(raw: string): string {
  return raw
    .replace(/\.{2,}$|…+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);
}

export function buildLlmTabClusterPayload(
  tabs: LooseTab[],
  model: string,
  languageMode: LanguageMode = "original",
): Record<string, unknown> {
  const n = tabs.length;
  const snippetBudget = n > 12 ? 90 : 135;
  const lines = tabs.map((t, idx) => {
    const host = hostOf(t.url) || "web";
    const title = (t.title || host).replace(/\s+/g, " ").trim().slice(0, 72);
    const snippet = (t.snippet || "").replace(/\s+/g, " ").trim().slice(0, snippetBudget);
    return snippet ? `${idx + 1}: ${title} (${host}) — ${snippet}` : `${idx + 1}: ${title} (${host})`;
  });

  const langRule =
    languageMode === "english"
      ? "Always translate and write every topic in concise 1-3 word English Title Case."
      : "IMPORTANT: Match each topic to the exact language and script of its tab (e.g. Japanese -> Japanese, English -> English). Do NOT translate non-English titles into English.";

  const systemPrompt =
    `Label each browser tab with a concise, accurate 1-3 word topic. ${langRule}\n` +
    '- If 2+ tabs belong to the EXACT SAME specific project, book/series, trip, or subject, give them the IDENTICAL topic string (e.g. "Bun" for Bun docs + Bun PRs; "Kyoto Trip" for Kyoto hotels + Shinkansen tickets).\n' +
    '- If a tab does NOT share a specific topic with any other tab, give it its own distinct specific topic — NEVER lump unrelated tabs under vague umbrellas like "Tech", "Tools", "Reading", "Software", or "General".\n' +
    "Output one entry per tab 1..N in order.";

  return {
    model,
    temperature: 0,
    max_tokens: Math.min(640, 80 + n * 36),
    cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "tab_topics",
        strict: true,
        schema: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  tab: { type: "integer" },
                  topic: { type: "string" },
                },
                required: ["tab", "topic"],
                additionalProperties: false,
              },
            },
          },
          required: ["items"],
          additionalProperties: false,
        },
      },
    },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: lines.join("\n") },
    ],
  };
}

function parseJsonLoose(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function normalizePerTabItems(rawItems: unknown[], tabs: LooseTab[]): TopicCluster[] {
  const validTabIds = new Set(tabs.map((t) => t.id));
  const used = new Set<string>();
  const buckets = new Map<string, { name: string; tabIds: string[] }>();

  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as { tab?: unknown; topic?: unknown };
    const tabId = resolveTabRef(obj.tab, tabs, validTabIds);
    const label = typeof obj.topic === "string" ? cleanTopicLabel(obj.topic) : "";
    const key = label.toLowerCase();
    if (!tabId || used.has(tabId) || !key || VAGUE_TOPICS.has(key)) continue;

    used.add(tabId);
    const bucket = buckets.get(key) ?? { name: label, tabIds: [] };
    bucket.tabIds.push(tabId);
    buckets.set(key, bucket);
  }

  let colorIdx = 0;
  return Array.from(buckets.values())
    .filter((b) => b.tabIds.length >= 2)
    .map((b) => ({
      name: b.name,
      color: FALLBACK_COLORS[colorIdx++ % FALLBACK_COLORS.length],
      icon: iconForTopicName(b.name),
      tabIds: b.tabIds,
    }));
}

export function parseLlmClusterResponse(responseBody: string, tabs: LooseTab[]): TopicCluster[] | null {
  let parsed: { choices?: Array<{ message?: { content?: string } }> };
  try {
    parsed = JSON.parse(responseBody) as { choices?: Array<{ message?: { content?: string } }> };
  } catch {
    return null;
  }

  const content = (parsed.choices?.[0]?.message?.content || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  if (!content) return null;

  const data = parseJsonLoose(content);
  if (!data || typeof data !== "object") return null;

  if (Array.isArray(data)) return normalizeLlmClusters(data, tabs);
  const obj = data as { items?: unknown; groups?: unknown };
  if (Array.isArray(obj.items)) return normalizePerTabItems(obj.items, tabs);
  if (Array.isArray(obj.groups)) return normalizeLlmClusters(obj.groups, tabs);
  return null;
}

function matchTopicRule(tab: LooseTab): TopicRule | null {
  const host = hostOf(tab.url);
  const byHost = TOPIC_RULES.find((rule) => rule.hosts.test(host));
  if (byHost) return byHost;

  const text = `${tab.title || ""} ${tab.snippet || ""} ${tab.url || ""}`;
  return TOPIC_RULES.find((rule) => rule.keywords.test(text)) ?? null;
}

function clusterBySharedTokens(unassigned: LooseTab[]): TopicCluster[] {
  const tokenMap = new Map<string, LooseTab[]>();
  for (const tab of unassigned) {
    for (const tok of titleTokens(tab)) {
      const list = tokenMap.get(tok) ?? [];
      list.push(tab);
      tokenMap.set(tok, list);
    }
  }

  const used = new Set<string>();
  const clusters: TopicCluster[] = [];
  const ranked = Array.from(tokenMap.entries())
    .filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length);

  let colorIdx = 0;
  for (const [tok, list] of ranked) {
    const fresh = list.filter((t) => !used.has(t.id));
    if (fresh.length < 2) continue;
    for (const t of fresh) used.add(t.id);
    clusters.push({
      name: titleCase(tok),
      color: FALLBACK_COLORS[colorIdx++ % FALLBACK_COLORS.length],
      icon: "symbol:folder.fill",
      tabIds: fresh.map((t) => t.id),
    });
  }
  return clusters;
}

export function classifyHeuristic(tabs: LooseTab[]): TopicCluster[] {
  const buckets = new Map<string, { rule: TopicRule; tabs: LooseTab[] }>();
  const unassigned: LooseTab[] = [];

  for (const tab of tabs) {
    const matched = matchTopicRule(tab);
    if (!matched) {
      unassigned.push(tab);
      continue;
    }
    const bucket = buckets.get(matched.name) ?? { rule: matched, tabs: [] };
    bucket.tabs.push(tab);
    buckets.set(matched.name, bucket);
  }

  const clusters: TopicCluster[] = [];
  for (const { rule, tabs: members } of buckets.values()) {
    if (members.length >= 2) {
      clusters.push({
        name: rule.name,
        color: rule.color,
        icon: rule.icon,
        tabIds: members.map((t) => t.id),
      });
    } else {
      unassigned.push(...members);
    }
  }

  return [...clusters, ...clusterBySharedTokens(unassigned)];
}

function resolveTabRef(ref: unknown, tabs: LooseTab[], validTabIds: Set<string>): string | null {
  if (typeof ref === "number" && Number.isInteger(ref) && ref >= 1 && ref <= tabs.length) {
    return tabs[ref - 1].id;
  }
  if (typeof ref !== "string") return null;
  if (validTabIds.has(ref)) return ref;
  if (!/^\d+$/.test(ref)) return null;
  const n = Number(ref);
  return n >= 1 && n <= tabs.length ? tabs[n - 1].id : null;
}

function collectClusterTabIds(
  rawRefs: unknown[],
  tabs: LooseTab[],
  validTabIds: Set<string>,
  used: Set<string>,
): string[] {
  const ids: string[] = [];
  for (const ref of rawRefs) {
    const resolved = resolveTabRef(ref, tabs, validTabIds);
    if (resolved && !used.has(resolved) && !ids.includes(resolved)) {
      ids.push(resolved);
    }
  }
  return ids;
}

function parseRawClusterEntry(
  entry: unknown,
  tabs: LooseTab[],
  validTabIds: Set<string>,
  used: Set<string>,
  fallbackColor: GroupColor,
): TopicCluster | null {
  if (!entry || typeof entry !== "object") return null;
  const obj = entry as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 32) : "";
  const rawRefs = Array.isArray(obj.tabs) ? obj.tabs : Array.isArray(obj.tabIds) ? obj.tabIds : [];
  const ids = collectClusterTabIds(rawRefs, tabs, validTabIds, used);
  if (!name || ids.length < 2) return null;

  const rawColor = typeof obj.color === "string" ? obj.color.toLowerCase() : "";
  const color = (ALL_COLORS.includes(rawColor as GroupColor) ? rawColor : fallbackColor) as GroupColor;
  return { name, color, icon: iconForTopicName(name), tabIds: ids };
}

export function normalizeLlmClusters(raw: unknown, tabs: LooseTab[]): TopicCluster[] {
  if (!Array.isArray(raw)) return [];
  const validTabIds = new Set(tabs.map((t) => t.id));
  const used = new Set<string>();
  const out: TopicCluster[] = [];

  for (const entry of raw) {
    const fallbackColor = FALLBACK_COLORS[out.length % FALLBACK_COLORS.length];
    const cluster = parseRawClusterEntry(entry, tabs, validTabIds, used, fallbackColor);
    if (!cluster) continue;
    for (const id of cluster.tabIds) used.add(id);
    out.push(cluster);
  }
  return out;
}
