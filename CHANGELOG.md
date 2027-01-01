# Changelog

All notable changes to this repository are documented in this file.

## [v1.28.0] - 2026-12-31
### Added
- **`topic-tidy-tabs` (`v1.10.0`):**
  - **Existing-folder reuse (no duplicate folders):** Reads existing unpinned top-level folders in the active window/profile via `workspace` RPC, supplies them to the local LLM prompt, and routes matching loose tabs (including singletons and host-dominant matches in heuristic mode) directly into existing folders via `tab.move` instead of calling `group.create`.
  - **Automatic duplicate-folder consolidation:** Detects existing duplicate unpinned folders sharing the same normalized name (e.g., multiple `GitHub` / `github` / `Github` folders) and merges their tabs into the largest canonical folder during Tidy or on demand via the new **`Topic Tidy Tabs: Merge Duplicate Folders`** Command Bar action.
  - **Upgraded one-step Undo (`Mod+Alt+U`):** Reverses both newly created topic groups (`group.ungroup`) and loose tabs moved into existing folders (`tab.move` back to top level).

## [v1.27.0] - 2026-12-22
### Added
- **`live-sports-scores` (`v1.13.0`):**
  - **Auto-dismiss finished score cards (default 5 min, configurable):** Tracks when pinned or live-watched favorite games reach `Final`, keeps them visible for a configurable grace window (**5 min** by default), and then automatically unpins/dismisses them using a single detached one-shot timer (zero background polling overhead) and collapses the footer card back to `0px` when empty.
  - **Configurable setting (`Off`, `2m`, `5m`, `10m`, `30m`):** Added an **Auto-dismiss finished cards** segmented selector in Setup & Preferences (available for all leagues including F1/UFC) plus a Command Bar action **`Live Sports: Cycle Auto-Dismiss Finished Cards`**.

## [v1.26.0] - 2026-12-21
### Performance & Efficiency
- **`live-sports-scores` (`v1.12.0`):**
  - **Per-league independent polling scheduler (`selectDueLeagues`):** Stops re-fetching idle/finished/later-today leagues (like 850 KB CFB or 270 KB NFL JSONs) every 10s when only one league has a live game — each league wakes up strictly on its own cadence (`10s` live visible, `30s` live background / imminent kickoff, `5m` later today, `15m` finished/idle). Manual refresh and opening the dock still force-refresh all leagues immediately.
  - **Zero-parse unchanged-response fast path:** Compares incoming ESPN response bodies using native C string equality (`length` + `===`) before calling `JSON.parse()` — cutting steady-state unchanged polls from ~3.3ms (or ~50–80ms in QuickJS) to ~0.03ms (~100×–1000× faster) while still accurately freezing stopped live clocks.
  - **Targeted view notifications & render signatures (`emitSelective`):** Computes lightweight signatures for `footer` and `live-card` and skips `dock` notifications when closed — eliminating background `loading: true` flashes and cutting unnecessary GPUI vDOM bridge serializations by 50%–360×.
  - **Eliminated `BreathingLiveDot` `onSettle` IPC loop:** Synchronized the smooth GPU pulse with the 1-second clock tick instead of firing Rust→QuickJS `onSettle` callbacks every 1.1s (cutting live-card bridge round-trips in half and eliminating ~3,270 IPC events/hour).
  - **Viewport-lazy 32×32 Retina logos + 120-entry LRU cache:** When the dock is closed, only fetches logos for pinned footer card games (2–4 instead of 60); switched ESPN combiner logos from `48×48` to `32×32` (41% smaller, exact 2× Retina for 14–16px avatars) with bounded LRU memory eviction.
  - **Zero-allocation hot paths & adaptive watchdog:** Single-pass scoreboard partitioning, `O(N)` precomputed sort keys in `sortGames`, `WeakMap`-cached ~4× faster `filterTeams`, precomputed local day bounds, hoisted regex constants, fast-path `reconcileDynamicChrome()`, filtered-view dock clock ticking, and adaptive `15s`/`60s` wake watchdog.

## [v1.25.1] - 2026-12-21
### Fixed
- **`live-sports-scores` (`v1.11.1`):**
  - Uncluttered the compact sidebar Live Activity card: removed the truncated city suffix (`· Kansa...`) from the top status row so the clock/start time and pager have generous breathing room, and matched the home side's logo-to-abbreviation spacing (`gap-1.5`) symmetrically with the away side while keeping the lighter `house.fill` host indicator cleanly grouped with the hosting team (full stadium + city venue strip stays in the spacious scoreboard side panel).

## [v1.25.0] - 2026-12-21
### Added
- **`live-sports-scores` (`v1.11.0`):**
  - **Host & venue location indicators:** Parses ESPN stadium/venue name, city/state/country, and `neutralSite` flags on every game.
  - **Scoreboard side panel:** Shows a compact `HOME` host badge (`house.fill`) on the hosting team row (omitted on neutral-site matchups) plus a dedicated venue footer strip (`mappin.and.ellipse` + `Stadium · City, ST`, with a `NEUTRAL` pill for neutral-site games like college bowls).
  - **Footer Live Activity card:** Shows a subtle `house.fill` host icon beside the hosting team abbreviation, switches pregame separators between `@` (hosted) and `vs` (neutral site), and displays the venue city (`· Kansas City`, `· Boise`) cleanly on the top row at rest (hiding on hover when `↗` and `×` appear).

## [v1.24.0] - 2026-12-21
### Added & Fixed
- **`live-sports-scores` (`v1.10.0`):**
  - **Fixed background updates dying on dock close:** Ardia's QuickJS runtime attaches any `setTimeout`/`setInterval` created synchronously during a view's `dispatch` to that view's `subs` teardown set, so closing the scoreboard dock (`releaseView`) was cancelling the global `pollTimer`. Detached all store-level timers (`pollTimer`, `clockTimer`, `autoCycleTimer`, `wakeTimer`, `flashTimer`) via a microtask (`current === null`), added `Cache-Control: no-cache` on ESPN fetches, tightened adaptive polling (**10s** live card/dock, **30s** background live or within 15 min of kickoff), and upgraded the 15s heartbeat into a self-healing polling watchdog.
  - **Real-time live game clock:** Added a 1-second detached ticker for visible live games (sidebar Live Card and Today scoreboard) with countdown (`M:SS · Period`) and soccer count-up (`MM'`) interpolation capped at 12s drift, automatic freeze on timeouts/halftime/stoppages when consecutive ESPN polls report identical clocks, and brief swipe-pause immunity so back-and-forth gestures stay glitch-free.

## [v1.23.1] - 2026-12-21
### Fixed
- **`live-sports-scores` (`v1.9.2`):**
  - Fixed the external-link (`↗`) Gamecast button and matchup click-to-open: switched `openGameInTab` from the invalid `ardia/browser` `apply` call to Ardia's native `ardia/tabs` `open(url, { background: false })` API (upgrading `http://` ESPN URLs to `https://` and replacing `capabilities.browser` with `capabilities.tabs`).

## [v1.22.2] - 2026-12-21
### Fixed
- **`live-sports-scores` (`v1.9.1`):**
  - Fixed consecutive back-and-forth swipes getting swallowed while the cursor stays on the score card: made trackpad momentum suppression direction-aware (opposite-direction swipes are never inertia and unlock after `160ms`), stopped bumping Ardia's view generation (`view.gen`) on sub-threshold wheel ticks, and paused the breathing live-dot re-render while hovered so `onScroll` events are never dropped under your cursor.

## [v1.22.0] - 2026-12-21
### Added
- **`live-sports-scores` (`v1.9.0`):**
  - **Jitter-free 120Hz swipe physics:** Tuned `<Animated>` to a critically damped spring (`stiffness: 300, damping: 35`, zero overshoot oscillation) and added trackpad momentum-tail immunity (`520ms` cooldown + silence detection) so cards glide and settle with zero post-swipe jitter.
  - **Footer Live Card native polish:** Hover-revealed utility buttons (`↗` & `×`), GPU-driven breathing live pulse dot, live score-tick highlight flashes (`text-success`), spring-morphing pill pager dots (`• ━━ •` for 2–4 pinned games), and possession / Red Zone cues.
  - **Scoreboard side panel depth:** **Yesterday / Today / Tomorrow** date slate switcher, **`★ Starred`** filter pill, official ESPN **team-color hairline accents**, and live **game situation strips** (`RED ZONE`, down & distance / outs, and latest play).
  - **System-level polish:** Wake-from-sleep drift detection for instant score refresh on laptop wake, optional 14s auto-cycle for multiple live pinned games (paused on hover or manual swipe), plus Command Bar actions (`Next Pinned Game`, `Previous Pinned Game`, `Restore Auto-Pinned Games`, `Toggle Auto-Cycle`).

## [v1.20.0] - 2026-12-21
### Added
- **`live-sports-scores` (`v1.8.0`):**
  - **Native GPUI render-thread spring swipe animation:** Uses Ardia's native `<Animated easing="spring">` widget (zero per-frame JS turns, runs at native 120Hz ProMotion frame rate) for a silky dual-layer directional cross-slide + opacity transition when swiping or clicking `<` / `>`, live finger tracking during trackpad swipes & drags, and tactile Apple-style elastic rubber-band bounce at the first/last game boundary.

## [v1.18.0] - 2026-12-21
### Added
- **`live-sports-scores` (`v1.7.0`):**
  - **Swipe gesture for multiple pinned games:** Two-finger trackpad horizontal swipe (`onScroll` with inertia cooldown) and horizontal click-drag swipe (`onMouseDown`/`onMouseUp` with trailing click suppression) across the footer Live Activity card switch cleanly between pinned games.
  - **Directional `< 1/2 >` pager arrows:** Replaced the single `2/2 >` arrow with clear left/right chevrons (`chevron.left` / `chevron.right`) that clamp at the first/last game and visually dim the unavailable end arrow (`<` dimmed on `1/N`, `>` dimmed on `N/N`).

## [v1.16.1] - 2026-12-21
### Changed
- **`live-sports-scores` (`v1.6.3`):**
  - Thorough footer padding & alignment polish: balanced **`4px`** top margin above the card with an exact **`4px`** bottom gap above the `Sparkle` / `Sports` / `Sync` hover pills (eliminating hover pill border touching), restored the wrapper to `42px` so the Downloads button sits dead-level with the right-side icons, tightened the oversized inner inter-row gap to even top/middle/bottom rhythm, and right-aligned the `×` dismiss icon flush with the right team logo.

## [v1.15.2] - 2026-12-21
### Changed
- **`live-sports-scores` (`v1.6.2`):**
  - Added balanced **`5px` top spacing** (`pt-[5px]` inside `h-[47px]` wrapper with `h-[42px]` card) between the top of the footer divider and the Live Activity score card, keeping symmetrical breathing room above the card and below it above the Downloads / Sports / Sync buttons.

## [v1.15.1] - 2026-12-21
### Changed
- **`live-sports-scores` (`v1.6.1`):**
  - Expanded the `sidebar.footer` Live Activity card from `37px` to a roomier **`44px`** (`h-[45px]` slot wrapper, `gap-[3px]`, `px-2.5`, `10px` header, `12px` scores, `15×15` inline logos) using the spare gap above the footer buttons while keeping Downloads, Space dots, and the right-side icons cleanly aligned and unclipped below.

## [v1.13.0] - 2026-12-21
### Fixed
- **`live-sports-scores` (`v1.6.0`):**
  - Sized the `sidebar.footer` (`mode: "prepend"`) Live Activity card to exact **`41px`** (`h-[41px] max-h-[41px] shrink-0`) matching Ardia's exact `+41px` plugin footer expansion (`footer_height() + 41px = 82px`), so the solid score card with inline team logos sits cleanly **above** the native `41px` footer row with zero Downloads clipping, zero footer-icon overlap (`Sparkle` / `Sports` / `Sync`), and zero tab transparency or click-through.
  - Removed the `mode: "wrap"` / `uiOverrides` requirement so no extra override approval is needed.

## [v1.11.1] - 2026-12-21
### Fixed
- **`ai-smart-rename` (`v1.4.1`):**
  - Reads folders from `workspace` (preserving Ardia's real `label` for auto-named groups like `YouTube` instead of showing `Untitled Folder`), skips auto-named groups in `Clean Folders`, passes `window` fallback on `group.update`, and surfaces exact Ardia error messages if an `apply` op is rejected.

## [v1.12.1] - 2026-12-21
### Fixed
- **`live-sports-scores` (`v1.5.1`):**
  - Wrapped `<NativeSlot />` inside an explicit `h-[44px] w-full shrink-0` row in `live-card.tsx` so the native Downloads + Space dots row keeps its exact 44px height underneath the Live Activity score card, placing the live score cleanly above the Downloads, Sparkle, Sports, and Sync footer buttons with zero overlap.

## [v1.12.0] - 2026-12-21
### Added & Improved
- **`live-sports-scores` (`v1.5.0`):**
  - **Expanded solid sidebar footer (`sidebar.footer` `mode: "wrap"` + `<NativeSlot />`):** When a game is pinned or a starred team is live, the sidebar footer cleanly expands upward to hold the Live Activity score card right above the native Downloads / Space dots / Sports / Sync row — eliminating floating translucency and tab click-through, and unregistering back to the native footer when idle.
  - **Team logos everywhere:** Fetches crisp 48×48 PNG team logos from ESPN via `ardia/net` (`encoding: "base64"`) with in-memory caching and displays them inline across both the Scoreboard and the Footer Live Activity card.

## [v1.10.0] - 2026-12-21
### Added
- **`ai-smart-rename` (`v1.4.0`):**
  - Added a one-click native-styled **`✦` (`sparkles`) icon** in the bottom-right sidebar footer (`sidebar.layout`, default Slot 3 at `right-[64px]` clear of Mutagen Sync & Live Sports, with `Cycle Footer Icon Position` command) to open/close the AI Smart Rename Side Panel with the mouse — no keybinds or Command Bar needed.

## [v1.9.1] - 2026-12-21
### Fixed
- **`ai-smart-rename` (`v1.3.1`):**
  - Changed the Toggle Rename Panel shortcut from `Mod+Alt+Shift+R` (which collided with Ardia's built-in Safe Mode chord `⌘⌥⇧R` / `Ctrl+Alt+Shift+R`) to `Mod+Alt+N` (`⌘⌥N` on macOS / `Ctrl+Alt+N` on Linux).

## [v1.10.0] - 2026-12-21
### Fixed & Polished
- **`live-sports-scores` (`v1.4.0`) — Full QA & Visual Polish Pass (with GPT-6.3 Astra):**
  - **Footer Live Activity card (`sidebar.layout`, `bottom-[46px]`):** Anchored cleanly at the bottom of the sidebar with `10px` vertical clearance above the Downloads / Space dots / Sports / Sync footer row — zero Downloads clipping and zero icon overlap.
  - **Eliminated all GPUI multi-child `<div>` vertical text-wrap bugs** (`1 LIVE`, `0 starred`, `3 selected`, `1/2`, `Showing X of Y`) and added a permanent TypeScript AST regression test so they cannot recur.
  - **Scoreboard UX & visual polish:** Direct 1-click Star/Unstar team toggle on every matchup row, distinct resting vs hover card surfaces, subtle card header dividers, local-timezone pre-game start times (`Today · 6:15 PM`), proper tie/winner emphasis, single clear error/retry banner, and placement-aware footer hints.
  - **Hardened store lifecycle & ESPN parser:** Serialized `registerSlot`/`registerDock`/`unregister` reconciliation (zero duplicate docks/cards), generation-gated refreshes (stale in-flight league fetches can no longer overwrite new preferences), per-league cache retention on partial API failures, keyed view subscriptions (zero closure leaks), onboarding draft merge (preserves concurrent manual pins), numeric/object score support, distinct home/away fallback, postponed/delayed status preservation, and prototype-safe league validation.

## [v1.9.0] - 2026-12-21
### Added
- **`ai-smart-rename` (`v1.3.0`):**
  - Added a dedicated, toggleable right-side **AI Smart Rename Panel** (`Mod+Alt+Shift+R` or `AI Smart Rename: Toggle Rename Panel`) listing every folder, tab group, pinned site, and open tab in the current window with one-click **✦ Rename** buttons, **Clean Folders** / **Clean Pinned**, **EN / Orig** language toggle, and **Undo** — enabling one-click renaming of inactive folders and tabs without sidebar clutter.

## [v1.8.0] - 2026-12-21
### Fixed & Improved
- **`live-sports-scores` (`v1.3.0`):**
  - Moved the Facet-style Live Activity card from `sidebar.footer` into `sidebar.pinned` (`append`), completely eliminating bottom Downloads button clipping and overlapping Sports/Sync footer icons.
  - Fixed all scoreboard text-wrapping and badge layout glitches: crisp single-line `N LIVE` pill (no wrapped circle), dedicated single-line TV broadcast chip (`ESPN`) instead of wrapped `· ESPN`, wider `46px` nowrap team abbreviation column (`WASH`, `TXST`, `GASO`, `M-OH` never split mid-word), and `whitespace-nowrap` across all pills, headers, and scores.
  - Hardened automatic pinning of live starred-team games: matches ESPN abbreviation aliases (`WAS`/`WSH`, `JAC`/`JAX`, `LA`/`LAR`, etc.), reflects auto-pinned games as filled accent pins in the scoreboard, displays a `1/N ›` pager for multiple active games, and supports one-click session dismiss via `×`.

## [v1.7.2] - 2026-12-21
### Fixed
- **`ai-smart-rename` (`v1.2.0`):**
  - Removed the `menus.tab` and `menus.group` right-click slot overlays because Ardia's current `0.2.53` slot host wraps outside the context menu card and does not pass the right-clicked `tabId` / `groupId` in slot props. All rename actions remain cleanly accessible via shortcuts (`Mod+Alt+R`, `Mod+Alt+G`) and Command Bar.

## [v1.7.1] - 2026-12-21
### Fixed
- **`ai-smart-rename` (`v1.1.1`):**
  - Styled `menus.tab` and `menus.group` slot items as a matching native dark rounded card (`rounded-[12px] bg-background border border-border shadow-xl`) and moved them to `mode: "prepend"` at the top of the right-click menu near `Rename...` so they never float unstyled or overflow off the bottom of the menu.

## [v1.7.0] - 2026-12-21
### Added
- **`live-sports-scores` (`v1.2.0`):**
  - **Full live team directories for every league:** Loads the complete team roster directly from ESPN's `/teams?limit=500` API (all 32 NFL teams, 30 NBA, 32 NHL, 30 MLB, 20 EPL, 30 MLS, and 500+ CFB/CBB teams), with all 32 NFL teams also bundled for instant offline display.
  - **Native `TextInput` team search** in Onboarding Step 3: Filter any league's teams live by team name, city, or abbreviation, with starred teams floated to the top and clean single-line `N starred` alignment.

## [v1.6.0] - 2026-12-21
### Added
- **`ai-smart-rename` (`v1.1.0`):**
  - Added right-click context menu actions via Ardia's native `menus.tab` (**✦ AI Smart Rename**) and `menus.group` (**✦ AI Smart Rename Folder**) chrome slots, targeting the right-clicked tab or folder directly when provided in slot props.

## [v1.5.0] - 2026-12-21
### Changed
- **`live-sports-scores` (`v1.1.0`):**
  - Moved both the **3-step onboarding wizard** and **Live Sports Scoreboard** out of the narrow sidebar overlay into a **dedicated, toggleable right-side Ardia dock panel** (`registerDock`) — eliminating sidebar tab hover bleed-through, translucency legibility issues, and text clipping (`Far Right` / step indicators).
  - Switched panel surfaces to solid opaque `bg-surface` / `bg-surface-hover` with generous spacing and full-height scrolling while keeping the compact `28×28` footer icon and Facet-style `sidebar.footer` Live Activity card completely unobtrusive.

## [v1.4.0] - 2026-12-21
### Added
- **`ai-smart-rename` (`v1.0.0`):**
  - **AI tab & pinned site renaming (`Mod+Alt+R`):** Uses your local `Qwen3.5-2B` tiny LLM (`ardia-tiny`) + `tabs.snapshot` page excerpts to turn noisy page titles (`(14) Pull requests · oven-sh/bun · GitHub`, AWS consoles, SEO bloat) into crisp 1–4 word sidebar names.
  - **AI folder & tab group renaming (`Mod+Alt+G`):** Reads all tabs inside the active tab group, pinned folder, or Top Apps tile folder and synthesizes a clean 1–3 word category label.
  - **Batch cleanup & undo:** Includes `Clean Generic Folders & Groups`, `Clean Verbose Pinned Sites`, English/Original language mode toggle, instant heuristic fallbacks, and a 30-step single/batch undo stack.

## [v1.3.0] - 2026-12-21
### Added
- **`live-sports-scores` (`v1.0.0`):**
  - **Guided 3-step first-run onboarding wizard** that opens automatically when enabled to configure placement (**Live Card + Icon** Facet-style, **Icon + Popover Only**, or **Right Dock + Icon**), footer icon slot (`Beside Sync` or `Far Right`), enabled leagues, favorite teams, auto-pinning, and kickoff/final notifications.
  - **Facet-style Live Activity sidebar card** dynamically mounted in `sidebar.footer` only when pinned or favorite live games are active (auto-unregisters to `0px` when idle).
  - **11 leagues out of the box** via ESPN's public scoreboard JSON API with zero API keys (NFL, NBA, NHL, MLB, EPL, UCL, MLS, NCAAF, NCAAB, UFC, F1), adaptive polling, pin-to-sidebar controls, and click-to-open Gamecast tabs.

## [v1.2.0] - 2026-12-21
### Added
- **`tidy-downloads` (`v1.4.0`):**
  - **Vision-powered image renaming:** Automatically inspects messy downloaded images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp` up to 5 MB, including `IMG_*`, `CleanShot *`, and `Screen Shot *`) via `ardia/fs` `readBase64` + multimodal `/v1/chat/completions` (`image_url`) when backed by a multimodal `llama-server` (`--mmproj`), with automatic text-only retry fallback for text-only servers.
  - Added `Tidy Downloads: Toggle Image Vision Naming` command.

## [v1.1.0] - 2026-12-21
### Changed
- **`mutagen-sync-status` (`v1.5.0`):**
  - Matched the sync icon color (`foreground`) and visual weight (`15px`) to Ardia's native Downloads button.
  - Replaced the click toast with an anchored native-styled popover menu above the sidebar footer showing live session state, Local (Alpha) and Remote (Beta) endpoint connectivity/paths/file counts, conflict/error callouts, last-checked timestamp, and inline **Sync Now** / **Refresh** actions.

## [v1.0.0] - 2026-12-21
### Added
- **`tidy-downloads` (`v1.3.0`):** Automatic messy download renaming with 0ms local fast-path, local tiny LLM + page-content excerpts, English/Original language mode, 2x parallel manual cleanup, heuristic fallback, and 30-item undo stack.
- **`topic-tidy-tabs` (`v1.6.0`):** Semantic topic tab grouping with local tiny LLM + event-cached page excerpts, native Ardia `tidyTabs` broom button hook, 90s-idle auto-tidy (6+ loose tabs), English/Original language mode, heuristic fallback, and atomic undo.
- **`mutagen-sync-status` (`v1.4.1`):** Minimal native-styled `28×28` sync status icon layered in the reserved bottom-right corner of Ardia's sidebar footer with adaptive polling (60s healthy / 5s syncing / 15s error) and Flush Now command.
- **Shift-left CI, Cyclomatic Complexity Gate, CodeQL, Dependabot, and automated Release packaging** (`SHA256SUMS.txt` + `.tar.gz`/`.zip` archives).
