---
description: Core architecture, design system, and Google Stitch workflow rules for TrailArc (trailarc.run).
---

# TrailArc Agent Guidelines

## Sources of Truth
- **Product & Technical Spec:** Read `PLAN.md` before designing or implementing features, data schemas, or pacing math.
- **Visual & UI System:** Read `DESIGN.md` before building or modifying any UI component, chart, map overlay, lock-screen card, or print format.
- **Google Stitch Project:** `TrailArc Ultramarathon Race Planner` (`projects/5286960868787803495`). Reference the 5 Stitch screen node IDs mapped in `DESIGN.md` when implementing Modules 1–6.

## Engineering Guardrails
1. **100% Static, Zero-Backend Architecture:** Everything runs client-side in the browser and deploys statically to GitHub Pages (`trailarc.run`). Never introduce a backend server, database, or login wall.
2. **Core Stack:** Svelte 5 (Runes: `$state`, `$derived`, `$effect`), Vite, TypeScript, Tailwind CSS (`darkMode: 'class'`), MapLibre GL JS (2D/3D terrain toggle), Apache ECharts (or uPlot), `@tmcw/togeojson`, Web Workers, and `lz-string`.
3. **Math & Data Integrity:**
   - Keep GPX preprocessing (100m resampling, 200m elevation smoothing) and the hybrid Minetti/GAP + COT solver off the main thread and covered by unit tests (`node --test`).
   - Handle missing or null metrics safely—render `—`, never `NaN`, `Infinity`, `N/A`, `0`, or `#DIV/0!`.
4. **Telemetry UI Fidelity (`DESIGN.md`):**
   - Pair `Barlow Condensed` (`600`/`700`, always with `tabular-nums`) for telemetry numbers with `IBM Plex Sans` (`400`/`500`/`600`) for UI copy and `Material Symbols Outlined` for icons. Use `./brand/trailarc-logo.png` (`public/brand/trailarc-logo.png`) for the circular `TrailArc` header mark.
   - Support Light and Dark mode across all desktop/mobile views (keep the `9:19.5` Mobile Lock-Screen Pace Card permanently dark on `#060E20`).
   - Use flat tonal surface stepping with `1px` `outline-variant` hairlines—avoid decorative drop shadows and glassmorphism (the fixed mobile 4-tab bottom nav bar's subtle `/95 backdrop-blur` is the sole intentional exception).
   - Keep Module 1 Calendar as a streamlined chronological Card Feed with collapsible mobile filters and the Event Detail drawer (no separate Calendar analytics table or calendar pin map).
   - Keep semantic colors strictly functional: Forest Emerald (`#15803D` / `#79DB8D`) for safe COT (`>= 20m`) and readiness, Ochre/Amber for tight COT (`0–20m`) or stretch goals, Crimson for missed COT (`< 0m`) or high DNF risk.
5. **Stitch Skills & Incremental Builds:**
   - Use the bundled Stitch skills in `.agents/plugins/stitch-{design,build,utilities}/` when generating screens, syncing `DESIGN.md`, or converting Stitch designs.
   - Implement and verify incrementally—one milestone, screen, or section at a time.
6. **Secret & GPX Hygiene:**
   - Never hardcode or commit `STITCH_API_KEY` or any credentials. Keep `STITCH_API_KEY` in environment settings (`${STITCH_API_KEY}`).
   - Host only official organizer GPX files (with `gpxSourceUrl` attribution) or author-owned demo tracks under `public/gpx/`.
