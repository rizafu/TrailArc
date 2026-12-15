# TrailArc (`trailarc.run`) — Product & Technical Specification (v3)

> **Handoff Note for AI Coding & Design Agents (Google Stitch / Antigravity):**
> This document is the single source of truth for **TrailArc** (`trailarc.run`), a 100% static, client-side web application for trail and ultramarathon runners hosted on GitHub Pages. Pair this file with Stitch's `DESIGN.md` when implementing in Antigravity.

---

## 1. Product Vision & Scope

**TrailArc** helps trail and ultra runners plan both a **single mountain race** (elevation arc, aid-station rest strategy, cut-off margins) and a **full-year trail journey** (race discovery, difficulty & DNF comparison, recovery spacing).

- **100% Trail & Ultra Focus:** The race directory, metrics, and UI are dedicated exclusively to trail running, skyraces, and ultramarathons across **Indonesia** and **regional Asian UTMB World Series** events. (The GPX Pace Studio still accepts any `.gpx` file a runner drops in.)
- **Zero-Backend Static Architecture:** Hosted on **GitHub Pages** at `trailarc.run`. All GPX parsing, 3D mapping, pacing math, and race-day exports run locally in the browser.
- **User-Owned Data:** No login wall. Auto-saves to `localStorage`, exports/imports portable `.trailarc.json` plan files, generates zero-backend read-only crew links via `lz-string` URL hashes, and uses **Google Forms** + GitHub PRs for organizer/community race submissions.

---

## 2. Tech Stack & Architecture

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Framework & Build** | **Svelte 5 (Runes) + Vite + TypeScript** | Tiny compiled bundle, zero Virtual DOM; `$state` and `$derived` drive 60fps reactivity across Target Time sliders, map hover, charts, and race filters. |
| **Styling & Typography** | **Tailwind CSS** + **Barlow Condensed** / **IBM Plex Sans** | Clean, high-contrast telemetry aesthetic with tabular numerals for mobile pace tables and lock-screen cards. |
| **2D / 3D Mapping** | **MapLibre GL JS** | Single WebGL canvas supporting both flat 2D topo maps and 3D terrain mesh via one-click `map.setTerrain()` + camera pitch toggle. |
| **Elevation & Pace Chart** | **Apache ECharts** (or **uPlot**) | Renders 2,000+ GPX points smoothly with dual Y-axes (elevation area + stepped target pace line), night-section shading, clickable waypoints, and hover-sync to MapLibre. |
| **GPX & Pacing Engine** | **Client-Side TypeScript** (`@tmcw/togeojson` + Web Worker + `node --test`) | Resamples GPX tracks, smooths elevation, auto-extracts `<wpt>` aid stations, and runs the hybrid Minetti/GAP + COT solver off the main thread. |
| **Persistence & Sharing** | `localStorage` + `.trailarc.json` export/import + `lz-string` URL hash | Offline-friendly personal workspace with portable backups and one-tap WhatsApp crew links. |
| **Client-Side External APIs** | **Open-Meteo** (route weather) + **AWS Terrarium / MapTiler DEM** | Free, CORS-enabled endpoints requiring no secret server keys. |
| **Hosting & Intake** | **GitHub Pages** (`trailarc.run`) + **GitHub Actions** + **Google Forms** | Zero server cost; GitHub Actions validates `races.json`, runs math tests, and auto-deploys static builds. |

---

## 3. Master Feature List (6 Modules)

### Module 1: Trail Race Calendar & Finder
- **[MVP] Streamlined Chronological Race Card Feed:** Clean, scannable race list grouped chronologically with `H-X` countdowns, category pills (`15K`–`100M`), `+D`, `Effort-KM`, `ITRA` / `UTMB Index` badges, and granular status pills (`open`, `closed`, `done`, `rescheduled`, `canceled`, `unclear`) with safe null handling (`—`, never `#DIV/0!`). *(Intentionally omits separate calendar table and pin-map views to keep race discovery fast and mobile-friendly.)*
- **[MVP] Auto-Computed Trail Difficulty & Value Metrics:** Computed automatically per category and surfaced on race cards and inside the Event Detail drawer:
  - **Effort-KM:** `distanceKm + elevationGainM / 100`
  - **COT Tightness (Effort per Hour):** `effortKm / (overallCotMinutes / 60)`
  - **Vertical Density (m/km):** `elevationGainM / distanceKm`
  - **Value-for-Money (`Fee / Effort-KM`):** `fee / effortKm` (supports multi-currency: `IDR`, `THB`, `MYR`, `JPY`, `HKD`, `USD`).
- **[MVP] Multi-Axis Filters & Collapsible Mobile Filter Bar:** Search by race name/mountain/city; filter by Region (`Indonesia`, `Asia UTMB`), Province, Distance/UTMB bucket (`20K`, `50K`, `100K`, `100M`), ITRA points (`0–6`), Mt. Level (`0–12`), relative time (`Next 30 days`, `Next 3 months`), and horizontal month scrubber with counts. On mobile (`< sm`), secondary filters collapse behind an inline `Filters` toggle so race cards stay above the fold.
- **[MVP] "Am I Ready?" Personal Readiness Filter:** Optional local profile where the runner enters their **ITRA Performance Index** (or Road PR / comfortable Effort-KM/hr). Every race category displays a readiness indicator (Green: within range, Yellow: stretch goal, Red: high DNF / tight COT risk) and seeds initial pace estimates.
- **[MVP] Event Detail & Reality Check Drawer:** Registration status, official link, fee, `COT Tightness`, `Vertical Density`, `Fee / Effort-KM`, historical finisher/DNF stats (`% DNF`, `#Finisher`, `#DNF`, `Min ITRA Score`), official COT table, `gpxSourceUrl` attribution, `.ics` export, and a **"Plan This Race"** button.
- **[V2] One-Click `.ics` / Google Calendar Export:** Export race flag-off and registration reminders.
- **[V2] Organizer & Community Submission:** Link to a Google Form + GitHub PR workflow for submitting new trail races, official GPX files, or updated COTs.

### Module 2: GPX Route & 2D/3D Course Visualizer
- **[MVP] GPX Upload + Built-In Demo Mode:** Drag-and-drop `.gpx` upload plus curated demo routes (1 steep skyrace + 1 mountain 50K+ ultra) for zero-login exploration.
- **[MVP] Automatic `<wpt>` Water/Aid Station Extraction:** Automatically parses embedded GPX `<wpt>` tags (`WS`, `AS`, `CP`, `Drop Bag`) to pre-populate the aid-station table on upload.
- **[MVP] 2D / 3D Switchable MapLibre Canvas:** Flat 2D topographic view with a one-click **2D ↔ 3D** toggle (`setTerrain` + camera pitch), start/finish pins, and gradient-colored track overlay.
- **[MVP] Synced Elevation & Pace Chart:** Scrubbing along the elevation chart moves a live cursor on the map displaying exact altitude, cumulative distance, and local grade (`%`).
- **[MVP] Auto-Detected Course Segments:** Splits the route into climbs, descents, and flats (or aid-station legs) with distance, `D+`, `D-`, and average grade.
- **[V2] DEM Elevation Correction:** Optional repair for noisy or missing GPS altitude data.
- **[V2] Course Reversal & 3D Flythrough:** Reverse track direction or animate a 3D camera sweep along the ridge.

### Module 3: Grade-Adjusted Pace (GAP) & Aid-Station Engine
- **[MVP] Target Finish Time Slider:** Drag slider (or enter goal time / base flat pace) to compute grade-adjusted pace (GAP) across all segments in `< 5ms`.
- **[MVP] Click-to-Add Aid Stations & Rest Timers:** Click directly on the elevation chart or map to add/edit checkpoints (`water`, `aid`, `drop_bag`, `crew`) with planned stop durations; downstream ETAs and total finish time update live.
- **[MVP] Cut-Off Time (COT) Margin Alerts:** Evaluates `COT - ETD` (departure time) per checkpoint with color-coded safety alerts (Green ≥ 20m, Yellow 0–20m, Red missed).
- **[MVP] Fatigue Drift / Split Strategy:** Adjust positive split (ultra fatigue drift), even effort, or negative split without distorting target finish time.
- **[MVP] Per-Segment Manual Override:** Lock target pace/time or set terrain difficulty (`1.00` Road/Gravel, `1.15` Runnable Singletrack, `1.30–1.40` Technical Rock/Mud/Scree) for any leg, auto-rebalancing remaining unlocked segments.
- **[V2] Flag-Off Time & Night-Section Detection:** Shades night hours on the chart using sunrise/sunset calculations to highlight headlamp legs and slower night pacing.

### Module 4: Logistics — Weather, Nutrition & Gear
- **[V2] Dynamic Route Weather (Open-Meteo):** Forecasts temperature, rain, and wind matched to projected arrival hour at each section (within 7 days of race day).
- **[V2] Per-Leg Nutrition & Hydration Targets:** Calculates required gels (`g carbs/hr`) and soft flasks (`ml/hr`) to carry out of each aid station.
- **[V2] Drop-Bag & Mandatory Gear Notes:** Attach checkpoint gear reminders (e.g., *pick up poles, dry socks, and headlamp at KM 50*).

### Module 5: Race-Day Exports & Sharing
- **[MVP] Exportable Pace Roadbook (Print/PDF & CSV):** Leg-by-leg split sheet with distance, `D+`, target pace, ETA, ETD, rest time, and COT margin.
- **[MVP] Phone Lock-Screen Pace Card (PNG):** High-contrast mobile wallpaper (9:19.5) showing checkpoint ETAs, rest stops, and COT margins with subtle `trailarc.run` branding.
- **[MVP] Waypoint-Enriched GPX Export:** Injects custom `<wpt>` aid stations into a downloadable `.gpx` compatible with COROS, Garmin, Suunto, and Polar watches.
- **[V2] Zero-Backend Crew Share Link:** Compresses active `PacePlan` JSON into the URL hash via `lz-string` for one-tap read-only crew viewing.
- **[V2] Portable JSON Save / Import:** Download and reload `*.trailarc.json` files across devices.

### Module 6: Personal Yearly Season Planner
- **[V2] Auto-Save Local Workspace:** Automatically persists bookmarked races, ITRA profile, and active plans in `localStorage`.
- **[V2] 12-Month Season Timeline:** Plots bookmarked A/B/C target races across the year to visualize recovery gaps, cumulative yearly Effort-KM, and total registration budget.

---

## 4. Pacing Math & Solver Algorithm

1. **GPX Preprocessing (Web Worker):**
   - Resample trackpoints into uniform `100 m` horizontal intervals using the Haversine formula.
   - Smooth elevation with a `200 m` centered moving average.
   - Compute fractional grade `g_i = (e_i - e_{i-1}) / distMeters`, clamped to `[-0.45, 0.45]`.
2. **Hybrid Grade-Adjusted Pace (GAP) Multiplier:**
   - **Uphill (`g >= 0`, Minetti 2002 normalized by flat cost `3.6`):**
     `M_grade(g) = (155.4*g^5 - 30.4*g^4 - 43.3*g^3 + 46.3*g^2 + 19.5*g + 3.6) / 3.6`
   - **Downhill (`g < 0`, empirical trail braking curve):**
     `M_grade(g) = 0.88 + 14.8 * (g + 0.09)^2` (fastest at `-9%`, slows down steeply on quad-braking descents).
3. **Fatigue Drift & Single-Pass Solver:**
   - `M_fatigue(d_i) = 1 + fatigueDrift * (d_i / D_total - 0.5)`
   - Exclude total aid-station rest (`sum(restSecAfter)`) and manually locked segments (`sum(lockedSec)`) from `targetTotalSec` to obtain `unlockedMovingSec`.
   - Compute `D_eff = sum(distMeters * M_grade * terrainMult * M_fatigue)` across unlocked segments.
   - `basePaceSecPerMeter = unlockedMovingSec / D_eff`.
   - Compute each segment's time, cumulative `arrivalSec` (ETA), `departureSec` (ETD = ETA + rest), and `cotMarginSec = cotSec - departureSec`.

---

## 5. Data Schemas

### A. Static Trail Catalog (`public/data/races.json`)
> **Metadata vs. GPX Sourcing Rule:**
> - **Race Metadata** (`distanceKm`, `elevationGainM`, `mtLevel`, `itraPoints`, `utmbIndex`, `prevYearStats`, `fee`, `status`, dates) may be compiled and cross-checked across **ITRA (`itra.run`)**, **UTMB (`utmb.world`)**, **official organizer websites / Instagram accounts**, and community calendars (with `"verificationStatus"` and `"lastVerifiedAt"` tracking provenance).
> - **GPX Files:** Host only official organizer GPX files (with `gpxSourceUrl` attribution) or author-owned demo tracks in `public/gpx/`. For races without an official public GPX, omit `gpxUrl` (or set `null`) and link out cleanly via `gpxSourceUrl`.

```json
{
  "id": "rinjani100-2026",
  "name": "Rinjani100",
  "region": "indonesia",
  "status": "done",
  "startDate": "2026-05-02",
  "endDate": "2026-05-03",
  "location": "Sembalun, Lombok",
  "province": "Nusa Tenggara Barat",
  "coords": [-8.3686, 116.5269],
  "currency": "IDR",
  "registrationUrl": "https://rinjani100.com",
  "instagramUrl": "https://www.instagram.com/rinjani100",
  "itraUrl": "https://itra.run/Races/RaceDetails/...",
  "utmbUrl": "https://utmb.world/utmb-index/races/...",
  "verificationStatus": "verified",
  "lastVerifiedAt": "2026-12-14",
  "verificationNote": "Cross-checked with official organizer site, ITRA, and UTMB Index.",
  "categories": [
    {
      "id": "rinjani100-2026-36k",
      "label": "36K",
      "distanceKm": 36.0,
      "elevationGainM": 3000,
      "flagOffTime": "06:00",
      "overallCotMinutes": 900,
      "mtLevel": 11,
      "itraPoints": 2,
      "utmbIndex": "50K",
      "fee": 1200000,
      "minItraScore": 220,
      "prevYearStats": { "year": 2025, "finishers": 440, "dnf": 97 },
      "gpxUrl": "/gpx/rinjani100-2026-36k.gpx",
      "gpxSourceUrl": "https://rinjani100.com/categories/36k",
      "officialWaypoints": [
        { "name": "WS 1 Pos 2", "km": 11.5, "type": "water", "cotMin": 270, "defaultRestSec": 180 },
        { "name": "AS 2 Pelawangan", "km": 18.0, "type": "aid", "cotMin": 480, "defaultRestSec": 300 }
      ]
    }
  ]
}
```

### B. Portable User Plan & Season Backup (`*.trailarc.json`)
```json
{
  "version": 2,
  "runnerProfile": { "itraIndex": 420, "comfortEffortPerHr": 5.2 },
  "activePlan": {
    "raceId": "rinjani100-2026",
    "categoryId": "rinjani100-2026-36k",
    "planName": "Rinjani 36K Sub-9h",
    "startTimeISO": "2026-05-02T06:00:00+08:00",
    "targetTotalSec": 32400,
    "fatigueDrift": 0.08,
    "nutritionTargets": { "carbsPerHr": 65, "fluidsMlPerHr": 550 },
    "waypoints": [
      { "id": "wp-1", "name": "WS 1 Pos 2", "km": 11.5, "type": "water", "restSec": 180, "cotMin": 270, "note": "Refill 2x500ml" }
    ],
    "segmentOverrides": [
      { "fromKm": 14.0, "toKm": 18.0, "terrainMult": 1.35, "lockedPaceSecPerKm": null }
    ]
  },
  "seasonRaces": [
    { "raceId": "rinjani100-2026", "categoryId": "rinjani100-2026-36k", "priority": "A" },
    { "raceId": "slu-2026", "categoryId": "slu-2026-50k", "priority": "A" }
  ]
}
```

---

## 6. 4-Milestone Build Roadmap & Deployment

1. **Milestone 1 — Core GPX & Pacing Engine:** Scaffold Vite + Svelte 5 + TypeScript + Tailwind CSS; implement GPX parser with automatic `<wpt>` extraction, 100m resampler, elevation smoother, `gradeMultiplier()`, `solvePaceStrategy()`, and derived trail metrics (`effortKm`, `effortPerHr`, `verticalDensity`) with full unit tests (`node --test`).
2. **Milestone 2 — 2D/3D Map & Pace Studio:** Build MapLibre GL JS 2D/3D toggle canvas, synced ECharts elevation + stepped pace chart, click-to-add aid stations, rest timers, COT alerts, and per-segment overrides.
3. **Milestone 3 — Trail Race Calendar & Finder:** Build `races.json` directory with the streamlined chronological Card Feed, multi-axis filters + collapsible mobile filter bar, horizontal month scrubber, "Am I Ready?" readiness filter, Event Detail & Reality Check drawer, and "Plan This Race" pre-loader.
4. **Milestone 4 — Race-Day Exports, V2 Logistics & `trailarc.run` Deploy:** Add lock-screen PNG card generator, print/CSV roadbook, waypoint-enriched GPX export, portable JSON + `lz-string` crew links, 12-month season timeline, Open-Meteo route weather, and GitHub Actions CI/CD deploying to `https://trailarc.run`.
