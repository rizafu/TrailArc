## Summary

<!-- Briefly describe what this PR changes and why. Link any related issue: Closes #123 -->

## Type of Change

- [ ] Code / Pacing Engine / UI (`Track 1`)
- [ ] Trail Race Catalog / Official GPX (`Track 2`)
- [ ] Documentation / Chore

## Verification Checklist

- [ ] `npm run check` passes without TypeScript or Svelte errors
- [ ] `npm test` passes
- [ ] `npm run validate:races` passes
- [ ] `npm run build` succeeds

### If modifying UI
- [ ] Checked both **Light** and **Dark** themes against [`DESIGN.md`](./DESIGN.md)
- [ ] Verified missing/null metrics render `—` (never `NaN`, `Infinity`, `N/A`, or `#DIV/0!`)

### If adding or updating race data / GPX
- [ ] Only official organizer GPX files (or self-recorded tracks) were added under `public/gpx/`
- [ ] `gpxSourceUrl` points to the official organizer route/race page
