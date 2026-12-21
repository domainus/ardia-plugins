import { describe, expect, test } from "bun:test";
import {
  parseMutagenList,
  shortenEndpointUrl,
} from "../plugins/mutagen-sync-status/src/parser";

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
  test("parses healthy watching session with endpoint details", () => {
    const snap = parseMutagenList(HEALTHY_OUTPUT, "", 0);
    expect(snap.level).toBe("ok");
    expect(snap.label).toBe("Sync · 310");
    expect(snap.files).toBe(310);
    expect(snap.sessionName).toBe("ardia-sync");
    expect(snap.rawStatus).toBe("Watching for changes");
    expect(snap.alpha?.connected).toBe(true);
    expect(snap.alpha?.shortUrl).toBe("~/Ardia Sync");
    expect(snap.alpha?.files).toBe(310);
    expect(snap.alpha?.size).toBe("1.2 MB");
    expect(snap.beta?.connected).toBe(true);
    expect(snap.beta?.shortUrl).toBe("remote:/mnt/ardia-sync/vault");
  });

  test("shortens iCloud, home, and remote URLs cleanly", () => {
    expect(
      shortenEndpointUrl(
        "/Users/alice/Library/Mobile Documents/com~apple~CloudDocs/Ardia Sync",
      ),
    ).toBe("iCloud/Ardia Sync");
    expect(shortenEndpointUrl("/Users/alice/Ardia Sync")).toBe("~/Ardia Sync");
    expect(shortenEndpointUrl("sync-host:/mnt/pool/configs/ardia-sync/vault")).toBe(
      "sync-host:…/ardia-sync/vault",
    );
  });

  test("parses syncing state", () => {
    const snap = parseMutagenList(
      HEALTHY_OUTPUT.replace("Watching for changes", "Staging files on beta"),
      "",
      0,
    );
    expect(snap.level).toBe("syncing");
    expect(snap.label).toBe("Syncing…");
    expect(snap.rawStatus).toBe("Staging files on beta");
  });

  test("detects conflicts as error", () => {
    const snap = parseMutagenList(`${HEALTHY_OUTPUT}\nConflicts:\n\tfoo.nns`, "", 0);
    expect(snap.level).toBe("error");
    expect(snap.hasConflicts).toBe(true);
    expect(snap.detail).toContain("Conflict");
  });

  test("detects disconnected endpoint as error", () => {
    const snap = parseMutagenList(HEALTHY_OUTPUT.replace("Connected: Yes", "Connected: No"), "", 0);
    expect(snap.level).toBe("error");
    expect(snap.alpha?.connected).toBe(false);
    expect(snap.beta?.connected).toBe(true);
  });

  test("handles non-zero exit code gracefully", () => {
    const snap = parseMutagenList("", "unable to connect to daemon", 1);
    expect(snap.level).toBe("error");
    expect(snap.detail).toBe("unable to connect to daemon");
    expect(snap.alpha).toBeNull();
    expect(snap.beta).toBeNull();
  });
});
