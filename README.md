# Ardia Plugins

[![Shift-Left CI](https://github.com/domainus/ardia-plugins/actions/workflows/ci.yml/badge.svg)](https://github.com/domainus/ardia-plugins/actions/workflows/ci.yml)
[![Cyclomatic Complexity Gate](https://github.com/domainus/ardia-plugins/actions/workflows/complexity.yml/badge.svg)](https://github.com/domainus/ardia-plugins/actions/workflows/complexity.yml)
[![CodeQL](https://github.com/domainus/ardia-plugins/actions/workflows/codeql.yml/badge.svg)](https://github.com/domainus/ardia-plugins/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/domainus/ardia-plugins)](https://github.com/domainus/ardia-plugins/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Custom **Manifest v3 plugins** for [Ardia Browser](https://github.com/ardia-browser/ardia), built to pair with a fast local tiny LLM (`llama-server`, auto-sleeping when idle) with zero-config offline heuristic fallbacks.

---

## Included Plugins

| Plugin | Version | Summary | Shortcuts / UI |
| --- | :---: | --- | --- |
| [**Tidy Downloads**](plugins/tidy-downloads/README.md) | `1.4.0` | Auto-renames generic or messy downloads (`download.tar.gz`, `document (1).pdf`, UUIDs, `IMG_...`, `CleanShot ...`) using a 0ms local fast-path + local multimodal tiny LLM (visual image inspection + active-tab page excerpt), English/Original language toggle, and 30-item undo stack. | `Mod+Alt+D` + Command Bar |
| [**Topic Tidy Tabs**](plugins/topic-tidy-tabs/README.md) | `1.6.0` | Groups loose unpinned tabs by semantic topic using a local tiny LLM + cached page excerpts, hooks Ardia's native broom **Tidy** button, auto-tidies after 6+ loose tabs sit idle for 90s, supports English/Original language mode, and atomic one-step undo. | `Mod+Alt+T` / `Mod+Alt+U` + native `Tidy` button |
| [**Mutagen Sync Status**](plugins/mutagen-sync-status/README.md) | `1.5.0` | Native-styled `28×28` sync icon matching the Downloads button in the bottom-right sidebar footer, with a clickable Downloads-style popover menu showing Local/Remote endpoint health, file counts, conflict alerts, and inline **Sync Now** / **Refresh** actions. | Bottom-right footer icon + popover + Command Bar |
| [**Live Sports Scores**](plugins/live-sports-scores/README.md) | `1.5.1` | Facet-style live sports scores across 11 leagues (NFL, NBA, NHL, MLB, EPL, UCL, MLS, NCAAF, NCAAB, UFC, F1) with team logos, expanded solid sidebar footer Live Activity card (auto-pins live starred teams with zero tab overlap or click-through), dedicated right-side setup & scoreboard panel, 1-click team starring, searchable full team directories, local-time schedules, and kickoff/final alerts. | `Mod+Alt+S` + Expanded footer Live Activity card / icon / side panel |
| [**AI Smart Rename**](plugins/ai-smart-rename/README.md) | `1.4.1` | Intelligently renames tabs, pinned sites, tab groups, pinned folders, and Top Apps tile folders into crisp, scannable sidebar names using your local `Qwen3.5-2B` tiny LLM + page content excerpts, with a one-click `✦` sidebar footer icon, right-side Rename Panel, English/Original language mode, batch cleanup, and 30-step undo. | Footer `✦` icon + `Mod+Alt+N` / `Mod+Alt+R` / `Mod+Alt+G` |

---

## Quick Install (Linux & macOS)

Install all five plugins from the latest GitHub Release into `~/.config/ardia/plugins/`:

```bash
curl -fsSL https://raw.githubusercontent.com/domainus/ardia-plugins/main/install.sh | bash
```

Or install specific plugins only:

```bash
curl -fsSL https://raw.githubusercontent.com/domainus/ardia-plugins/main/install.sh | bash -s -- tidy-downloads topic-tidy-tabs
```

Then open **Ardia → Settings → Plugins** and toggle on the plugins you want.

---

## Optional: Local Tiny LLM Setup (`ardia-tiny` on `127.0.0.1:18434`)

Both **Tidy Downloads** and **Topic Tidy Tabs** work completely offline with built-in heuristics out of the box, and automatically upgrade to semantic AI naming/grouping whenever an OpenAI-compatible server responds at `http://127.0.0.1:18434/v1/chat/completions` (`model: "ardia-tiny"`).

Recommended lightweight setup with [`llama.cpp`](https://github.com/ggml-org/llama.cpp) + `Qwen3.5-2B-Q4_K_M.gguf` (~1.2 GB) and `--sleep-idle-seconds 60` (auto-sleeps GPU VRAM down to ~49 MiB after 60s idle):

```bash
brew install llama.cpp
curl -fL -o Qwen3.5-2B-Q4_K_M.gguf \
  "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf"

llama-server \
  --model ./Qwen3.5-2B-Q4_K_M.gguf \
  --alias ardia-tiny \
  --host 127.0.0.1 --port 18434 \
  --n-gpu-layers 99 --ctx-size 2048 --parallel 2 \
  --cache-ram 128 --slot-prompt-similarity 0.5 \
  --flash-attn auto --reasoning off --reasoning-budget 0 \
  --sleep-idle-seconds 60 --no-webui
```

*(You can override `llmUrl`, `llmModel`, or `llmApiKey` in each plugin's `ardia/storage`, or toggle LLM / page-content reading / language mode directly from Ardia's Command Bar.)*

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
