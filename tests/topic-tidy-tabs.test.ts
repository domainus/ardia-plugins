import { describe, expect, test } from "bun:test";
import {
  buildLlmTabClusterPayload,
  canonicalizeExistingFolders,
  classifyHeuristic,
  extractSnapshotSnippet,
  extractWorkspaceFolders,
  normalizeFolderName,
  normalizeLlmClusters,
  parseLlmClusterResponse,
  planTidyActions,
} from "../plugins/topic-tidy-tabs/src/classify";
import type { ExistingFolder, LooseTab } from "../plugins/topic-tidy-tabs/src/classify";

function tab(id: string, url: string, title: string, snippet?: string): LooseTab {
  return {
    id,
    windowId: "w1",
    profile: "default",
    url,
    title,
    pinned: false,
    groupId: null,
    private: false,
    snippet,
  };
}

describe("topic-tidy-tabs", () => {
  test("heuristic classifier groups by topic across domains and leaves singletons ungrouped", () => {
    const tabs = [
      tab("t1", "https://github.com/ggml-org/llama.cpp", "llama.cpp"),
      tab("t2", "https://docs.rs/tokio", "tokio docs"),
      tab("t3", "https://store.steampowered.com/app/1245620", "Elden Ring"),
      tab("t4", "https://www.protondb.com/app/1245620", "ProtonDB Elden Ring"),
      tab("t5", "https://example.org/weather", "Local Weather"),
    ];
    const clusters = classifyHeuristic(tabs);
    expect(clusters.length).toBe(2);
    expect(clusters.find((c) => c.name === "Code & Dev")?.tabIds).toEqual(["t1", "t2"]);
    expect(clusters.find((c) => c.name === "Gaming")?.tabIds).toEqual(["t3", "t4"]);
  });

  test("normalizes 1-based LLM clusters, drops singletons, and prevents duplicate tab assignment", () => {
    const tabs = [
      tab("a", "https://a.example", "A"),
      tab("b", "https://b.example", "B"),
      tab("c", "https://c.example", "C"),
    ];
    const clusters = normalizeLlmClusters(
      [
        { name: "Homelab", color: "cyan", tabs: [1, 2] },
        { name: "Overlap", color: "blue", tabs: [2, 3] },
        { name: "Singleton", color: "red", tabs: [3] },
      ],
      tabs,
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0].tabIds).toEqual(["a", "b"]);
    expect(clusters[0].icon).toBe("symbol:server.rack");
  });

  test("parses LLM JSON cluster response cleanly", () => {
    const tabs = [
      tab("j1", "https://tabelog.com/ramen", "東京ラーメン"),
      tab("j2", "https://cookpad.com/ramen", "豚骨ラーメン"),
    ];
    const body = JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              groups: [{ name: "ラーメン", color: "orange", tabs: [1, 2] }],
            }),
          },
        },
      ],
    });
    const clusters = parseLlmClusterResponse(body, tabs);
    expect(clusters).toHaveLength(1);
    expect(clusters?.[0].name).toBe("ラーメン");
    expect(clusters?.[0].tabIds).toEqual(["j1", "j2"]);
  });

  test("groups per-tab LLM items strictly and drops singletons and vague umbrellas", () => {
    const tabs = [
      tab("a1", "https://ardia.browser/changelog", "Ardia release notes"),
      tab("n1", "https://patreon.com/post/1", "[V1] The Rise of the Underdog"),
      tab("n2", "https://drive.google.com/file/1", "The Rise of the Underdog"),
      tab("z1", "https://zed.dev", "Zed Editor"),
      tab("m1", "https://example.com/1", "Misc A"),
      tab("m2", "https://example.com/2", "Misc B"),
    ];
    const body = JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [
                { tab: 1, topic: "Ardia Release Notes" },
                { tab: 2, topic: "The Rise of the Underdog..." },
                { tab: 3, topic: "The Rise of the Underdog" },
                { tab: 4, topic: "Zed Editor" },
                { tab: 5, topic: "Tools" },
                { tab: 6, topic: "Tools" },
              ],
            }),
          },
        },
      ],
    });
    const clusters = parseLlmClusterResponse(body, tabs);
    expect(clusters).toHaveLength(1);
    expect(clusters?.[0].name).toBe("The Rise of the Underdog");
    expect(clusters?.[0].tabIds).toEqual(["n1", "n2"]);
  });

  test("returns empty array (not null) when LLM intentionally leaves all tabs ungrouped", () => {
    const tabs = [tab("1", "https://a.example", "A"), tab("2", "https://b.example", "B")];
    const body = JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [
                { tab: 1, topic: "Alpha" },
                { tab: 2, topic: "Beta" },
              ],
            }),
          },
        },
      ],
    });
    expect(parseLlmClusterResponse(body, tabs)).toEqual([]);
  });

  test("extractSnapshotSnippet strips redacted entries and chrome buttons", () => {
    const snippet = extractSnapshotSnippet({
      refs: [
        { role: "button", name: "Sign in" },
        { role: "textbox", name: "OTP", value: "999999", redacted: true },
        { role: "heading", name: "TrueNAS ZFS Pool Health" },
        { role: "StaticText", name: "All drives online and healthy." },
      ],
    });
    expect(snippet).toContain("TrueNAS ZFS Pool Health");
    expect(snippet).not.toContain("999999");
    expect(snippet).not.toContain("Sign in");
  });

  test("buildLlmTabClusterPayload switches system prompt by languageMode", () => {
    const tabs = [tab("1", "https://a.jp", "ラーメン"), tab("2", "https://b.jp", "味噌")];
    const orig = buildLlmTabClusterPayload(tabs, "ardia-tiny", "original") as {
      messages: Array<{ content: string }>;
    };
    const eng = buildLlmTabClusterPayload(tabs, "ardia-tiny", "english") as {
      messages: Array<{ content: string }>;
    };
    expect(orig.messages[0].content).toContain("Do NOT translate");
    expect(eng.messages[0].content).toContain("Always translate");
  });

  test("extractWorkspaceFolders reads unpinned folders and ignores pinned or unnamed ones", () => {
    const ws = {
      windows: [
        {
          id: "w1",
          spaces: [
            {
              profile: "default",
              tabs: [
                {
                  type: "group",
                  id: "g-gh-1",
                  name: "GitHub",
                  pinned: false,
                  parent: null,
                  items: [
                    { type: "tab", id: "t1", url: "https://github.com/a/b", title: "Repo A" },
                    { type: "tab", id: "t2", url: "https://github.com/c/d", title: "Repo B" },
                  ],
                },
                {
                  type: "group",
                  id: "g-pinned",
                  name: "GitHub",
                  pinned: true,
                  parent: null,
                  items: [{ type: "tab", id: "t3", url: "https://github.com/p/q", title: "Pinned" }],
                },
                {
                  type: "group",
                  id: "g-unnamed",
                  name: "",
                  pinned: false,
                  parent: null,
                  items: [{ type: "tab", id: "t4", url: "https://example.com", title: "Unnamed" }],
                },
              ],
            },
          ],
        },
      ],
    };
    const folders = extractWorkspaceFolders(ws, "w1", "default");
    expect(folders).toHaveLength(1);
    expect(folders[0].id).toBe("g-gh-1");
    expect(folders[0].hosts).toEqual(["github.com", "github.com"]);
  });

  test("consolidates duplicate same-name folders and routes matching loose tabs into existing folders", () => {
    expect(normalizeFolderName("  GitHub! ")).toBe("github");
    const existing: ExistingFolder[] = [
      { id: "g1", name: "github", tabIds: ["e1", "e2"], hosts: ["github.com", "github.com"], sampleTitles: ["PR 1"] },
      { id: "g2", name: "GitHub", tabIds: ["e3", "e4", "e5"], hosts: ["github.com", "github.com", "github.com"], sampleTitles: ["Repo"] },
      { id: "g3", name: "Github", tabIds: ["e6"], hosts: ["github.com"], sampleTitles: ["Issue"] },
      { id: "g4", name: "Hugging Face", tabIds: ["e7", "e8"], hosts: ["huggingface.co", "huggingface.co"], sampleTitles: ["Models"] },
    ];

    const { canonical, merges } = canonicalizeExistingFolders(existing);
    expect(canonical.map((f) => `${f.id}:${f.name}`)).toEqual(["g2:GitHub", "g4:Hugging Face"]);
    expect(merges).toEqual([
      {
        targetGroupId: "g2",
        targetName: "GitHub",
        sourceGroupIds: ["g1", "g3"],
        tabIds: ["e1", "e2", "e6"],
      },
    ]);

    const loose = [
      tab("l1", "https://github.com/domainus/ardia-plugins", "ardia-plugins"),
      tab("l2", "https://huggingface.co/Qwen/Qwen3", "Qwen3"),
      tab("l3", "https://docs.rs/serde", "serde docs"),
      tab("l4", "https://docs.rs/tokio", "tokio docs"),
      tab("l5", "https://example.org/weather", "Weather"),
    ];

    // Prompt includes existing folders and instructs reuse
    const payload = buildLlmTabClusterPayload(loose, "ardia-tiny", "original", canonical) as {
      messages: Array<{ content: string }>;
    };
    expect(payload.messages[0].content).toContain("REUSE EXISTING FOLDERS");
    expect(payload.messages[1].content).toContain("Existing folders: GitHub (github.com); Hugging Face (huggingface.co)");

    // Single loose tab matching an existing folder is kept (not dropped as singleton)
    const llmBody = JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [
                { tab: 1, topic: "GitHub" },
                { tab: 2, topic: "Hugging Face" },
                { tab: 3, topic: "Rust Docs" },
                { tab: 4, topic: "Rust Docs" },
                { tab: 5, topic: "Weather" },
              ],
            }),
          },
        },
      ],
    });
    const clusters = parseLlmClusterResponse(llmBody, loose, canonical)!;
    const plan = planTidyActions(clusters, loose, existing);
    expect(plan.merges).toHaveLength(1);
    expect(plan.addToExisting).toEqual([
      { groupId: "g2", name: "GitHub", tabIds: ["l1"] },
      { groupId: "g4", name: "Hugging Face", tabIds: ["l2"] },
    ]);
    expect(plan.createNew.map((c) => `${c.name}:${c.tabIds.join(",")}`)).toEqual(["Rust Docs:l3,l4"]);

    // Even in heuristic mode (no LLM), a single loose github.com tab routes to existing GitHub folder
    const heuristicPlan = planTidyActions(classifyHeuristic(loose), loose, existing);
    expect(heuristicPlan.addToExisting.find((a) => a.groupId === "g2")?.tabIds).toEqual(["l1"]);
    expect(heuristicPlan.addToExisting.find((a) => a.groupId === "g4")?.tabIds).toEqual(["l2"]);
  });
});
