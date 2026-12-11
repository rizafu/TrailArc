# TrailArc (`trailarc.run`)

A 100% static, client-side trail & ultramarathon race planner built for runners across **Indonesia** and **regional Asian UTMB World Series** events.

## Project Documentation

- **[PLAN.md](./PLAN.md)** — Product & technical specification (v3): 6 modules, GPX & hybrid Minetti/GAP pacing math, data schemas, and 4-milestone roadmap.
- **[DESIGN.md](./DESIGN.md)** — `TrailArc Telemetry` design system synthesized from Google Stitch (`projects/5286960868787803495`), including Light/Dark color tokens, `Barlow Condensed` + `IBM Plex Sans` typography, component specs, and Stitch screen-to-module mapping.
- **[AGENTS.md](./AGENTS.md)** — Always-on engineering and design guidelines for Antigravity coding agents.

## Tech Stack (Planned)

- **App:** Svelte 5 (Runes) + Vite + TypeScript + Tailwind CSS
- **Maps & Charts:** MapLibre GL JS (2D/3D terrain) + Apache ECharts
- **GPX & Pacing:** Client-side TypeScript (`@tmcw/togeojson` + Web Workers + `node --test`)
- **Storage & Sharing:** `localStorage`, portable `.trailarc.json`, and `lz-string` URL hash crew links
- **Hosting:** GitHub Pages (`https://trailarc.run`)

## Antigravity & Google Stitch Setup

Workspace customizations live under `.agents/`:
- **MCP Server:** [`.agents/mcp_config.json`](./.agents/mcp_config.json) connects to Google Stitch (`https://stitch.googleapis.com/mcp`) via `${STITCH_API_KEY}`.
- **Agent Skills:** [`.agents/skills.json`](./.agents/skills.json) and `.agents/plugins/stitch-{design,build,utilities}/` bundle Google Labs' 16 official Stitch Agent Skills.

To enable Stitch MCP in Antigravity Web (Remote Agents), store your `AQ.…` Stitch API key from [stitch.withgoogle.com](https://stitch.withgoogle.com) (**Settings → API Keys**) as `STITCH_API_KEY` under **Project Settings → Environment** (or global **Settings → Environment**). Never commit API keys to git.