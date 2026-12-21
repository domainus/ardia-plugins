# Mutagen Sync Status (`v1.4.1`)

Displays a minimal, native-styled `28×28` sync status icon layered in the reserved bottom-right corner of Ardia's sidebar footer — completely clear of the Downloads button, Update pill, and centered Space dots.

## Features
- **Adaptive polling:** Checks `mutagen sync list ardia-sync` every 60s when healthy, 5s while actively syncing, and 15s on error.
- **Click to refresh** for an instant status check + toast summary.
- **Zero sidebar wrapping:** Uses Ardia's layered `sidebar.layout` append slot so the native sidebar stays completely untouched.

## Commands
- `Mutagen Sync: Refresh Status`
- `Mutagen Sync: Flush Now`
