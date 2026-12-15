![TrailArc — Open-Source Trail & Ultra Planner](./public/brand/trailarc-banner.jpg)

# TrailArc (`trailarc.run`)

**Plan your mountain course and your yearly trail journey.**

TrailArc is an open-source, 100% static web application built for trail and ultramarathon runners across **Indonesia** and **regional Asian UTMB World Series** events. It combines a **2D/3D MapLibre GPX Course Visualizer**, a **Grade-Adjusted Pace (GAP) & Cut-Off Engine**, and a curated **Trail Race Decision Matrix**—running completely in the browser with zero backend servers or login walls.

> **Status:** Active development (pre-release) — features and race catalog are still being refined. You can run TrailArc locally today via `npm run dev`.

- **Live App:** [https://trailarc.run](https://trailarc.run)
- **Repository:** [https://github.com/rizafu/TrailArc](https://github.com/rizafu/TrailArc)
- **License:** [MIT](./LICENSE)

---

## Key Features

1. **Trail Race Calendar & Decision Matrix**
   - Switch between a chronological **Card Feed** (`H-X` countdowns, `+D`, ITRA/UTMB tags) and a sortable **Analytics Table**, plus an interactive Indonesia & Asia pin map.
   - Auto-computed trail metrics: **Effort-KM** (`km + D+/100`), **COT Tightness** (`Effort-KM/hr`), **Vertical Density** (`m/km`), historical **DNF%**, and multi-currency fee-per-effort comparisons.
   - **"Am I Ready?" Readiness Filter:** Enter your ITRA Performance Index or comfortable Effort-KM/hr to gauge readiness across upcoming events and jump straight into **"Plan This Race"**.
2. **2D / 3D GPX Course Visualizer & Pace Studio**
   - Drag-and-drop any `.gpx` file or launch a pre-loaded race / built-in demo route.
   - Off-main-thread Web Worker pipeline with 100m resampling, 200m elevation smoothing, and automatic `<wpt>` water/aid station extraction.
   - One-click **2D ↔ 3D** terrain toggle in MapLibre GL JS (OpenTopoMap + AWS Terrarium DEM) synced with an interactive Apache ECharts elevation and stepped-pace chart.
3. **Grade-Adjusted Pace (GAP) & Cut-Off Engine**
   - Hybrid Minetti-2002 uphill & empirical trail downhill Grade-Adjusted Pace (GAP) solver with fatigue drift, terrain multipliers, and per-segment pace locks.
   - Click-to-add aid stations with custom rest timers, inline Elapsed/Clock Cut-Off Time (COT) editing, live COT safety alerts, nutrition/gear checklists, and Open-Meteo route weather forecasts.
4. **Race-Day Exports & Yearly Season Arc**
   - Export a **`9:19.5` Mobile Lock-Screen Pace Card (PNG)**, printable/CSV roadbook, and **waypoint-enriched `.gpx`** for COROS, Garmin, Suunto, and Polar watches.
   - Plan a 12-month A/B/C season timeline with `localStorage` auto-save, portable `.trailarc.json` backups, and zero-backend `lz-string` crew share links.

---

## Project Documentation

- **[PLAN.md](./PLAN.md)** — Product & technical specification (v3): 6 modules, GPX & hybrid Minetti/GAP pacing math, data schemas, and 4-milestone roadmap.
- **[DESIGN.md](./DESIGN.md)** — `TrailArc Telemetry` design system synthesized from Google Stitch (`projects/5286960868787803495`), including Light/Dark color tokens, `Barlow Condensed` + `IBM Plex Sans` typography, component specs, and screen-to-module mapping.
- **[CONTRIBUTING.md](./CONTRIBUTING.md)** — Guidelines for code, pacing math, UI, and trail race catalog contributions.
- **[AGENTS.md](./AGENTS.md)** — Always-on engineering and design guidelines for coding agents.

---

## Tech Stack

- **Framework:** Svelte 5 (Runes) + Vite + TypeScript
- **Styling:** Tailwind CSS + `Barlow Condensed` / `IBM Plex Sans` + `Material Symbols Outlined`
- **Mapping:** MapLibre GL JS (2D OpenTopoMap + 3D AWS Terrarium DEM terrain)
- **Charts:** Apache ECharts
- **GPX & Persistence:** `@tmcw/togeojson`, Web Workers, `localStorage`, `.trailarc.json`, `lz-string`
- **Testing & Validation:** Node.js 22+ built-in test runner (`node --test`) + `scripts/validate-races.mjs`
- **Hosting:** Static GitHub Pages via GitHub Actions

---

## Local Development

**Prerequisites:** Node.js `22+` (required for `node --test` TypeScript support).

```bash
# 1. Clone the repository
git clone https://github.com/rizafu/TrailArc.git
cd TrailArc

# 2. Install dependencies
npm install

# 3. Optional: copy environment template (works out of the box without any API keys)
cp .env.example .env

# 4. Start the local dev server
npm run dev
```

### Useful Scripts

```bash
npm run check           # TypeScript & Svelte 5 diagnostics
npm test                # Run GPX, pacing, calendar & export unit tests (node --test)
npm run validate:races  # Validate public/data/races.json schema & GPX paths
npm run build           # Production static build in dist/
```

---

## Contributing & Race Data

Contributions are welcome across both **code/math/UI improvements** and **trail race data (`public/data/races.json`)**! Please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) and our [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) before opening a Pull Request.

- **Have a trail race or GPX update to share?** Open an issue with the [**Add or Update Trail Race**](https://github.com/rizafu/TrailArc/issues/new?template=add-or-update-race.yml) template or submit a PR editing `public/data/races.json`.
- **Found a bug?** Use the [**Bug Report**](https://github.com/rizafu/TrailArc/issues/new?template=bug_report.yml) template.

---

## Antigravity & Google Stitch Setup

Workspace customizations for AI-assisted UI/design workflows live under `.agents/`:
- **MCP Server:** [`.agents/mcp_config.json`](./.agents/mcp_config.json) connects to Google Stitch (`https://stitch.googleapis.com/mcp`) via `${STITCH_API_KEY}`.
- **Agent Skills:** [`.agents/skills.json`](./.agents/skills.json) and `.agents/plugins/stitch-{design,build,utilities}/` bundle Google Labs' Stitch Agent Skills.

To enable Stitch MCP, provide your `STITCH_API_KEY` via environment settings (never commit API keys to git). Contributors do **not** need a Stitch key to develop, test, or build TrailArc locally.

---

## Open Data & Attributions

- **Map & Terrain Data:** OpenStreetMap contributors, OpenTopoMap, MapLibre GL JS, and AWS Terrain Tiles (Terrarium DEM).
- **Weather Forecasts:** [Open-Meteo](https://open-meteo.com/) open-source weather API.
- **Race Routes:** Official GPX files remain the property of their respective race organizers and are linked with attribution via `gpxSourceUrl`.

---

## Support TrailArc

TrailArc is 100% free, ad-free, and open-source with `Rp 0/year` hosting on GitHub Pages. Community tips go directly toward the annual `trailarc.run` domain renewal (`~Rp 350.000/year`):

- **Indonesian Runners (QRIS / GoPay / OVO / DANA / VA):** [Trakteer (`trakteer.id/trailarc`)](https://trakteer.id/trailarc)
- **International Runners & Contributors:** [Ko-fi (`ko-fi.com/trailarc`)](https://ko-fi.com/trailarc)

Trail-themed micro-tiers: **1 Energy Gel (`Rp 25.000`)** · **1 Aid Station Drop Bag (`Rp 50.000`)** · **1 Race Bib (`Rp 100.000`)**.

---

## License

Released under the [MIT License](./LICENSE).