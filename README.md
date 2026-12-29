![TrailArc — Open-Source Trail & Ultra Planner](./public/brand/trailarc-banner.jpg)

# TrailArc (`trailarc.run`)

**Plan your mountain course, race it offline, and debrief every split.**

TrailArc is a free, open-source, **100% static & offline-capable PWA** built for trail and ultramarathon runners across **Indonesia**, **Asia Regional**, and **Asian UTMB World Series** events. Everything—from 2D/3D GPX/`.FIT` parsing and Grade-Adjusted Pace (GAP) solving to Race-Day Companion mode, post-race debriefs, and watch/print exports—runs locally in your browser with **zero backend servers, zero login walls, and zero ads**.

- **Live App:** [https://trailarc.run](https://trailarc.run) *(Installable PWA · English & Bahasa Indonesia)*
- **Repository:** [https://github.com/rizafu/TrailArc](https://github.com/rizafu/TrailArc)
- **Version:** `v4.0` · **License:** [MIT](./LICENSE)

---

## Key Features (Live in `v4.0`)

### 1. Trail Race Calendar & Readiness Finder (`/calendar`, `/race/:id`)
- **Curated Asia & Indonesia Catalog (`80+` races · `250+` categories · `120+` official GPX-linked routes):** Covers **Indonesia**, **Asian UTMB World Series**, and **Asia Regional** flagship events with real GPX elevation sparklines, `H-X` countdowns, `+D`, `ITRA` (`0–6` pts), `MT Level`, and `UTMB Index` badges.
- **Auto-Computed Trail Difficulty & Reality Check:** Effort-KM (`km + D+/100`), COT Tightness (`Effort-KM/hr`), Vertical Density (`m/km`), historical finisher/DNF%, multi-currency entry fees, and **Similar Courses (`Jalur Serupa`)** recommendations.
- **"Am I Ready?" Personal Readiness & Calibration:** Enter your ITRA Performance Index or Road PR (10K / HM / Marathon) to evaluate readiness across races and seed realistic target times—or calibrate your **Personal Grade & VAM Curve** from past trail recordings.

### 2. GPX / Watch Pace Studio & 2D/3D Visualizer (`/studio`)
- **Multi-Format Watch & Route Intake:** Load any catalog race or drop `.gpx`, `.fit`, `.tcx`, `.gz`, or `.zip` exports (Garmin, COROS, Strava, Suunto, Polar). Runs in a Web Worker with 100 m resampling, 200 m elevation smoothing, automatic `<wpt>` extraction, multi-pass out-and-back handling, and recorded activity telemetry (Moving vs. Elapsed, Actual GAP, Climb VAM, Descent `m/hr`).
- **2D / 3D MapLibre Canvas:** Free **TOPO / Satellite / Hybrid** layers with 3D AWS Terrarium DEM terrain, **3D Terrain Flythrough**, 5 km/10 km track markers, peak pin, scale bar, and live CP pointer sync.
- **Grade-Adjusted Pace (GAP), Altitude & COT Engine:** Hybrid Minetti (2002) uphill + empirical trail downhill braking + **Bassett (1999) altitude hypoxia slowdown (`> 1,500 m`)**, fatigue drift, per-segment terrain multipliers, and locked-pace overrides.
- **Terrain & Chart Telemetry:** Slope-colored ECharts elevation & stepped-pace graph with **Chart Leg Stepper**, **Mobile Fullscreen Auto-Landscape mode**, 7-bucket grade distribution, Top 5 Hardest Climbs (`T1`–`T5`), and inline Elapsed/Clock Cut-Off Time (COT) safety alerts (`Safe` / `Tight` / `Missed`).
- **Fueling & Route Weather:** Carbs (`g/hr`), fluids (`ml/hr`), sodium (`mg/hr` + SaltStick caps), solid food ratio, climate presets auto-hinted from **Open-Meteo** forecasts, and hour-by-hour intake cadence.

### 3. Side-by-Side Race & GPX Comparator (`/compare`)
- Compare any two catalog races or uploaded GPX routes side by side across distance, `+D`, Effort-KM, steepness distribution, COT tightness, and overlaid elevation profiles.

### 4. Offline Race-Day Companion (`/race-day`) & Post-Race Debrief (`/debrief`)
- **Offline Race-Day Companion Mode:** Battery-friendly OLED dark interface with live elapsed clock, next checkpoint countdown, one-tap CP check-in + rest timer, ahead/behind plan delta, corridor map tile caching, and offline GPS track snapping—works offline via Service Worker (`sw.js`).
- **Post-Race Plan vs. Actual Debrief:** Upload your recorded `.fit`/`.gpx`/`.tcx` against a saved plan to inspect per-leg time deltas, planned vs. actual rest time, ECharts delta curve, VAM fade, and deterministic rule-based pacing insights.

### 5. Export Studio & 12-Month Season Arc (`/season`)
- **Race-Day Exports:**
  - **`9:19.5` OLED Mobile Lock-Screen Pace Card (PNG)**
  - **True-mm Printable A6 Vest Card**, **Pace Wristband**, and **A4 Roadbook** (with embedded elevation/altitude SVG)
  - **Watch-Safe `.gpx`** (`≤15`-char Up-Ahead names + ETA/Rest/COT/Carry metadata for COROS, Garmin, Suunto, and Polar) & CSV splits
- **Zero-Backend Sharing & Backups:** Auto-saved GPX plans hub + IndexedDB GPX cache, portable `.trailarc.json` backups, one-tap WhatsApp crew share, and compressed `lz-string` URL links (`#plan=`, `#crew=`, `#season=`).
- **12-Month Season Arc:** Plan A/B/C priority races across the year with recovery spacing, readiness badges, and shareable `#season=` links.

---

## Roadmap (`v4.1+`)

See [`PLAN.md`](./PLAN.md#7-prioritized-evolution-roadmap-post-benchmark-v31--v40) for full specs. Upcoming zero-backend ultra logistics include:
- **v4.1 (Up Next):** Solar Night-Section & Headlamp ON/OFF overlay, Dry-Stretch & Minimum Water-Carry Analyzer, A/B/C Goal Scenario Card, and Crew Handoff / Drop-Bag Planner.
- **v4.2+ (Backlog):** Checkpoint Temperature Profile via altitude lapse rate (`−6.5°C / 1,000 m`), Live Projected Finish & COT risk in `/race-day`, Mandatory Gear & Pack Weight checklist, `.ics` reminders, Course Reversal, DEM Elevation Correction, and 3D Flythrough WebM export.

---

## Project Documentation

- **[PLAN.md](./PLAN.md)** — Product & technical specification: pacing math (Minetti/GAP + Bassett altitude), data schemas, and `v3.1 → v4.1+` roadmap.
- **[DESIGN.md](./DESIGN.md)** — Design system tokens, `Barlow Condensed` + `IBM Plex Sans` + `IBM Plex Mono` typography, Light/Dark & OLED telemetry rules.
- **[CONTRIBUTING.md](./CONTRIBUTING.md)** — Guidelines for code, pacing engine, UI, and trail race catalog (`public/data/races.json`) contributions.
- **[SECURITY.md](./SECURITY.md)** — Static architecture security notes and private vulnerability reporting.
- **[AGENTS.md](./AGENTS.md)** — Engineering and design guardrails for AI coding agents.

---

## Tech Stack

- **Framework:** Svelte 5 (Runes) + Vite + TypeScript + Tailwind CSS
- **Mapping:** MapLibre GL JS (OpenTopoMap, Satellite, Hybrid + 3D AWS Terrarium DEM)
- **Charts & OG Cards:** Apache ECharts + `@resvg/resvg-js` (build-time per-race OG cards)
- **File Parsing & Persistence:** `@tmcw/togeojson`, custom `.fit`/`.tcx`/`.gz`/`.zip` Web Worker parser, `IndexedDB`, `localStorage`, `.trailarc.json`, `lz-string`
- **PWA & Localization:** Service Worker (`public/sw.js`), Web App Manifest, English & Bahasa Indonesia (`EN` / `ID`)
- **Testing & Automation:** Node.js 22+ built-in test runner (`node --test`), race catalog validator, bundle size budget gate, and weekly GitHub Actions race data sync
- **Hosting & Analytics:** Static GitHub Pages (`trailarc.run`) + cookie-free Cloudflare Web Analytics

---

## Local Development

**Prerequisites:** Node.js `22+` (required for `node --test` native TypeScript execution).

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
npm run check               # TypeScript & Svelte 5 diagnostics
npm test                    # Run all unit tests (tests/**/*.test.ts & src/**/*.test.ts)
npm run validate:races      # Validate public/data/races.json schema & GPX paths
npm run audit:races         # Audit catalog completeness & GPX coverage
npm run build:gpx-profiles  # Rebuild cached elevation sparklines from public/gpx/
npm run slim:gpx            # Slim oversized GPX tracks for fast client loading
npm run build               # Production build + static clean routes + per-race OG cards
npm run check:budget        # Enforce JS/CSS/asset bundle size budget
```

---

## Contributing & Race Data

Contributions are welcome across both **code/math/UI improvements** and **trail race data (`public/data/races.json`)**! Please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) before opening a Pull Request.

- **Add or update a trail race / GPX:** Open an issue with the [**Add or Update Trail Race**](https://github.com/rizafu/TrailArc/issues/new?template=add-or-update-race.yml) template or submit a PR editing `public/data/races.json`.
- **Report a bug or request a feature:** Use the [**Bug Report**](https://github.com/rizafu/TrailArc/issues/new?template=bug_report.yml) or [**Feature Request**](https://github.com/rizafu/TrailArc/issues/new?template=feature_request.yml) template.

---

## Open Data & Attributions

- **Map & Terrain Data:** OpenStreetMap contributors, OpenTopoMap, Esri World Imagery, MapLibre GL JS, and AWS Terrain Tiles (Terrarium DEM).
- **Weather Forecasts:** [Open-Meteo](https://open-meteo.com/) open-source weather API.
- **Race Routes & Metadata:** Official GPX files remain the property of their respective race organizers and are attributed via `gpxSourceUrl`; race metadata is cross-checked against ITRA (`itra.run`), UTMB (`utmb.world`), and official organizer channels.

---

## Support TrailArc

TrailArc is 100% free, ad-free, and open-source with `Rp 0/year` static hosting on GitHub Pages. Optional community tips help cover the annual `trailarc.run` domain renewal:

- **Indonesian Runners (QRIS / GoPay / OVO / DANA / VA):** [Trakteer (`trakteer.id/trailarc`)](https://trakteer.id/trailarc)
- **International Runners & Contributors:** [Ko-fi (`ko-fi.com/trailarc`)](https://ko-fi.com/trailarc)

---

## License

Released under the [MIT License](./LICENSE).