# Live Sports Scores (`v1.13.0`)

Facet-style live sports scores in Ardia Browser's sidebar with a guided first-run onboarding wizard, dynamic placement switching, multi-league coverage, and zero API keys required.

## First-Run Onboarding Flow

The first time you enable **Live Sports Scores**, a 3-step setup panel opens automatically in a dedicated right-side Ardia dock window (completely clear of your sidebar tabs, with solid opaque contrast):

1. **Placement & Footer Slot:**
   - **Live Card + Icon *(Facet-style)*** — Dynamically prepends a compact `41px` live score card with inline team logos inside `sidebar.footer` (matching Ardia's exact `+41px` plugin footer expansion) directly above Downloads / Space dots / Sports / Sync whenever pinned or starred-team games are live (zero overlap, zero clipping, zero tab click-through, and auto-unregisters to `0px` when idle).
   - **Icon + Side Panel Only** — Adds only a native `28×28` `sportscourt` icon button with a subtle live indicator dot; click anytime to toggle the right-side scoreboard panel.
   - **Always-Open Right Dock** — Keeps the full-height right-edge scoreboard dock (`registerDock`) open beside your pages automatically.
   - Choose whether the footer icon sits **Beside Sync** (`right-[32px]`) or **Far Right** (`right-[0px]`).
2. **Leagues:** Multi-select across **NFL, NBA, NHL, MLB, Premier League (EPL), Champions League (UCL), MLS, NCAAF, NCAAB, UFC, and Formula 1**.
3. **Favorite Teams & Alerts:** Star favorite teams per league, toggle **Auto-pin live favorite games to sidebar card**, configure **Auto-dismiss finished cards** (`Off`, `2m`, `5m` default, `10m`, `30m`), and optionally enable **Kickoff & Final** notifications.

Re-open onboarding anytime via the **gear icon** in the scoreboard header or **Command Bar → `Live Sports: Setup & Preferences`**.

## Everyday Controls

- **Shortcut:** `Mod+Alt+S` (`Cmd+Opt+S` on macOS, `Ctrl+Alt+S` on Linux) toggles the scoreboard.
- **Pin any game:** Click the pin icon on any matchup to keep it in your Facet-style sidebar Live Activity card (swipe left/right across the card with native 120Hz GPUI spring physics or click `<` / `>` beside the morphing pill dots; hover to reveal Gamecast `↗` and unpin `×`). Finished score cards automatically unpin/dismiss after **5 minutes** by default (configurable in Setup & Preferences or via `Live Sports: Cycle Auto-Dismiss Finished Cards`).
- **Live context & polish:** Breathing GPU live pulse dot, possession & Red Zone cues, live score-tick flashes, host (`HOME`) & stadium/city venue indicators (including neutral-site detection), official team-color hairline accents, Yesterday / Today / Tomorrow date slates, `★ Starred` filter pill, optional 14s auto-cycle, and instant wake-from-sleep refresh.
- **Open Gamecast:** Click any matchup or the external-link icon to open its ESPN Gamecast / box score in a new tab.
- **Real-time live game clock & ultra-efficient background engine:** Ticks active game clocks smoothly every **1s** (automatically freezing on timeouts/halftime/stoppages) with **per-league independent scheduling** (only fetching leagues that are actually due — **10s** live visible, **30s** background live or within 15 min of kickoff, **5 min** upcoming later today, **15 min** finished/idle), **zero-parse response fingerprinting** (skips `JSON.parse`, sorting, and re-renders completely when a payload is unchanged), **targeted view signatures** (zero wasted GPUI re-renders on untouched views), **viewport-lazy 32×32 Retina logo caching** (120-entry LRU cap), and an adaptive detached watchdog (`15s` active / `60s` idle).

## Data Source & Privacy

Reads public JSON scoreboards directly from `https://site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard` — no account, no API key, and preferences are stored locally in `ardia/storage`.
