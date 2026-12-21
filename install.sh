#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${ARDIA_PLUGINS_REPO:-https://github.com/domainus/ardia-plugins}"
DEST="${ARDIA_PLUGINS_DIR:-$HOME/.config/ardia/plugins}"
ALL_PLUGINS=(tidy-downloads topic-tidy-tabs mutagen-sync-status live-sports-scores ai-smart-rename)
VERSION="latest"
SELECTED=()

usage() {
  cat <<EOF
Install or update Ardia Browser Manifest v3 plugins into \$HOME/.config/ardia/plugins

Usage:
  ./install.sh [--version <tag>] [--list] [plugin ...]
  curl -fsSL ${REPO_URL}/raw/main/install.sh | bash -s -- [plugin ...]

Options:
  --version <tag>  Install a specific GitHub release tag (default: latest)
  --list           List available plugins and exit
  -h, --help       Show this help message

Plugins:
  tidy-downloads       Auto-rename messy downloads with local multimodal LLM + vision
  topic-tidy-tabs      Strict per-tab semantic topic grouping + native Tidy hook
  mutagen-sync-status  Native footer sync icon + Downloads-style health popover
  live-sports-scores   Facet-style live sports scores across 11 leagues
  ai-smart-rename      Native AI Rename Panel, batch folder tab renames, AI styling & undo

If no plugin names are passed, all five plugins are installed.
EOF
}

verify_sha256() {
  local file="$1"
  local sums="$2"
  local expected actual
  expected="$(grep -E "  $(basename "$file")$" "$sums" | awk '{print $1}' | head -n 1 || true)"
  if [[ -z "$expected" ]]; then
    echo "Warning: checksum entry not found for $(basename "$file"); skipping verification." >&2
    return 0
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  else
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  fi
  if [[ "$actual" != "$expected" ]]; then
    echo "Checksum mismatch for $(basename "$file"): expected $expected, got $actual" >&2
    exit 1
  fi
  echo "Verified SHA-256: $actual"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --list)
      printf '%s\n' "${ALL_PLUGINS[@]}"
      exit 0
      ;;
    --version)
      if [[ $# -lt 2 ]]; then
        echo "--version requires a release tag (e.g. v1.20.0)" >&2
        exit 1
      fi
      VERSION="$2"
      shift 2
      ;;
    *)
      SELECTED+=("$1")
      shift
      ;;
  esac
done

if [[ ${#SELECTED[@]} -eq 0 ]]; then
  SELECTED=("${ALL_PLUGINS[@]}")
fi

mkdir -p "$DEST"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-}")" 2>/dev/null && pwd || true)"
if [[ "$VERSION" == "latest" && -n "$SCRIPT_DIR" && -d "$SCRIPT_DIR/plugins/tidy-downloads" ]]; then
  SRC_ROOT="$SCRIPT_DIR/plugins"
  TMP_DIR=""
else
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  if [[ "$VERSION" == "latest" ]]; then
    BASE_URL="${REPO_URL}/releases/latest/download"
  else
    BASE_URL="${REPO_URL}/releases/download/${VERSION}"
  fi
  echo "Downloading ardia-plugins (${VERSION})..."
  curl -fsSL "${BASE_URL}/ardia-plugins-all.tar.gz" -o "$TMP_DIR/ardia-plugins-all.tar.gz"
  if curl -fsSL "${BASE_URL}/SHA256SUMS.txt" -o "$TMP_DIR/SHA256SUMS.txt" 2>/dev/null; then
    verify_sha256 "$TMP_DIR/ardia-plugins-all.tar.gz" "$TMP_DIR/SHA256SUMS.txt"
  fi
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
echo "Done! Open Ardia -> Settings -> Plugins and enable (or toggle) the installed plugins."
