#!/usr/bin/env bash
# Server tests: edge function unit/handler tests + database (RLS) tests, with coverage thresholds.
# Usage: supabase/scripts/test.sh   (uses `deno` if installed, else `npx -y deno`)
set -euo pipefail
cd "$(dirname "$0")/.."
if command -v deno >/dev/null 2>&1; then DENO=(deno); else DENO=(npx -y deno); fi
COV="$(mktemp -d)"
trap 'rm -rf "$COV"' EXIT
"${DENO[@]}" test -A --coverage="$COV" functions/tests tests/db tests/repo
"${DENO[@]}" coverage "$COV" --exclude='tests/' --lcov > "$COV/lcov.info"
"${DENO[@]}" run --allow-read scripts/check-coverage.ts "$COV/lcov.info"
