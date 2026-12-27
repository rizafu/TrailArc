---
name: verify
description: "Run typecheck, tests, race-data validation, and static production build via a quiet wrapper script that prints only failing lines to save tokens. Do NOT use for read-only questions, markdown-only edits, or planning discussions."
---

# Verify Changes

Run the bundled black-box script from the repo root instead of calling individual verbose commands:

    bash .agents/skills/verify/scripts/verify.sh

## Rules
- If all checks print `[PASS]` or `[SKIP]`, report the result in one line and stop.
- If any step prints `[FAIL]`, inspect **only** the reported failing lines and referenced files. Do not re-run noisy full logs unless the root error was truncated.
- Re-run `verify.sh` once after fixing failures to confirm a clean pass.
