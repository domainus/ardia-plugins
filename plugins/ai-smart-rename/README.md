# AI Smart Rename (`v2.0.0`)

Native-styled AI rename panel and shortcuts for Ardia Browser, powered by your local tiny LLM (`Qwen3.5-2B` at `http://127.0.0.1:18434`) + deep page content snapshots and offline heuristic fallbacks.

## Highlights
- **One-click `✦` Sidebar Footer Icon** (active highlight when panel is open) & **Toggleable Right-Side AI Rename Panel** (`⌘⌥N` / `Ctrl+Alt+N`).
- **Live Local LLM Status Dot** in the panel header (green = `ardia-tiny` online, amber = heuristic fallback).
- **Expandable Folder Cards**: Click any folder to inspect and rename/reset individual tabs inside, or run one-click **`✦ Name`**, **`✦ N Tabs`** (with live `3/7…` progress and atomic batch apply), or **`✦ Style`** (AI-picked SF Symbol icon + group color).
- **Search & Smart Filters**: Native `TextInput` search bar + **`Messy`** filter pill + **`(N)`** 0ms local notification-badge stripper toggle.
- **Per-Item Controls**: Lock (`🔒`) any hand-named tab or folder so batch actions skip it, see inline `Old → New` diff strips, and click **`↺`** on any custom-renamed tab/folder to restore its original Ardia page title or auto-label.
- **Naming Styles & Cross-Plugin Language Sync**: Cycle **`Concise` / `Site` / `Min`** and **`EN` / `Orig`** right in the header; preferences sync automatically with `topic-tidy-tabs` and `tidy-downloads` via `~/.config/ardia/ardia-ai-prefs.json`.
- **Original Title Recovery**: Persists every tab's true page title (and reads live `document.title` from 24KB snapshots) so re-running Rename never degrades on already-renamed tabs.
- **30-Step Atomic Undo**: One click restores single renames, whole-folder tab batches, and AI folder styling.

## Shortcuts & Commands
| Shortcut | Command | Action |
| --- | --- | --- |
| `⌘⌥N` / `Ctrl+Alt+N` | `ai-smart-rename.panel` | Toggle the right-side AI Rename Panel |
| `⌘⌥R` / `Ctrl+Alt+R` | `ai-smart-rename.tab` | Rename the active tab / pinned site |
| `⌘⌥G` / `Ctrl+Alt+G` | `ai-smart-rename.folder` | Rename the active tab's folder / group |
| Command Bar (`⌘K`) | `ai-smart-rename.folder-tabs` | Rename all unlocked tabs in the active folder |
| Command Bar (`⌘K`) | `ai-smart-rename.style-folder` | AI-pick matching icon & color for the active folder |
| Command Bar (`⌘K`) | `ai-smart-rename.strip-badges` | Strip `(N)` notification prefixes locally in 0ms |
| Command Bar (`⌘K`) | `ai-smart-rename.undo` | Undo last single or batch rename/style |
