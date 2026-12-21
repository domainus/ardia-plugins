# AI Smart Rename (`v1.4.0`)

Intelligently renames tabs, pinned sites, tab groups, pinned folders, and Top Apps tile folders into crisp, scannable sidebar names using your local tiny LLM (`Qwen3.5-2B` via `http://127.0.0.1:18434/v1/chat/completions`) and live page content excerpts — with a toggleable right-side **AI Rename Panel**, instant offline heuristics, and a 30-step undo stack.

## Features
- **One-Click Sidebar Footer Icon (`✦`) & Side Panel (`⌘ ⌥ N` / `Ctrl+Alt+N`):** Click the native-styled `✦` icon in the bottom-right sidebar footer (default Slot 3, clear of Mutagen Sync & Live Sports, customizable via `Cycle Footer Icon Position`) to toggle a solid right-side panel listing every folder, tab group, pinned site, and open tab with one-click **✦ Rename** buttons, **Clean Folders** / **Clean Pinned**, **EN / Orig** language toggle, and **Undo**.
- **Rename Current Tab / Site (`Mod+Alt+R`):** Turns noisy page titles (`(14) Pull requests · oven-sh/bun · GitHub`) into crisp sidebar names (`Bun PRs`) using URL, title, and page content.
- **Rename Current Folder / Group (`Mod+Alt+G`):** Synthesizes a 1–3 word category label for the active tab's tab group, pinned folder, or Top Apps tile folder based on all tabs inside it.
- **Batch Cleanup:** Clean all generic/unnamed folders & groups or verbose pinned sites in the current window in parallel batches.
- **Language Mode:** Toggle between **Original** (keeps Japanese, Spanish, etc. in their native script) and **English** (translates names to English Title Case).
- **Undo Stack:** Restores previous single or batch renames across tabs, groups, and folders.

## Commands & Shortcuts
- `AI Smart Rename: Rename Current Tab / Site` (`Mod+Alt+R`)
- `AI Smart Rename: Rename Current Folder / Group` (`Mod+Alt+G`)
- `AI Smart Rename: Clean Generic Folders & Groups`
- `AI Smart Rename: Clean Verbose Pinned Sites`
- `AI Smart Rename: Undo Last Rename`
- `AI Smart Rename: Toggle Tiny LLM Naming`
- `AI Smart Rename: Toggle Page Content Context`
- `AI Smart Rename: Toggle Language (English / Original)`
