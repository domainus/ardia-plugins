# Tidy Downloads (`v1.3.0`)

Automatically cleans and renames messy finished downloads in Ardia Browser using:
1. **0ms local fast-path** for URL-encoded (`%20`), underscore (`__`), NBSP, or duplicate-numbered non-generic filenames.
2. **Local tiny LLM + page-content excerpt** (`http://127.0.0.1:18434/v1/chat/completions`, `ardia-tiny`) for generic names like `download.tar.gz`, `document (1).pdf`, `IMG_4829.png`, or UUIDs.
3. **Instant built-in heuristic fallback** if no local LLM is running.

## Commands & Shortcuts
- `Tidy Downloads: Clean Recent Downloads` (`Mod+Alt+D`)
- `Tidy Downloads: Undo Last Rename` (30-item undo stack)
- `Tidy Downloads: Toggle Auto-Rename`
- `Tidy Downloads: Toggle Tiny LLM Naming`
- `Tidy Downloads: Toggle Page Content Context`
- `Tidy Downloads: Toggle Language (English / Original)`
