#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${ARDIA_PLUGINS_REPO:-https://github.com/domainus/ardia-plugins}"
DEST="${ARDIA_PLUGINS_DIR:-$HOME/.config/ardia/plugins}"
ALL_PLUGINS=(tidy-downloads topic-tidy-tabs mutagen-sync-status live-sports-scores ai-smart-rename)

usage() {
  cat <<EOF
Install Ardia Browser Manifest v3 plugins into \$HOME/.config/ardia/plugins

Usage:
  ./install.sh [plugin ...]
  curl -fsSL ${REPO_URL}/raw/main/install.sh | bash -s -- [plugin ...]

Plugins:
  tidy-downloads       Auto-rename messy downloads with local LLM + page context
  topic-tidy-tabs      Semantic topic tab grouping + auto-tidy + native Tidy hook
  mutagen-sync-status  Inline Mutagen sync indicator beside the Downloads button
  live-sports-scores   Facet-style live sports scores with guided onboarding
  ai-smart-rename      AI smart rename for tabs, pinned sites, folders & groups

If no plugin names are passed, all five plugins are installed.
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

SELECTED=("$@")
if [[ ${#SELECTED[@]} -eq 0 ]]; then
  SELECTED=("${ALL_PLUGINS[@]}")
fi

mkdir -p "$DEST"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-}")" 2>/dev/null && pwd || true)"
if [[ -n "$SCRIPT_DIR" && -d "$SCRIPT_DIR/plugins/tidy-downloads" ]]; then
  SRC_ROOT="$SCRIPT_DIR/plugins"
  TMP_DIR=""
else
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  echo "Downloading latest ardia-plugins archive..."
  curl -fsSL "${REPO_URL}/releases/latest/download/ardia-plugins-all.tar.gz" -o "$TMP_DIR/ardia-plugins-all.tar.gz"
  mkdir -p "$TMP_DIR/plugins"
  tar -xzf "$TMP_DIR/ardia-plugins-all.tar.gz" -C "$TMP_DIR/plugins"
  SRC_ROOT="$TMP_DIR/plugins"
fi

for plugin in "${SELECTED[@]}"; do
  if [[ ! -d "$SRC_ROOT/$plugin" ]]; then
    echo "Unknown plugin: $plugin" >&2
    exit 1
  fi
  rm -rf "${DEST:?}/$plugin"
  cp -R "$SRC_ROOT/$plugin" "$DEST/$plugin"
  echo "Installed $plugin -> $DEST/$plugin"
done

echo ""
echo "Done! Open Ardia -> Settings -> Plugins and enable the installed plugins."
