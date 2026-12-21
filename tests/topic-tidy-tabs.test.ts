import { describe, expect, test } from "bun:test";
import {
  buildLlmTabClusterPayload,
  classifyHeuristic,
  extractSnapshotSnippet,
  normalizeLlmClusters,
  parseLlmClusterResponse,
} from "../plugins/topic-tidy-tabs/src/classify";
import type { LooseTab } from "../plugins/topic-tidy-tabs/src/classify";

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
});
