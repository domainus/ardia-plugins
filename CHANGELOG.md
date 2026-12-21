# Changelog

All notable changes to this repository are documented in this file.

## [v1.0.0] - 2026-12-21
### Added
- **`tidy-downloads` (`v1.3.0`):** Automatic messy download renaming with 0ms local fast-path, local tiny LLM + page-content excerpts, English/Original language mode, 2x parallel manual cleanup, heuristic fallback, and 30-item undo stack.
- **`topic-tidy-tabs` (`v1.6.0`):** Semantic topic tab grouping with local tiny LLM + event-cached page excerpts, native Ardia `tidyTabs` broom button hook, 90s-idle auto-tidy (6+ loose tabs), English/Original language mode, heuristic fallback, and atomic undo.
- **`mutagen-sync-status` (`v1.4.1`):** Minimal native-styled `28×28` sync status icon layered in the reserved bottom-right corner of Ardia's sidebar footer with adaptive polling (60s healthy / 5s syncing / 15s error) and Flush Now command.
- **Shift-left CI, Cyclomatic Complexity Gate, CodeQL, Dependabot, and automated Release packaging** (`SHA256SUMS.txt` + `.tar.gz`/`.zip` archives).
