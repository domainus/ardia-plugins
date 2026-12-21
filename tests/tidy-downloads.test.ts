import { describe, expect, test } from "bun:test";
import {
  buildLlmRenamePayload,
  extractSnapshotSnippet,
  imageMimeForFilename,
  isMessyStem,
  parseLlmFilenameResponse,
  sanitizeFilenameStem,
  shouldTidyEntry,
  splitExt,
  suggestCleanFilename,
  tryInstantCleanFilename,
} from "../plugins/tidy-downloads/src/tidy";

describe("tidy-downloads", () => {
  test("splits compound extensions properly", () => {
    expect(splitExt("release.tar.gz")).toEqual({ stem: "release", ext: ".tar.gz" });
    expect(splitExt("script.user.js")).toEqual({ stem: "script", ext: ".user.js" });
    expect(splitExt("notes.pdf")).toEqual({ stem: "notes", ext: ".pdf" });
  });

  test("detects messy and generic stems", () => {
    expect(isMessyStem("download")).toBe(true);
    expect(isMessyStem("document (1)")).toBe(true);
    expect(isMessyStem("IMG_20261221")).toBe(true);
    expect(isMessyStem("CleanShot 2026-12-21 at 12.39.23 PM")).toBe(true);
    expect(isMessyStem("Screen Shot 2026-12-21 at 10.00.00 AM")).toBe(true);
    expect(isMessyStem("9f3b1e8c-4a2b-4d1f-9a2e-7b6c5d4e3f2a")).toBe(true);
    expect(isMessyStem("Project%20Plan")).toBe(true);
    expect(isMessyStem("Solar Inverter Manual")).toBe(false);
  });

  test("0ms instant fast-path cleans encoded non-generic filenames without LLM", () => {
    const entry = {
      id: "1",
      url: "https://example.com/Q4%20Budget__Final%20(1).pdf",
      filename: "Q4%20Budget__Final%20(1).pdf",
      path: "/Downloads/Q4%20Budget__Final%20(1).pdf",
      state: "finished",
    };
    expect(tryInstantCleanFilename(entry, "original")).toBe("Q4 Budget Final.pdf");
    expect(tryInstantCleanFilename(entry, "english")).toBe("Q4 Budget Final.pdf");
  });

  test("defers non-ASCII filenames to LLM when languageMode is english", () => {
    const jp = {
      id: "2",
      url: "https://travel.example.jp/schedule.pdf",
      filename: "東京旅行スケジュール_2026.pdf",
      path: "/Downloads/東京旅行スケジュール_2026.pdf",
      state: "finished",
    };
    expect(shouldTidyEntry(jp, "original")).toBe(false);
    expect(shouldTidyEntry(jp, "english")).toBe(true);
    expect(tryInstantCleanFilename(jp, "english")).toBeNull();
  });

  test("preserves Unicode in sanitizeFilenameStem", () => {
    expect(sanitizeFilenameStem("2026年東京旅行スケジュール (1)")).toBe(
      "2026年東京旅行スケジュール",
    );
  });

  test("extractSnapshotSnippet skips redacted fields and UI chrome", () => {
    const snippet = extractSnapshotSnippet({
      refs: [
        { role: "button", name: "Menu" },
        { role: "textbox", name: "Card", value: "4242-secret", redacted: true },
        { role: "heading", name: "Q4 2026 Home Solar Inverter Manual" },
        { role: "StaticText", name: "Wiring diagram and safety instructions." },
      ],
    });
    expect(snippet).toContain("Solar Inverter Manual");
    expect(snippet).not.toContain("4242-secret");
    expect(snippet).not.toContain("Menu");
  });

  test("parses LLM JSON rename response and strips duplicate extensions", () => {
    const entry = {
      id: "3",
      url: "https://example.com/doc",
      filename: "document (1).pdf",
      path: "/Downloads/document (1).pdf",
      state: "finished",
    };
    const body = JSON.stringify({
      choices: [{ message: { content: '{"name":"Solar Inverter Manual.pdf"}' } }],
    });
    expect(parseLlmFilenameResponse(body, entry)).toBe("Solar Inverter Manual.pdf");
  });

  test("builds language-aware LLM rename payloads", () => {
    const entry = {
      id: "4",
      url: "https://example.com/dl",
      filename: "download.pdf",
      path: "/Downloads/download.pdf",
      state: "finished",
    };
    const orig = buildLlmRenamePayload(entry, [], "ardia-tiny", {
      pageSnippet: "Excerpt",
      languageMode: "original",
    }) as {
      messages: Array<{ content: string }>;
    };
    const eng = buildLlmRenamePayload(entry, [], "ardia-tiny", {
      pageSnippet: "Excerpt",
      languageMode: "english",
    }) as {
      messages: Array<{ content: string }>;
    };
    expect(orig.messages[0].content).toContain("NEVER translate");
    expect(eng.messages[0].content).toContain("Always translate");
  });

  test("heuristic fallback uses matching tab title", () => {
    const entry = {
      id: "5",
      url: "https://github.com/ardia-browser/ardia/releases/download/v1/download.tar.gz",
      filename: "download.tar.gz",
      path: "/Downloads/download.tar.gz",
      state: "finished",
    };
    const tabs = [
      {
        id: "t1",
        url: "https://github.com/ardia-browser/ardia/releases",
        title: "Ardia Release Notes - GitHub",
        active: true,
        lastActiveAt: 100,
      },
    ];
    expect(suggestCleanFilename(entry, tabs)).toBe("Ardia Release Notes.tar.gz");
  });

  test("detects supported image MIME types and builds multimodal vision payloads", () => {
    expect(imageMimeForFilename("IMG_4821.PNG")).toBe("image/png");
    expect(imageMimeForFilename("photo.jpeg")).toBe("image/jpeg");
    expect(imageMimeForFilename("shot.webp")).toBe("image/webp");
    expect(imageMimeForFilename("report.pdf")).toBeNull();

    const entry = {
      id: "6",
      url: "https://example.com/img",
      filename: "IMG_4821.png",
      path: "/Downloads/IMG_4821.png",
      state: "finished",
    };
    const payload = buildLlmRenamePayload(entry, [], "ardia-tiny", {
      languageMode: "english",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    }) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(String(payload.messages[0].content)).toContain("visible in the image");
    expect(Array.isArray(payload.messages[1].content)).toBe(true);
    const parts = payload.messages[1].content as Array<{ type: string; image_url?: { url: string } }>;
    expect(parts[0].type).toBe("image_url");
    expect(parts[0].image_url?.url).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(parts[1].type).toBe("text");
  });
});
