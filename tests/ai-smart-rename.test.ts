import { describe, expect, test } from "bun:test";
import {
  buildArdiaBinCandidates,
  buildFolderRenamePayload,
  buildFolderStylePayload,
  buildSiteRenamePayload,
  extractHtmlMetadataSnippet,
  extractSnapshotSnippet,
  extractSnapshotTitle,
  extractTargetId,
  extractWorkspaceCustomTitledIds,
  extractWorkspaceFolders,
  hasNotificationBadge,
  healthUrlFromChatUrl,
  isGenericFolderName,
  isMessySiteTitle,
  isPublicHttpUrl,
  matchesSearchQuery,
  parseCliApplyReply,
  parseFolderStyleResponse,
  parseRenameResponse,
  sanitizeDisplayName,
  shouldCleanFolder,
  stripNotificationBadge,
  suggestHeuristicFolderName,
  suggestHeuristicFolderStyle,
  suggestHeuristicSiteName,
} from "../plugins/ai-smart-rename/src/rename";

describe("ai-smart-rename", () => {
  test("detects generic and overly long folder names", () => {
    expect(isGenericFolderName("")).toBe(true);
    expect(isGenericFolderName("New Folder")).toBe(true);
    expect(isGenericFolderName("Untitled Group 2")).toBe(true);
    expect(isGenericFolderName("A Very Long Unreadable Folder Title Here")).toBe(true);
    expect(isGenericFolderName("AI Dev")).toBe(false);
    expect(isGenericFolderName("Home Server")).toBe(false);
  });

  test("detects messy site titles with notification counts or SEO bloat", () => {
    expect(isMessySiteTitle("(14) Inbox - Gmail")).toBe(true);
    expect(isMessySiteTitle("https://example.com/app")).toBe(true);
    expect(isMessySiteTitle("Dashboard | Production Cloud Console")).toBe(true);
    expect(isMessySiteTitle("Very Long Article Title That Overflows Sidebar")).toBe(true);
    expect(isMessySiteTitle("Linear")).toBe(false);
    expect(isMessySiteTitle("Bun Docs")).toBe(false);
  });

  test("sanitizes display names while preserving Unicode", () => {
    expect(sanitizeDisplayName('<think>hmm</think>"(3) Bun PRs"')).toBe("Bun PRs");
    expect(sanitizeDisplayName("東京旅行ガイド")).toBe("東京旅行ガイド");
    expect(sanitizeDisplayName("A".repeat(40), 24).length).toBeLessThanOrEqual(24);
  });

  test("extractSnapshotSnippet skips redacted inputs and chrome buttons", () => {
    const snippet = extractSnapshotSnippet({
      refs: [
        { role: "button", name: "Sign in" },
        { role: "textbox", name: "Token", value: "sk-secret", redacted: true },
        { role: "heading", name: "Kubernetes Cluster Overview" },
        { role: "paragraph", name: "3 healthy nodes running in us-west." },
      ],
    });
    expect(snippet).toContain("Kubernetes Cluster Overview");
    expect(snippet).not.toContain("sk-secret");
    expect(snippet).not.toContain("Sign in");
  });

  test("builds language-aware site and folder LLM payloads", () => {
    const tab = {
      id: "t1",
      url: "https://github.com/oven-sh/bun/pulls",
      title: "Pull requests · oven-sh/bun · GitHub",
    };
    const siteOrig = buildSiteRenamePayload(tab, "ardia-tiny", {
      pageSnippet: "Open PRs for Bun runtime",
      languageMode: "original",
    }) as { messages: Array<{ content: string }> };
    const siteEng = buildSiteRenamePayload(tab, "ardia-tiny", {
      languageMode: "english",
    }) as { messages: Array<{ content: string }> };
    expect(siteOrig.messages[0].content).toContain("NEVER translate");
    expect(siteOrig.messages[1].content).toContain("Page content: Open PRs");
    expect(siteEng.messages[0].content).toContain("Always translate");

    const folderPayload = buildFolderRenamePayload(
      {
        kind: "group",
        id: "g1",
        name: "New Folder",
        label: "New Folder",
        tabs: [
          tab,
          { id: "t2", url: "https://bun.sh/docs", title: "Bun Documentation" },
        ],
      },
      "ardia-tiny",
      { languageMode: "english" },
    ) as { messages: Array<{ content: string }> };
    expect(folderPayload.messages[1].content).toContain("Current folder name: New Folder");
    expect(folderPayload.messages[1].content).toContain("Bun Documentation");
  });

  test("parses LLM JSON rename response cleanly", () => {
    const body = JSON.stringify({
      choices: [{ message: { content: '{"name":"Bun PRs"}' } }],
    });
    expect(parseRenameResponse(body)).toBe("Bun PRs");
  });

  test("heuristic fallbacks produce clean site and folder names", () => {
    expect(
      suggestHeuristicSiteName({
        id: "t1",
        url: "https://console.aws.amazon.com/ec2",
        title: "(2) EC2 Instances | AWS Management Console",
      }),
    ).toBe("EC2 Instances");

    expect(
      suggestHeuristicFolderName([
        { id: "1", url: "https://seriouseats.com/ramen", title: "Tonkotsu Ramen Recipe" },
        { id: "2", url: "https://justonecookbook.com/ramen", title: "Homemade Ramen Broth" },
      ]),
    ).toContain("Ramen");
  });

  test("extracts target tab or group ID from context menu slot props", () => {
    expect(extractTargetId({ tabId: "tab-42" }, "tab")).toBe("tab-42");
    expect(extractTargetId({ tab: { id: "tab-99" } }, "tab")).toBe("tab-99");
    expect(extractTargetId({ groupId: "grp-7" }, "group")).toBe("grp-7");
    expect(extractTargetId({ folderId: "fld-3" }, "group")).toBe("fld-3");
    expect(extractTargetId({}, "tab")).toBeNull();
  });

  test("extracts workspace folders with real labels and skips auto-named folders in batch clean", () => {
    const ws = {
      windows: [
        {
          id: "w-1",
          spaces: [
            {
              pinned: [],
              tabs: [
                {
                  type: "group",
                  id: "g-yt",
                  name: "",
                  label: "YouTube",
                  pinned: false,
                  items: [{ type: "tab", id: "t1", url: "https://youtube.com/watch?v=1", title: "Video 1" }],
                },
                {
                  type: "group",
                  id: "g-jp",
                  name: "オトナ向け | 電子書籍ストア BOOK WALKER",
                  label: "オトナ向け | 電子書籍ストア BOOK WALKER",
                  pinned: false,
                  items: [{ type: "tab", id: "t2", url: "https://r18.bookwalker.jp/", title: "BOOK WALKER" }],
                },
              ],
            },
          ],
        },
      ],
    };
    const folders = extractWorkspaceFolders(ws, [], "w-1");
    expect(folders.length).toBe(2);
    expect(folders[0].label).toBe("YouTube");
    expect(folders[0].autoNamed).toBe(true);
    expect(shouldCleanFolder(folders[0], "original")).toBe(false);
    expect(shouldCleanFolder(folders[0], "english")).toBe(false);
    expect(shouldCleanFolder(folders[1], "original")).toBe(true);
  });

  test("builds portable ardia CLI binary candidates and parses CLI apply replies", () => {
    const bins = buildArdiaBinCandidates("/Users/test", "/Users/test/.config");
    expect(bins).toContain("ardia");
    expect(bins).toContain("/Users/test/.local/bin/ardia");
    expect(bins).toContain("/Users/test/.config/ardia/plugins/cli/bin/ardia");

    const okReply = parseCliApplyReply('{"ok":true,"results":[{"group":"g-1"}]}', "", 0);
    expect(okReply.ok).toBe(true);
    expect(okReply.results?.[0]?.group).toBe("g-1");

    const errReply = parseCliApplyReply('{"ok":false,"error":{"message":"group not found"}}', "", 1);
    expect(errReply.ok).toBe(false);
    expect(errReply.error).toBe("group not found");

    const stderrReply = parseCliApplyReply("", "Ardia is not running", 2);
    expect(stderrReply.ok).toBe(false);
    expect(stderrReply.error).toBe("Ardia is not running");
  });

  test("extracts og:title, h1, and description metadata from HTML for sleeping tabs", () => {
    const html = `<!doctype html><html><head>
      <title>Store Page</title>
      <meta property="og:title" content="Designing Data-Intensive Applications &amp; Systems" />
      <meta name="description" content="A deep dive into distributed systems by Martin Kleppmann." />
    </head><body><h1>Designing Data-Intensive Applications</h1></body></html>`;
    const snippet = extractHtmlMetadataSnippet(html, 320);
    expect(snippet).toContain("Designing Data-Intensive Applications & Systems");
    expect(snippet).toContain("Martin Kleppmann");

    expect(isPublicHttpUrl("https://r18.bookwalker.jp/de1234/")).toBe(true);
    expect(isPublicHttpUrl("http://127.0.0.1:18434/health")).toBe(false);
    expect(isPublicHttpUrl("http://100.64.1.10/ui")).toBe(false);
    expect(isPublicHttpUrl("https://nas.netbird.selfhosted/")).toBe(false);

    const loginHtml = `<!doctype html><html><head><title>ログイン｜電子書籍ストア</title></head><body><h1>ログイン</h1></body></html>`;
    expect(extractHtmlMetadataSnippet(loginHtml, 320)).toBe("");
    expect(extractSnapshotTitle({ title: "  巨乳エルフ母娘催眠 - BOOK WALKER  " })).toBe(
      "巨乳エルフ母娘催眠 - BOOK WALKER",
    );
  });

  test("supports badge stripping, naming styles, folder styling, health URL, search, and customTitle detection", () => {
    expect(hasNotificationBadge("(145) Exploring Video - YouTube")).toBe(true);
    expect(stripNotificationBadge("(145) Exploring Video - YouTube")).toBe(
      "Exploring Video - YouTube",
    );
    expect(stripNotificationBadge("[3] Inbox")).toBe("Inbox");
    expect(hasNotificationBadge("Clean Title")).toBe(false);

    expect(healthUrlFromChatUrl("http://127.0.0.1:18434/v1/chat/completions")).toBe(
      "http://127.0.0.1:18434/health",
    );
    expect(matchesSearchQuery("YouTube · Rasterflesh", "raster")).toBe(true);
    expect(matchesSearchQuery("YouTube · Rasterflesh", "github")).toBe(false);

    const siteMin = buildSiteRenamePayload(
      { id: "1", url: "https://github.com/oven-sh/bun", title: "Bun" },
      "ardia-tiny",
      { namingStyle: "minimal", languageMode: "original" },
    ) as { messages: Array<{ content: string }> };
    expect(siteMin.messages[0].content).toContain("max 20 chars");

    const ytFolder = {
      kind: "group" as const,
      id: "g-yt",
      name: "",
      label: "YouTube",
      tabs: [{ id: "t1", url: "https://youtube.com/watch?v=1", title: "Video" }],
    };
    expect(suggestHeuristicFolderStyle(ytFolder)).toEqual({
      icon: "symbol:film.fill",
      color: "red",
    });
    const stylePayload = buildFolderStylePayload(ytFolder, "ardia-tiny") as {
      response_format: { type: string };
    };
    expect(stylePayload.response_format.type).toBe("json_schema");
    expect(
      parseFolderStyleResponse(
        JSON.stringify({
          choices: [{ message: { content: '{"icon":"symbol:book.closed.fill","color":"purple"}' } }],
        }),
      ),
    ).toEqual({ icon: "symbol:book.closed.fill", color: "purple" });

    const customIds = extractWorkspaceCustomTitledIds({
      windows: [
        {
          spaces: [
            {
              pinned: [{ id: "t-pin", customTitle: "Linear" }],
              tabs: [
                {
                  type: "group",
                  id: "g1",
                  items: [
                    { id: "t-renamed", customTitle: "Elf Book" },
                    { id: "t-plain", customTitle: null },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(customIds).toEqual(["t-pin", "t-renamed"]);
  });
});
