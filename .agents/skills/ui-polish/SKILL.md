---
name: ui-polish
description: "Audit and refine UI hierarchy, responsive layout, spacing, and anti-slop visual craft against DESIGN.md. Do NOT use for non-UI logic, data scripts, GitHub Actions, or build configs."
---

# UI Polish Pass

1. **Follow `DESIGN.md` first:** Treat TrailArc's `DESIGN.md` color, typography (`Barlow Condensed` `tabular-nums` + `IBM Plex Sans` + `Material Symbols Outlined`), `4px` spacing rhythm, and flat `1px` hairline tokens as hard constraints.
2. **Cut generic AI UI slop:**
   - Remove redundant decorative badges, filler hero cards, nested bordered cards, emoji UI icons, excessive shadows, and unrequested gradients/glassmorphism (the mobile bottom nav `/95 backdrop-blur` is the sole exception).
   - Keep semantic colors strictly functional (Emerald safe COT, Ochre tight/stretch, Crimson missed/high DNF) and preserve WCAG AA `4.5:1` contrast.
3. **Mobile-first check (375px):**
   - Verify controls meet `44×44px` touch targets, sticky headers and the fixed mobile bottom nav (`pb-24 md:pb-6`) never obscure interactive controls, and split tables/charts adapt or scroll cleanly (`overflow-x-auto`) without horizontal page overflow.
4. **Stay scoped:** Refine only the requested view or component without rewriting unrelated layouts.
