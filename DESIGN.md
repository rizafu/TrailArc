# Design System: TrailArc Telemetry

**Project Title:** TrailArc Ultramarathon Race Planner (`trailarc.run`)
**Stitch Project ID:** `projects/5286960868787803495`
**Stitch Design System Asset:** `assets/canvas_node_node_7332592761140330205` (`TrailArc - Design System`)
**Paired Specification:** `PLAN.md` (v3 — Svelte 5 + Vite + TypeScript + Tailwind CSS + MapLibre GL JS + Apache ECharts)

---

## 1. Visual Theme & Atmosphere

**TrailArc Telemetry** is a disciplined, high-contrast athletic telemetry interface engineered for trail runners and ultramarathoners across Indonesia and regional Asian UTMB World Series events. Drawing visual cues from GPS sports watches (COROS, Suunto), topographic survey sheets, and alpine timing boards, the interface is **utilitarian, calm under pressure, dense without clutter, and uncompromisingly legible**.

- **Daytime Analytical Precision (Light Mode Default):** Desktop workspaces sit on cool alpine-tinted mist (`#FAF8FF`) and crisp white card surfaces (`#FFFFFF`), anchored by deep charcoal telemetry ink (`#0F172A` / `#131B2E`) and confident Forest Emerald (`#15803D`) accents. Hairline sage-slate dividers (`#BECABC`) separate high-density data matrices cleanly without heavy shadows or visual noise.
- **Nocturnal & Race-Morning Clarity (Dark Mode & Lock-Screen):** Every desktop workspace supports an instant Light/Dark toggle in the sticky header, shifting into deep midnight-slate layers (`#060E20` to `#2D3449`) with luminous Mint-Emerald accents (`#79DB8D`) and pale ice-slate ink (`#DAE2FD`) to prevent OLED halation during pre-dawn briefings or headlamp race mornings. The `9:19.5` Mobile Lock-Screen Pace Card is permanently rendered on the deepest midnight canvas (`#060E20`) for instant outdoor scan speed.
- **Zero Decorative Fluff:** No decorative gradients, no card glassmorphism (only the fixed mobile bottom nav uses a subtle `/95 backdrop-blur`), and no bouncing animations. Every color shift, badge, and rule exists to communicate race difficulty (`Effort-KM`, `+D`), personal readiness, or cut-off time (`COT`) safety margins.

---

## 2. Color Palette & Roles

### Brand & Core Identity Anchors
- **Forest Emerald (`#15803D`):** Signature brand accent and light-mode primary container. Drives primary calls to action (*Plan This Race*, *Save `.trailarc.json`*, *Export*), active filter chips, GPX track highlights, and safe Cut-Off Time (`COT >= 20m`) or green readiness confirmations.
- **Deep Pine Green (`#00652C`):** High-contrast light-mode primary action and hover state (`light-primary`), ensuring crisp accessibility against pure white text (`#FFFFFF`).
- **Luminous Alpine Mint (`#79DB8D`):** Dark-mode primary accent (`dark-primary`) and inverse primary highlight. Cuts cleanly across midnight slate surfaces for active controls, primary buttons (paired with deep evergreen ink `#003916`), and safe race margins.
- **Charcoal Telemetry Ink (`#0F172A`):** Primary high-contrast ink for condensed metrics, display numbers, and table values in light mode.

### Semantic Status & Alert Palette (Strictly Functional)
- **Safe / Ready — Forest Emerald (`#15803D` light / `#79DB8D` dark) on Soft Meadow Wash (`#C4EDC6` light / `#2E5134` dark):** Indicates safe cut-off margins (`>= 20 min`), comfortable personal readiness (within runner's ITRA / Effort-KM/hr band), and `open` race registration.
- **Caution / Tight COT / Stretch — Burnished Ochre (`#904D00` light / `#FFB77D` dark) on Warm Apricot Wash (`#FFDCC3` light / `#6E3900` dark):** Reserved strictly for tight cut-off margins (`0–20 min`), stretch readiness goals, or `rescheduled` / `unclear` event statuses. *(In charts and map grade overlays, vivid Trail Amber `#D97706` marks sustained moderate-steep climbs.)*
- **Danger / Missed COT / High DNF Risk — Signal Crimson (`#BF0715` / `#BA1A1A` light / `#FFB4AB` dark) on Pale Rose Wash (`#FFDAD6` light / `#93000B` dark):** Reserved strictly for missed cut-off times (`COT < 0m`), high DNF-risk readiness warnings, and `canceled` races.
- **Priority / Accent Tertiary — Alpine Berry (`#97344A` / `#B64C62` light / `#FFB2BD` dark):** Secondary accent for special priority markers (e.g., A-race badges or featured emphasis without colliding with red error states).

### Light Mode Surface & Structural Tokens
| Semantic Role | Descriptive Name | Hex | Usage |
| :--- | :--- | :--- | :--- |
| `light-background` / `light-surface` | Cool Alabaster Mist | `#FAF8FF` | Primary desktop & mobile page canvas |
| `light-surface-container-lowest` | Pure Chalk White | `#FFFFFF` | Elevated race cards, split tables, sticky header, modals, print card faces |
| `light-surface-container-low` | Pale Glacier Slate | `#F2F3FF` | Secondary workspace panels, filter trays, table header rows, subtle hover fills |
| `light-surface-container` | Soft Periwinkle Slate | `#EAEDFF` | Segmented control tracks, nested sub-panels, grouped metric wells |
| `light-surface-container-high` | Cool Slate Wash | `#E2E7FF` | Active subtle states, highlighted table bands |
| `light-surface-container-highest` | Muted Ice Indigo | `#DAE2FD` | Emphasized container states, secondary badges |
| `light-on-surface` / `light-on-background` | Deep Midnight Ink | `#131B2E` | Primary body copy, race titles, table cells |
| `light-on-surface-variant` | Muted Pine Slate | `#3F493F` | Secondary metadata, axis ticks, column labels, helper copy |
| `light-outline` | Lichen Gray | `#6F7A6E` | Focused input strokes, strong rule dividers |
| `light-outline-variant` | Hairline Sage Border | `#BECABC` | Default `1px` borders on cards, headers, tables, and buttons |
| `light-surface-variant` | Pale Sage Tint | `#DAE6D7` | Subtle tinted chips and neutral pills |
| `light-secondary` / `light-secondary-container` | Moss Slate / Soft Meadow | `#436648` / `#C4EDC6` | Secondary active tags, distance/UTMB pills (`#496D4D` text) |
| `light-inverse-surface` / `light-inverse-on-surface` | Night Slate / Pale Mist | `#283044` / `#EEF0FF` | Dark tooltips and high-contrast floating callouts |

### Dark Mode Surface & Structural Tokens
| Semantic Role | Descriptive Name | Hex | Usage |
| :--- | :--- | :--- | :--- |
| `dark-surface-container-lowest` | Abyssal Midnight Navy | `#060E20` | Mobile Lock-Screen Pace Card canvas, sticky dark header, recessed wells |
| `dark-background` / `dark-surface` | Deep Alpine Night | `#0B1326` | Primary dark-mode desktop canvas |
| `dark-surface-container-low` | Slate Shadow | `#131B2E` | Elevated dark cards, race panels, sticky strategy sidebar |
| `dark-surface-container` | Midnight Steel | `#171F33` | Nested sub-panels, active segmented tracks, table headers |
| `dark-surface-container-high` | Dusk Slate | `#222A3D` | Active segmented buttons, hover rows, interactive inputs |
| `dark-surface-container-highest` | Stormy Slate | `#2D3449` | Highlighted table cells, elevated dark chips |
| `dark-on-surface` / `dark-on-background` | Pale Ice Ink | `#DAE2FD` | Primary high-contrast text and telemetry figures in dark mode |
| `dark-on-surface-variant` | Soft Sage Mist | `#BECABC` | Secondary labels, muted metadata, timestamps |
| `dark-outline` | Steel Lichen | `#889487` | Focused strokes and high-visibility dividers |
| `dark-outline-variant` | Dark Pine Hairline | `#3F493F` | Default `1px` borders on dark cards, headers, and tables |
| `dark-secondary` / `dark-secondary-container` | Soft Sage / Deep Moss | `#A9D0AB` / `#2E5134` | Secondary pills and badges (`#9BC29D` text) |

---

## 3. Typography Rules

TrailArc relies on a strict dual-font telemetry pairing plus **Material Symbols Outlined** for crisp technical iconography (`20px` default, `16px–18px` inline in badges/buttons):

1. **Telemetry & Numerical Font — `Barlow Condensed` (Weights `600` SemiBold & `700` Bold):**
   - Exclusively used for numerical telemetry, KPIs, race countdowns (`H-14`), distances (`36.0 km`), elevation gains (`+3,000 m`), Effort-KM, Effort/hr, target finish times (`08:45:00`), ETAs/ETDs, COT margins (`+34m`), and hero race titles on the Lock-Screen and Print cards.
   - **Mandatory Rule:** Every `Barlow Condensed` element MUST apply `font-variant-numeric: tabular-nums` (`tabular-nums`) so vertical columns of splits, paces, and countdowns align with mechanical watch precision.
2. **UI & Analytical Copy Font — `IBM Plex Sans` (Weights `400` Regular, `500` Medium, `600` SemiBold):**
   - Used for all navigation items, race names, locations, filter chips, form inputs, table headers, checkpoint notes, and gear reminders.

### Type Scale
| Token | Font Family | Size | Weight | Line Height | Tracking | Functional Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `display-lg` | `Barlow Condensed` | `48px` (`32px` mobile) | `700` | `52px` (`36px` mobile) | `-0.5px` (`-0.25px`) | Hero target finish time, lock-screen clock/headline |
| `display-md` | `Barlow Condensed` | `36px` (`28px` mobile) | `700` | `40px` (`32px` mobile) | `-0.25px` (`-0.2px`) | Page KPIs, race banner distance/effort callouts |
| `metric-lg` | `Barlow Condensed` | `28px` | `600` | `32px` | `0px` | Primary card stats, summary tiles, season totals |
| `metric-md` | `Barlow Condensed` | `20px` | `600` | `24px` | `0px` | Pace readouts (`6:42 /km`), leg ETA/ETD, elevation deltas |
| `metric-sm` | `Barlow Condensed` | `16px` | `600` | `20px` | `+0.25px` | Dense table numbers, countdown pills (`H-14`), compact splits |
| `headline-lg` | `IBM Plex Sans` | `24px` | `600` | `30px` | `-0.2px` | Main page titles (*Trail Race Calendar*, *2026 Season Arc*) |
| `headline-md` | `IBM Plex Sans` | `20px` | `600` | `26px` | `-0.1px` | Active race header (*Rinjani100 — 36K*), drawer titles |
| `title-md` | `IBM Plex Sans` | `16px` | `600` | `22px` | `0px` | Card headers, section titles (*Pace Strategy Panel*, *Aid-Station Splits*) |
| `body-md` | `IBM Plex Sans` | `14px` | `400` | `20px` | `0px` | Standard prose, table text, gear/drop-bag cues |
| `body-sm` | `IBM Plex Sans` | `12px` | `400` | `16px` | `+0.1px` | Subtitles, route attributions, secondary metadata |
| `label-lg` | `IBM Plex Sans` | `14px` | `500` | `20px` | `+0.1px` | Primary buttons, top nav tabs |
| `label-md` | `IBM Plex Sans` | `12px` | `500` | `16px` | `+0.25px` | Segmented controls (`2D Topo` / `3D Terrain`), filter chips, form labels |
| `label-sm` | `IBM Plex Sans` | `11px` | `600` | `14px` | `+0.4px` | Uppercase table column headers, priority pills (`A`/`B`/`C`), status tags |

---

## 4. Component Stylings

Geometry is intentionally restrained and technical: **tightly chamfered micro-corners (`4px`)** on telemetry badges and segmented items, **crisp standard corners (`8px`)** on buttons, inputs, and table rows, **moderate container corners (`12px`)** on race cards and workspace panels, and **pill-shaped (`9999px`)** exclusively for status dots, readiness indicators, and slider thumbs.

- **Brand Mark & Top Navigation Bar:**
  - *Brand Emblem:* Official circular `TrailArc` logo (`32×32`, `rounded-full`) featuring a deep-pine arc, winding emerald trail ridges, orange summit peak, and `TrailArc .run` typography—hosted at `public/brand/trailarc-logo.png` (plus `public/favicon.png`, `public/apple-touch-icon.png`, and `public/brand/trailarc-banner.jpg`).
  - *Desktop Sticky Header:* `56px` bar (`h-14`, `z-30`, `ta-no-print`) on pure white (`#FFFFFF` light) or abyssal navy (`#060E20` dark) with a `1px` bottom hairline (`outline-variant`). Left: circular `TrailArc` logo + wordmark (`trailarc.run` sub-label). Center (`hidden md:flex`): flat navigation tabs (**Race Calendar**, **GPX Pace Studio**, **Season Arc**). Right: crisp outlined Light/Dark theme toggle button (`8px` corners).
- **Mobile Bottom Navigation Bar (`< md`):** Fixed `64px` (`h-16`, `md:hidden ta-no-print fixed bottom-0 inset-x-0 z-30`) 4-column bar replacing the mobile hamburger drawer, anchored by a `1px` top hairline (`outline-variant`) and subtle translucent surface (`bg-surface-container-lowest/95 backdrop-blur`). Tabs use `20px` `Material Symbols Outlined` icons stacked over compact labels: **Calendar** (`calendar_month`) · **Studio** (`timeline`) · **Season** (`event_note`, with bookmarked race count badge) · **Print** (`print`, opening Race-Day Exports & Print Studio). `<main>` reserves `pb-24 md:pb-6` bottom clearance on mobile.
- **Buttons:**
  - *Primary Action:* `8px` corners, Forest Emerald (`#15803D`) fill with white text in light mode (hovering to Deep Pine `#00652C`), shifting to Alpine Mint (`#79DB8D`) with deep evergreen text (`#003916`) in dark mode. Used for *Plan This Race*, *Save `.trailarc.json`*, and primary export actions.
  - *Secondary / Utility:* `8px` corners, `1px` `outline-variant` stroke on `surface-container-lowest` (light) or `surface-container-low` (dark), charcoal/ice text, subtle tonal hover fill (`surface-container-low` / `surface-container`). Used for *Export GPX*, *Copy Crew Link*, *Add Race*, and theme toggles.
  - *Segmented Switchers:* Grouped inside a `surface-container` track with `8px` corners; active segment sits on `surface-container-lowest` (light) or `surface-container-high` (dark) with `4px` corners and a `1px` `outline-variant` stroke. Used for `2D Topo ↔ 3D Terrain` and Export/Print Format selectors (`Lock-Screen PNG`, `2-Sided Card`, `A4 PDF / CSV`, `Watch GPX & Crew` — wrapping into a `grid-cols-2` block on mobile).
- **Cards & Workspace Panels:** `12px` corners (`rounded-md` in Stitch's custom scale), pure white (`#FFFFFF`) in light mode or slate shadow (`#131B2E`) in dark mode, framed by a crisp `1px` `outline-variant` hairline with **zero drop shadow** (depth comes purely from stepping off the `#FAF8FF` / `#0B1326` page canvas). Interactive race cards intensify border contrast on hover and highlight active category pills.
- **Data Tables (Aid-Station Splits, Event COT Table & Print Roadbooks):** Full-bleed inside a `12px` bordered card container (wrapped in `overflow-x-auto` on narrow viewports so compact split tables remain scrollable without breaking layout). Header row uses `surface-container-low` (light) or `surface-container` (dark) with `11px` uppercase `IBM Plex Sans` SemiBold column headers (`tracking +0.4px`). Numeric columns are right-aligned in `Barlow Condensed` `tabular-nums`. Missing data renders strictly as an em-dash (`—`), never `N/A`, `0`, or `#DIV/0!`.
- **Telemetry Badges & Alert Pills:**
  - *Metric & Category Chips (`36K`, `+3,000m`, `ITRA 2`, `UTMB 50K`, `H-14`, `A`/`B`/`C`):* Crisp `4px` corners, tight horizontal padding (`6px–8px`), condensed tabular numerals.
  - *Readiness & COT Margin Pills (`+34m SAFE`, `+12m TIGHT`, `-8m MISSED`):* Pill-shaped (`9999px`) or `4px` semantic wash containers with a leading `6px` status dot, strictly following the Emerald / Ochre / Crimson semantic scale.
- **Inputs, Sliders & Collapsible Mobile Filters:**
  - *Text / Number Inputs:* `8px` corners, `1px` `outline-variant` border, `surface-container-lowest` (light) or `surface-container-high` (dark) fill, right-aligned `tabular-nums` for numeric fields (carbs/hr, fluids ml/hr, rest seconds, bib number `#1042`). Focus ring switches cleanly to Forest Emerald (`#15803D`) / Alpine Mint (`#79DB8D`).
  - *Collapsible Mobile Filter Bar (Calendar):* Search input stays always visible at the top with an inline `Filters` toggle button (`#mobile-filters-toggle`, `sm:hidden`, `tune` icon + active count badge) that expands/collapses secondary filter dropdowns on phones so race cards stay above the fold.
  - *Target Finish Time & Fatigue Drift Sliders:* Slim `4px` track with Forest Emerald active fill and a crisp `16px` pill-shaped thumb (`9999px`) providing immediate `< 5ms` reactive feedback.
- **Map & Chart Overlays:** Floating 2D/3D map controls and cursor readouts use opaque high-contrast surfaces (`surface-container-lowest` with `1px` `outline-variant`, `8px` corners) rather than translucent blur. The synced elevation profile uses subtle slate/emerald area shading, a stepped target-pace line, shaded night-hour bands (deep indigo tint), clickable checkpoint pins, and grade-coded climb/descent highlights (Emerald runnable, Amber `#D97706` steep climb, Crimson extreme grade).
- **Mobile Lock-Screen Pace Card (`9:19.5`):** Permanently dark (`#060E20` canvas) with top safe margin clearing the phone OS lock-screen clock (`SAT, MAY 2 · SEMBALUN 05:42`), bold `Barlow Condensed` race banner (`RINJANI100 — 36K`), compact goal-time/fueling strip, high-contrast checkpoint split table (WP, KM, ETA, Rest, color-coded COT margin), and subtle `trailarc.run` footer wordmark.
- **Printable Two-Sided Race-Day Card:** Clean high-contrast light ink-on-white layout optimized for lamination or folding—supports **CR80 Credit Card (`85.6×54mm`)** Side A (Splits & COTs) / Side B (Fueling, Drop-Bag, Gear & SOS + Bib `#1042`), **Lock-Screen (`9:19.5`)** preview, and **A4 PDF Roadbook** formats.

---

## 5. Layout Principles

- **Base Spacing Grid:** Strict `4px` spatial rhythm across every surface: `4px` (`gutter-xs`), `8px` (`gutter-sm`), `12px` (`gutter-md`), `16px` (`gutter-lg`), `24px` (`gutter-xl` / `page-margin`), and `32px` (`section`).
- **Responsive Container:** Fluid 12-column grid capped at `1440px` max width with `16px` mobile / `24px` desktop horizontal margins (`px-4 md:px-page-margin`), `56px` sticky top bar, and `pb-24 md:pb-6` bottom clearance for the fixed mobile bottom nav bar.
- **Screen-Specific Responsive Layouts:**
  - *Trail Race Calendar (Module 1):* Streamlined single-list discovery experience—search + collapsible mobile filter bar + personal "Am I Ready?" readiness bar + horizontal month scrubber with counts above a clean chronological **Race Card Feed** (no separate calendar table or pin-map views). Tapping a race opens the **Event Detail & Reality Check Drawer** surfacing `COT Tightness`, `Fee / Effort-KM`, `Vertical Density`, `DNF%`, official COT table, `.ics` export, and *Plan This Race*.
  - *GPX Pace Studio (Modules 2, 3, 4):* Responsive 12-column grid (`grid-cols-1 lg:grid-cols-12 items-start`):
    - **Desktop (`lg+`):** Left `7/12` (`lg:col-span-7`) stacks 2D/3D Map + synced Elevation/Pace Chart on top and Aid Splits + Nutrition/Drop-Bag + Open-Meteo Route Weather + Segments underneath; Right `5/12` (`lg:col-span-5 lg:row-span-2 lg:sticky lg:top-20`) holds the **Pace Strategy Panel**.
    - **Mobile (`< lg`):** Natural DOM order prioritizes pacing controls right under the chart without duplicating markup: **1. Map + Elevation/Pace Chart → 2. Pace Strategy Panel → 3. Aid Splits, Nutrition/Drop-Bag & Open-Meteo Weather**.
  - *12-Month Season Arc (Module 6):* Top summary KPIs switch cleanly from `2×2` on mobile to horizontal desktop tiles; the 12-month timeline wraps responsively (`grid-cols-3 sm:grid-cols-6 lg:grid-cols-12`) with zero horizontal scrolling on phones; bookmarked A/B/C race cards and recovery-week gaps stack cleanly on mobile.
  - *Race-Day Exports & Print Studio (Module 5):* Format switcher wraps cleanly on mobile (`grid-cols-2 sm:inline-flex`); Side A and Side B credit cards stack vertically on mobile and sit side-by-side on desktop (`grid-cols-1 lg:grid-cols-2`), with `overflow-x-auto` protecting split tables and `ta-no-print` hiding navigation chrome during print.

---

## 6. Elevation, Motion & Voice

### Depth & Layering
- **Flat Tonal Hierarchy:** Avoid decorative drop shadows (`box-shadow` is omitted on cards and panels; if used on floating overlays, restrict to minimal hairline containment). Communicate layer separation through surface stepping (`surface` → `surface-container-low` → `surface-container-lowest`) plus `1px` `outline-variant` borders. The fixed mobile bottom navigation bar (`bg-surface-container-lowest/95 backdrop-blur`) is the sole intentional translucent exception.

### Motion & Micro-Interactions
- **Mechanical Watch Snap (`100ms ease-out`):** Applied to filter pills, view toggles, dark-mode switches, and slider readouts (`duration-state-change`).
- **Surface Enter (`200ms cubic-bezier(0.2, 0, 0, 1)`) & Exit (`150ms cubic-bezier(0.3, 0, 1, 1)`):** Applied to event detail drawers, modals, and collapsible filter panels.
- **Restraint:** Animate only `transform`, `opacity`, and color properties. Never use spring bounces or continuous idle loops.

### Voice & Data Formatting
- **Tone:** Empirical, concise, and race-authentic—never generic fitness cheerleading.
- **Canonical Terms:** `Effort-KM`, `+D`, `COT`, `ETA`, `ETD`, `Rest`, `DNF%`, `ITRA Index`, `MT Level`, `H-X` countdowns.
- **Units & Precision:** `km` (`36.0 km`), meters (`+3,000 m`), pace (`6:42 /km`), 24-hour clock (`06:00`, `14:35`), multi-currency fees (`IDR`, `THB`, `MYR`, `JPY`, `HKD`, `USD`), and `—` for missing historical values.

---

## 7. Stitch Screen Inventory & Module Mapping

Use the Stitch MCP server (`projects/5286960868787803495`, synced `2026-12-15`) to fetch the full responsive HTML reference for each screen during implementation:

| Stitch Screen Title | Node ID | Stitch Viewport | Maps to `PLAN.md` Module(s) |
| :--- | :--- | :--- | :--- |
| **Trail Race Calendar** | `node_10490522501455929867` | `390×884` (Responsive Mobile + Desktop) | Module 1: Chronological Card Feed, Collapsible Mobile Filters, Readiness Filter, Event Detail Drawer & Official COT Table |
| **GPX Pace Studio** | `node_11525015965502484146` | `390×884` (Responsive Mobile + Desktop) | Modules 2, 3 & 4: 2D/3D Map, Synced Elevation/Pace Chart, `7/12`+`5/12` Strategy Panel, Aid Splits, Overrides, Weather & Nutrition |
| **Mobile Lock-Screen Pace Card (9:19.5)** | `node_6302867369867712117` | `390×884` (Mobile) | Module 5: Phone Lock-Screen Pace Card PNG export (`9:19.5`, permanently dark `#060E20`) |
| **12-Month Season Arc** | `node_3292386094175976922` | `390×999` (Responsive Mobile + Desktop) | Module 6: Personal Yearly Season Planner, Responsive Month Grid, A/B/C Priority Timeline & `.trailarc.json` |
| **Printable Two-Sided Race-Day Card** | `node_5635945240134289692` | `390×989` (Responsive Mobile + Desktop) | Module 5: Printable CR80 Credit Card (`85.6×54mm`), Lock-Screen Preview & A4 PDF Roadbook |

---

## 8. Tailwind CSS Token Reference

Configure Tailwind CSS in `TrailArc` using these exact tokens from Stitch's `TrailArc - Design System` so every Svelte 5 component matches the Stitch screens verbatim:

```js
// tailwind theme tokens (darkMode: 'class')
const trailArcTheme = {
  fontFamily: {
    display: ['"Barlow Condensed"', 'sans-serif'],
    body: ['"IBM Plex Sans"', 'sans-serif'],
    label: ['"IBM Plex Sans"', 'sans-serif'],
  },
  borderRadius: {
    sm: '4px',
    DEFAULT: '8px',
    md: '12px',
    lg: '16px',
    full: '9999px',
  },
  spacing: {
    'gutter-xs': '4px',
    'gutter-sm': '8px',
    'gutter-md': '12px',
    'gutter-lg': '16px',
    'gutter-xl': '24px',
    section: '32px',
    'page-margin': '24px',
  },
  transitionDuration: {
    'state-change': '100ms',
    'surface-enter': '200ms',
    'surface-exit': '150ms',
  },
};
```
