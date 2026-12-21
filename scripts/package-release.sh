#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/dist"
rm -rf "$OUT"
mkdir -p "$OUT"

PLUGINS=(tidy-downloads topic-tidy-tabs mutagen-sync-status live-sports-scores ai-smart-rename)

for plugin in "${PLUGINS[@]}"; do
  version="$(node -e "console.log(JSON.parse(require('fs').readFileSync('$ROOT/plugins/$plugin/plugin.json', 'utf8')).version)")"
  tar -czf "$OUT/${plugin}-v${version}.tar.gz" -C "$ROOT/plugins" "$plugin"
  (cd "$ROOT/plugins" && zip -qr "$OUT/${plugin}-v${version}.zip" "$plugin")
done

tar -czf "$OUT/ardia-plugins-all.tar.gz" -C "$ROOT/plugins" "${PLUGINS[@]}"
(cd "$ROOT/plugins" && zip -qr "$OUT/ardia-plugins-all.zip" "${PLUGINS[@]}")

(
  cd "$OUT"
  sha256sum ./*.tar.gz ./*.zip | sort -k2 > SHA256SUMS.txt
)

ls -lh "$OUT"
cat "$OUT/SHA256SUMS.txt"
