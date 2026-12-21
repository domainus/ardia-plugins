import { describe, expect, test } from "bun:test";
import { parseMutagenList } from "../plugins/mutagen-sync-status/src/parser";

const HEALTHY_OUTPUT = `
--------------------------------------------------------------------------------
Name: ardia-sync
Identifier: sync_abc123
Alpha:
\tURL: /home/user/Ardia Sync
\tConnected: Yes
\tSynchronizable contents:
\t\t4 directories
\t\t310 files (1.2 MB)
Beta:
\tURL: remote:/mnt/ardia-sync/vault
\tConnected: Yes
\tSynchronizable contents:
\t\t4 directories
\t\t310 files (1.2 MB)
Status: Watching for changes
--------------------------------------------------------------------------------
`;

describe("mutagen-sync-status parser", () => {
  test("parses healthy watching session", () => {
    const snap = parseMutagenList(HEALTHY_OUTPUT, "", 0);
    expect(snap.level).toBe("ok");
    expect(snap.label).toBe("Sync · 310");
    expect(snap.files).toBe(310);
  });

  test("parses syncing state", () => {
    const snap = parseMutagenList(
      HEALTHY_OUTPUT.replace("Watching for changes", "Staging files on beta"),
      "",
      0,
    );
    expect(snap.level).toBe("syncing");
    expect(snap.label).toBe("Syncing…");
  });

  test("detects conflicts as error", () => {
    const snap = parseMutagenList(`${HEALTHY_OUTPUT}\nConflicts:\n\tfoo.nns`, "", 0);
    expect(snap.level).toBe("error");
    expect(snap.detail).toContain("Conflict");
  });

  test("detects disconnected endpoint as error", () => {
    const snap = parseMutagenList(HEALTHY_OUTPUT.replace("Connected: Yes", "Connected: No"), "", 0);
    expect(snap.level).toBe("error");
  });

  test("handles non-zero exit code gracefully", () => {
    const snap = parseMutagenList("", "unable to connect to daemon", 1);
    expect(snap.level).toBe("error");
    expect(snap.detail).toBe("unable to connect to daemon");
  });
});
