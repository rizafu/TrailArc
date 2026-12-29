# Contributing to TrailArc

Thank you for helping make **TrailArc (`trailarc.run`)** better for the trail and ultramarathon community!

Because TrailArc is a 100% static, client-side application, contributions fall into two tracks: **Code, UI & Pacing Engine** and **Trail Race Catalog (`races.json`)**.

Please also review our [Code of Conduct](./CODE_OF_CONDUCT.md) before participating.

---

## Prerequisites

- **Node.js `22+`** (required for `node --test` native TypeScript execution across `tests/` and `src/`).
- No backend server, database, or paid API keys are required to run TrailArc locally.

---

## Track 1: Code, UI & Pacing Engine

1. **Read the specs first:**
   - [`PLAN.md`](./PLAN.md) covers product modules, schemas, hybrid Minetti/GAP + Bassett altitude pacing math, and the `v0.5 / v0.6+` roadmap.
   - [`DESIGN.md`](./DESIGN.md) covers the design system (Light/Dark + OLED Race-Day tokens, `Barlow Condensed` + `IBM Plex Sans` + `IBM Plex Mono` typography, `tabular-nums`, flat tonal surfaces, and semantic COT colors).
2. **Discuss large changes first:** Open a GitHub Issue before building major new UI views or changing core GAP pacing formulas. Bug fixes, test coverage, and small UX improvements can go straight to a Pull Request.
3. **Keep math pure and testable:** Keep GPX/watch parsing, elevation smoothing, calibration, debrief, and GAP solver logic inside pure TypeScript modules under `src/lib/engine/` (without browser DOM or Svelte component imports) so they run cleanly under `node --test`.
4. **Handle missing data safely:** Render `—` for missing/null metrics—never `NaN`, `Infinity`, `N/A`, `0`, or `#DIV/0!`.
5. **Follow Svelte 5 conventions:** Use Svelte 5 runes (`$state`, `$derived`, `$effect`) rather than legacy Svelte 4 `$:` reactive statements.
6. **Run all checks before opening a PR:**
   ```bash
   npm run check
   npm test
   npm run validate:races
   npm run build
   npm run check:budget
   ```

---

## Track 2: Adding or Updating Trail Races (`public/data/races.json`)

TrailArc focuses exclusively on **trail running, skyraces, and ultramarathons** across **Indonesia**, **Asia Regional**, and **Asian UTMB World Series** events. Non-technical organizers or runners can also submit updates via the [**Add or Update Trail Race**](https://github.com/rizafu/TrailArc/issues/new?template=add-or-update-race.yml) issue template.

### Race Data Rules
1. **No `#DIV/0!` or placeholder strings in numeric fields:** Use `null` if an official distance, elevation gain, cut-off time (`overallCotMinutes`), fee, or ITRA score has not been announced yet.
2. **Status values:** Must be one of `"open"`, `"closed"`, `"done"`, `"rescheduled"`, `"canceled"`, or `"unclear"`.
3. **Multi-Source Metadata Policy (`races.json`):**
   - Many Indonesian and regional trail races do not run standalone websites. Race metadata may be sourced and cross-checked across:
     - **ITRA (`itra.run`)** — authoritative for `itraPoints`, `mtLevel`, `minItraScore`, certified distance/`+D`, and historical finisher/DNF counts (`itraUrl`).
     - **UTMB (`utmb.world`)** — authoritative for `utmbIndex` buckets (`20K`/`50K`/`100K`/`100M`) and UTMB World Series schedules (`utmbUrl`).
     - **Official Organizer Website / Official Instagram / Ticketing Portal** — authoritative for `registrationUrl`, `instagramUrl`, fees, status, flag-off times, and checkpoint COT tables.
     - **Community Calendars** (e.g., Indonesian trail community spreadsheets) — welcome for race discovery and cross-checking, but always verify values against ITRA, UTMB, or organizer channels before setting `"verificationStatus": "verified"` and `"lastVerifiedAt"`.
4. **GPX Copyright & Attribution Policy (`public/gpx/`):**
   - **Only commit official organizer GPX files** (or your own self-recorded tracks) into `public/gpx/`.
   - **Do not** scrape or re-host GPX files from third-party community sites without explicit permission.
   - Always include `"gpxSourceUrl"` pointing to the official organizer race/route page. If an organizer has not published a downloadable GPX, omit `"gpxUrl"` (or set it to `null`) and provide `"gpxSourceUrl"` so runners can view the official course map directly.

### Validate Your Edits
Before opening a PR that modifies `public/data/races.json`, run:

```bash
npm run validate:races
```

GitHub Actions automatically runs this validator along with `npm run check`, `npm test`, and `npm run build` on every Pull Request.
