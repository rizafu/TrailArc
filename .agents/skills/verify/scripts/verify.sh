#!/usr/bin/env bash
set -uo pipefail

PM="npm"

run_step() {
  local label="$1"
  shift
  local found=""
  for candidate in "$@"; do
    if node -e "const p=require('./package.json'); process.exit(p.scripts && p.scripts['$candidate'] ? 0 : 1)" 2>/dev/null; then
      found="$candidate"
      break
    fi
  done

  if [ -z "$found" ]; then
    echo "[SKIP] $label (no matching script in package.json)"
    return 0
  fi

  local log
  log=$(mktemp)
  if "$PM" run "$found" >"$log" 2>&1; then
    echo "[PASS] $label ($PM run $found)"
    rm -f "$log"
    return 0
  else
    echo "[FAIL] $label ($PM run $found — last 40 lines):"
    tail -n 40 "$log"
    rm -f "$log"
    return 1
  fi
}

status=0
run_step "Typecheck" "check" "typecheck" "type-check" || status=1
run_step "Lint" "lint" || status=1
run_step "Tests" "test" "test:unit" || status=1
run_step "Race Data" "validate:races" || status=1
run_step "Build" "build" || status=1

exit "$status"
