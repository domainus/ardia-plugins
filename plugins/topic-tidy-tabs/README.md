# Topic Tidy Tabs (`v1.10.0`)

Groups loose unpinned tabs in place into existing relevant folders or new colored, icon-tagged topic groups without reloading or sleeping live tabs.

## Features
- **Existing-folder reuse & duplicate consolidation:** Reads existing unpinned folders in the active window/profile, routes matching loose tabs (even singletons) directly into existing folders instead of creating duplicates, and automatically merges duplicate same-name folders (e.g., multiple `GitHub` / `github` folders into one).
- **Semantic clustering via local tiny LLM** (`ardia-tiny`) with **event-cached page excerpts** (`tabs.snapshot`, skipping private & discarded tabs and stripping redacted fields).
- **Hooks Ardia's native `tidyTabs` broom button** so clicking the built-in Tidy icon next to Clear runs semantic AI grouping instead of domain-only grouping.
- **Auto-tidy:** Runs automatically once 6+ loose tabs sit idle for 90s (5-minute cooldown, fingerprint deduplication so unrelated singletons never thrash, respects Undo).
- **English / Original language mode** toggleable from the Command Bar (synced across AI plugins).
- **Zero-config heuristic fallback** when no local LLM is running.

## Commands & Shortcuts
- `Topic Tidy Tabs: Group Loose Tabs by Topic` (`Mod+Alt+T`)
- `Topic Tidy Tabs: Merge Duplicate Folders`
- `Topic Tidy Tabs: Undo Last Tidy` (`Mod+Alt+U`)
- `Topic Tidy Tabs: Toggle Auto-Tidy`
- `Topic Tidy Tabs: Toggle Tiny LLM Grouping`
- `Topic Tidy Tabs: Toggle Page Content Reading`
- `Topic Tidy Tabs: Toggle Language (English / Original)`
