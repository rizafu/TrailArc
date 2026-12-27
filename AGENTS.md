---
description: Core architecture, commands, design system, and Google Stitch workflow rules for TrailArc (trailarc.run).
---

# TrailArc Agent Guidelines

## Sources of Truth
- **Product & Technical Spec:** Read `PLAN.md` before designing or implementing features, data schemas, or pacing math.
- **Visual & UI System:** Read `DESIGN.md` before building or modifying any UI component, chart, map overlay, lock-screen card, or print format.
- **Google Stitch Project:** `TrailArc Ultramarathon Race Planner` (`projects/5286960868787803495`). Reference the 5 Stitch screen node IDs mapped in `DESIGN.md` when implementing Modules 1–6.

## Commands
- Install: `npm ci`
- Dev server: `npm run dev`
- Typecheck: `npm run check` (`svelte-check`)
- Tests: `npm test` (`node --test`)
- Race data validation: `npm run validate:races`
- Build: `npm run build` (`vite build`)

## Structure
- `src/lib/engine/` & `src/lib/workers/` — pure domain math, GPX parsing/resampling, pacing/COT solver, exports, and Web Workers
- `src/lib/components/` & `src/lib/stores/` — Svelte 5 UI components and rune-based client state
- `public/data/` & `public/gpx/` — static race catalog (`races.json`), precomputed GPX profiles, and official organizer GPX files
- `scripts/` & `tests/` — data sync/validation scripts and Node unit tests

## Engineering Guardrails
1. **100% Static, Zero-Backend:** Everything runs client-side and deploys statically to GitHub Pages (`trailarc.run`). Never introduce a backend, database, or login wall. Preserve PWA/offline behavior and backward compatibility for `lz-string` URL-shared plans. Ask before adding `package.json` dependencies.
2. **Core Stack:** Svelte 5 runes (`$state`, `$derived`, `$effect`), Vite, TypeScript, Tailwind CSS (`darkMode: 'class'`), MapLibre GL JS (2D/3D toggle), Apache ECharts, `@tmcw/togeojson`, Web Workers, and `lz-string`.
3. **Math & Data Integrity:** Keep GPX preprocessing (100m resampling, 200m elevation smoothing) and the hybrid Minetti/GAP + COT solver off the main thread and covered by `node --test`. Render missing/null metrics strictly as `—`, never `NaN`, `Infinity`, `N/A`, `0`, or `#DIV/0!`.
4. **Telemetry UI Fidelity (`DESIGN.md`):** Pair `Barlow Condensed` (`600`/`700`, `tabular-nums`) with `IBM Plex Sans` and `Material Symbols Outlined`; use `./brand/trailarc-logo.png`. Support Light/Dark mode (keep `9:19.5` Lock-Screen permanently dark on `#060E20`). Use flat tonal stepping with `1px` `outline-variant` hairlines—no decorative shadows or glassmorphism (except mobile bottom nav `/95 backdrop-blur`). Keep Module 1 Calendar as a chronological Card Feed with collapsible mobile filters and Event Detail drawer. Keep semantic colors strictly functional (Emerald `>= 20m` safe COT, Ochre `0–20m` tight/stretch, Crimson `< 0m` missed/high DNF).
5. **Stitch & Hygiene:** Use `.agents/plugins/stitch-{design,build,utilities}/` for Stitch workflows. Never commit `STITCH_API_KEY` or credentials (`${STITCH_API_KEY}` only). Host only official organizer GPX files (with `gpxSourceUrl`) or author-owned demo tracks in `public/gpx/`.

## Working Discipline
- **Trace first:** Read real call sites, types, and existing helpers before editing; never guess symbol names or paths.
- **Minimal code & diffs:** Ship the simplest, smallest working change. Justify every new file or abstraction; avoid speculative helpers, over-engineering, or refactoring untouched code.
- **Verify:** Run the `verify` skill after code edits instead of separate verbose commands.

## Output Style
- Be terse and concrete. Skip filler and obvious recaps; state exact files edited, commands run, and any unverified assumptions.
