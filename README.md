# Ardia Plugins

[![Shift-Left CI](https://github.com/domainus/ardia-plugins/actions/workflows/ci.yml/badge.svg)](https://github.com/domainus/ardia-plugins/actions/workflows/ci.yml)
[![Cyclomatic Complexity Gate](https://github.com/domainus/ardia-plugins/actions/workflows/complexity.yml/badge.svg)](https://github.com/domainus/ardia-plugins/actions/workflows/complexity.yml)
[![CodeQL](https://github.com/domainus/ardia-plugins/actions/workflows/codeql.yml/badge.svg)](https://github.com/domainus/ardia-plugins/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/domainus/ardia-plugins)](https://github.com/domainus/ardia-plugins/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Custom **Manifest v3 plugins** for [Ardia Browser](https://github.com/ardia-browser/ardia), built to pair with a fast local tiny LLM (`llama-server`, auto-sleeping when idle) with zero-config offline heuristic fallbacks and shared cross-plugin AI preferences (`~/.config/ardia/ardia-ai-prefs.json`).

---

## Included Plugins

| Plugin | Version | Summary | Shortcuts / UI |
| --- | :---: | --- | --- |
| [**AI Smart Rename**](plugins/ai-smart-rename/README.md) | `2.0.0` | Native right-side AI Rename Panel (`✦` footer icon) with live `ardia-tiny` health dot, search & **Messy** filter, expandable folder cards, one-click **Rename N Tabs** with live progress (`3/7…`), **AI Folder Styling** (SF Symbol + color), naming style presets (`Concise` / `Site` / `Min`), per-item lock & inline Reset/Diff, 0ms `(N)` badge stripper, deep 24KB snapshots + original-title recovery, shared `EN`/`Orig` sync, and 30-step undo. | `⌘⌥N` / `Ctrl+Alt+N` (panel) · `⌘⌥R` (tab) · `⌘⌥G` (folder) |
| [**Topic Tidy Tabs**](plugins/topic-tidy-tabs/README.md) | `1.10.0` | Reuses existing unpinned folders instead of creating duplicates, consolidates duplicate same-name folders, and groups remaining loose tabs via local `Qwen3.5-2B` + cached page excerpts, hooking Ardia's native broom **Tidy** button with opt-in auto-tidy, shared `EN`/`Orig` sync, and atomic one-step undo. | `⌘⌥T` / `⌘⌥U` + native `Tidy` button |
| [**Tidy Downloads**](plugins/tidy-downloads/README.md) | `1.5.0` | Auto-renames generic or messy downloads (`download.tar.gz`, `document (1).pdf`, UUIDs, `IMG_...`, `CleanShot ...`) using a 0ms fast-path + local multimodal tiny LLM (visual image inspection + page excerpt), shared `EN`/`Orig` sync, and 30-item undo stack. | `⌘⌥D` + Command Bar |
| [**Mutagen Sync Status**](plugins/mutagen-sync-status/README.md) | `1.5.0` | Native-styled `28×28` sync icon matching the Downloads button in the bottom-right sidebar footer, with a clickable Downloads-style popover menu showing Local/Remote endpoint health, file counts, conflict alerts, and inline **Sync Now** / **Refresh** actions. | Bottom-right footer icon + popover + Command Bar |
| [**Live Sports Scores**](plugins/live-sports-scores/README.md) | `1.13.0` | Facet-style live sports scores across 11 leagues (NFL, NBA, NHL, MLB, EPL, UCL, MLS, NCAAF, NCAAB, UFC, F1) with a dedicated right-side setup & scoreboard panel, live searchable full team directories, real-time ticking clocks & detached background polling, host & venue location indicators, Facet-style Live Activity sidebar card, auto-pinning, and kickoff/final alerts. | `⌘⌥S` + Live Activity card / footer icon / side panel |

---

## Quick Install & Update (Linux & macOS)

Install or update all five plugins from the latest GitHub Release (with automatic SHA-256 verification) into `~/.config/ardia/plugins/`:

```bash
curl -fsSL https://raw.githubusercontent.com/domainus/ardia-plugins/main/install.sh | bash
```

Install specific plugins or pin a release version:

```bash
curl -fsSL https://raw.githubusercontent.com/domainus/ardia-plugins/main/install.sh | bash -s -- ai-smart-rename topic-tidy-tabs
curl -fsSL https://raw.githubusercontent.com/domainus/ardia-plugins/main/install.sh | bash -s -- --version v1.20.0
```

Then open **Ardia → Settings → Plugins** and enable (or toggle) the plugins you want.

---

## Optional: Local Tiny LLM Setup (`ardia-tiny` on `127.0.0.1:18434`)

All three AI plugins (**AI Smart Rename**, **Topic Tidy Tabs**, **Tidy Downloads**) work completely offline with built-in heuristics out of the box, and automatically upgrade to semantic AI naming/grouping/vision whenever an OpenAI-compatible server responds at `http://127.0.0.1:18434/v1/chat/completions` (`model: "ardia-tiny"`).

Recommended lightweight setup with [`llama.cpp`](https://github.com/ggml-org/llama.cpp) + `Qwen3.5-2B-Q4_K_M.gguf` (~1.2 GB) + `mmproj-F16.gguf` (~637 MB for downloaded image vision) and `--sleep-idle-seconds 60` (auto-sleeps GPU VRAM down to ~49 MiB after 60s idle):

```bash
brew install llama.cpp
curl -fL -o Qwen3.5-2B-Q4_K_M.gguf \
  "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf"
curl -fL -o mmproj-Qwen3.5-2B-F16.gguf \
  "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/mmproj-F16.gguf"

llama-server \
  --model ./Qwen3.5-2B-Q4_K_M.gguf \
  --mmproj ./mmproj-Qwen3.5-2B-F16.gguf \
  --alias ardia-tiny \
  --host 127.0.0.1 --port 18434 \
  --n-gpu-layers 99 --ctx-size 4096 --parallel 2 \
  --cache-ram 128 --slot-prompt-similarity 0.5 \
  --flash-attn auto --reasoning off --reasoning-budget 0 \
  --sleep-idle-seconds 60 --no-webui
```

*(Toggling `EN / Orig` or `Concise / Site / Min` syncs automatically across all three AI plugins via `~/.config/ardia/ardia-ai-prefs.json`.)*

---

## Shift-Left Engineering & Complexity Guardrails

Every commit and PR is gated by:
- **Manifest v3 validator** (`bun run validate`)
- **Strict TypeScript** (`bun run typecheck`)
- **ESLint + complexity rules** (`bun run lint`)
- **AST Cyclomatic Complexity Gate** (`bun run complexity` — enforces `CC ≤ 12` and `max-depth ≤ 4` per function, posts a per-PR Markdown summary table)
- **Unit tests** (`bun run test`)
- **ShellCheck**, **Gitleaks secret scanning**, **CodeQL**, and **Dependabot**

Install the local pre-commit hook:
```bash
bun install && bun run hooks:install
```
