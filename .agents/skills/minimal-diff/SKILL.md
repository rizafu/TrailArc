---
name: minimal-diff
description: "Enforce trace-first debugging, code minimalism, and surgical diffs for bug fixes and targeted edits. Do NOT use for greenfield modules, intentional large refactors, or full rewrites."
---

# Minimal Diff & Code Minimalism Protocol

1. **Locate truth first:** Read the exact function, callers, and type definitions before proposing edits.
2. **Diagnose concisely:** State the root cause or change plan in 1–2 sentences with exact file paths and symbol names.
3. **Justify every line & constrain blast radius:**
   - Choose the simplest working solution; prefer reusing existing helpers in `src/lib/engine/` or `src/lib/stores/` over writing new ones.
   - Touch the fewest files and lines needed. Do not extract new helper files, wrappers, or abstractions for single-use logic.
   - Do not reformat, reorder imports, or clean up unrelated code in the same diff.
4. **Verify edge cases:** Check empty/null inputs (must render `—`), mobile viewport behavior (if UI), and static/offline compatibility, then run `verify`.
