#!/usr/bin/env bash
set -euo pipefail

echo "Running shift-left pre-commit quality checks..."
bun run check
echo "All shift-left checks passed."
