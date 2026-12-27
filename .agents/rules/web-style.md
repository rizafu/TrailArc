---
trigger: glob
globs: "*.ts, *.svelte, *.css, *.html"
description: "Static webapp TypeScript, Svelte 5, browser lifecycle, and UI conventions for TrailArc."
---

# Static Webapp & TypeScript Style

## TypeScript
- Write strict TypeScript. Avoid `any`, `@ts-ignore`, and non-null assertions (`!`).
- Validate external boundaries (uploaded GPX/JSON files, URL params, `localStorage`, static `public/data/*.json`) as `unknown` with explicit narrowing before use.
- If a suppression is unavoidable, use `@ts-expect-error` with a one-line explanation.

## Architecture & State (Svelte 5)
- Keep pure math, GPX parsing, and transformations in `src/lib/engine/*.ts` (and heavy work in `src/lib/workers/`) separate from UI components.
- Use Svelte 5 runes (`$state`, `$derived`, `$props`, `$effect`); never add legacy `$:` statements or `export let`.
- Derive computed values with `$derived` instead of mirroring state across `$effect` or duplicate variables.

## Browser, Canvas & Static Runtime Safety
- Guard browser-only APIs (`window`, `document`, `localStorage`, `ResizeObserver`, Canvas/WebGL) when modules may also be imported by Node tests or scripts.
- Always dispose/remove event listeners, timers, `ResizeObserver`, Web Workers, and heavy chart/map instances (MapLibre GL, ECharts, Canvas/WebGL) on component teardown to prevent memory and WebGL context leaks.
- Set explicit dimensions or aspect ratios on media, maps, and charts to prevent layout shifts.

## UI & Accessibility
- Use semantic HTML (`<button>`, `<a href>`, `<label>` for every input) and preserve keyboard navigation and visible focus rings.
- Handle empty, loading, and error states explicitly; render missing metrics as `—` and never swallow errors in empty `catch` blocks.
- Reuse existing Tailwind theme classes and `DESIGN.md` tokens; avoid ad-hoc hex colors or global CSS overrides.
