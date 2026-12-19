#!/usr/bin/env bash
# Validates the marketplace, then validates and tests every plugin in it.
# Set CLAUDE_BIN if `claude` is not on your PATH.
set -euo pipefail

cd "$(dirname "$0")/.."
claude_bin="${CLAUDE_BIN:-claude}"

"$claude_bin" plugin validate --strict .

for plugin in plugins/*/; do
  "$claude_bin" plugin validate --strict "$plugin"
  if [ -n "$(find "$plugin" -name '*.test.ts' -o -name '*.test.tsx' | head -1)" ]; then
    "$claude_bin" plugin test "$plugin"
  fi
done
