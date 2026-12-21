# Mutagen Sync Status (`v1.5.0`)

Displays a native-styled `28×28` sync status icon aligned in the bottom-right corner of Ardia's sidebar footer — matching Ardia's native Downloads button color and clear of the Update pill and centered Space dots.

## Features
- **Native Downloads-style popover menu:** Click the icon to open a detailed panel anchored above the sidebar footer showing live session state, Local (Alpha) and Remote (Beta) endpoint connectivity, paths, file/size totals, conflict/error callouts, last-checked timestamp, and inline **Sync Now** / **Refresh** buttons.
- **Adaptive polling:** Checks `mutagen sync list ardia-sync` every 60s when healthy, 5s while actively syncing, and 15s on error.
- **Zero sidebar wrapping:** Uses Ardia's layered `sidebar.layout` append slot so the native sidebar stays completely untouched.

## Commands
- `Mutagen Sync: Refresh Status`
- `Mutagen Sync: Flush Now`
