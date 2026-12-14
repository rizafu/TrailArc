<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    CotStatus,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    SegmentOverride,
  } from './lib/types/domain.ts';
  import {
    computeTrailMetrics,
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatGrade,
    formatMetric,
    formatPace,
  } from './lib/engine/index.ts';
  import { GpxEngineWorkerClient } from './lib/workers/gpxWorkerClient.ts';
  import { buildDemoMountain36kGpx } from './lib/demo/demoRoute.ts';

  type NavTab = 'calendar' | 'studio' | 'season';

  let activeTab = $state<NavTab>('studio');
  let isDark = $state(false);
  let isParsing = $state(false);
  let parseError = $state<string | null>(null);
  let solveMs = $state<number | null>(null);

  let course = $state<PreprocessedCourse | null>(null);
  let waypoints = $state<PlanWaypoint[]>([]);
  let targetTotalSec = $state(9 * 3600); // 09:00:00
  let fatigueDrift = $state(0.08); // +8% positive split
  let startTimeISO = $state('2026-05-02T06:00:00+08:00');
  let technicalClimbOverride = $state(false);
  let result = $state<PaceStrategyResult | null>(null);

  let workerClient: GpxEngineWorkerClient | null = null;
  let solveToken = 0;

  const overallCotMinutes = $derived.by(() => {
    const cots = waypoints
      .map((wp) => wp.cotMin)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
    return cots.length > 0 ? Math.max(...cots) : null;
  });

  const derivedMetrics = $derived.by(() => {
    if (!course) return null;
    return computeTrailMetrics({
      distanceKm: course.distanceKm,
      elevationGainM: course.elevationGainM,
      overallCotMinutes,
      fee: null,
      prevYearStats: null,
    });
  });

  const segmentOverrides = $derived.by<SegmentOverride[]>(() => {
    if (!technicalClimbOverride || !course) return [];
    const fromKm = Math.min(course.distanceKm * 0.35, 12);
    const toKm = Math.min(course.distanceKm * 0.55, 18);
    return [{ fromKm, toKm, terrainMult: 1.35, lockedPaceSecPerKm: null }];
  });

  function toggleTheme() {
    isDark = !isDark;
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('trailarc-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }

  async function loadGpxXml(xml: string) {
    if (!workerClient) return;
    isParsing = true;
    parseError = null;
    try {
      const parsed = await workerClient.parseGpx(xml);
      course = parsed;
      waypoints = parsed.waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: wp.km,
        type: wp.type,
        restSec: wp.km >= parsed.distanceKm - 0.05 ? 0 : wp.defaultRestSec,
        cotMin: wp.cotMin,
        note: wp.desc,
      }));
      // Seed sensible default target finish time (~5.2 Effort-KM/hr)
      const eKm = parsed.distanceKm + parsed.elevationGainM / 100;
      const estimatedSec = Math.round((eKm / 5.5) * 3600 / 300) * 300;
      targetTotalSec = Math.max(1800, Math.min(48 * 3600, estimatedSec));
    } catch (err) {
      parseError = err instanceof Error ? err.message : 'Unable to parse GPX file.';
    } finally {
      isParsing = false;
    }
  }

  async function handleFileUpload(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    await loadGpxXml(text);
    input.value = '';
  }

  function updateWaypointRest(id: string, restMinutes: number) {
    const safeMin = Number.isFinite(restMinutes) ? Math.max(0, Math.min(180, restMinutes)) : 0;
    waypoints = waypoints.map((wp) =>
      wp.id === id ? { ...wp, restSec: Math.round(safeMin * 60) } : wp,
    );
  }

  function cotBadgeClasses(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'bg-status-safe-bg text-status-safe';
      case 'tight':
        return 'bg-status-caution-bg text-status-caution';
      case 'missed':
        return 'bg-status-danger-bg text-status-danger';
      default:
        return 'bg-surface-container text-on-surface-variant';
    }
  }

  function cotDotClasses(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'bg-status-safe';
      case 'tight':
        return 'bg-status-caution';
      case 'missed':
        return 'bg-status-danger';
      default:
        return 'bg-outline';
    }
  }

  function cotStatusLabel(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'SAFE';
      case 'tight':
        return 'TIGHT';
      case 'missed':
        return 'MISSED';
      default:
        return 'NO COT';
    }
  }

  $effect(() => {
    const activeCourse = course;
    const activeWaypoints = waypoints;
    const activeTarget = targetTotalSec;
    const activeDrift = fatigueDrift;
    const activeOverrides = segmentOverrides;
    const activeStart = startTimeISO;

    if (!activeCourse || !workerClient) {
      result = null;
      return;
    }

    const token = ++solveToken;
    const t0 = performance.now();
    workerClient
      .solvePace({
        points: $state.snapshot(activeCourse.points),
        targetTotalSec: activeTarget,
        fatigueDrift: activeDrift,
        waypoints: $state.snapshot(activeWaypoints),
        segmentOverrides: $state.snapshot(activeOverrides),
        startTimeISO: activeStart,
      })
      .then((solved) => {
        if (token !== solveToken) return;
        result = solved;
        solveMs = performance.now() - t0;
      })
      .catch((err) => {
        if (token !== solveToken) return;
        parseError = err instanceof Error ? err.message : String(err);
      });
  });

  onMount(() => {
    isDark = document.documentElement.classList.contains('dark');
    workerClient = new GpxEngineWorkerClient();
    loadGpxXml(buildDemoMountain36kGpx());
  });

  onDestroy(() => {
    workerClient?.terminate();
  });
</script>

<!-- Sticky 56px Top Navigation Bar (DESIGN.md Section 4) -->
<header
  class="sticky top-0 z-30 h-14 bg-surface-container-lowest border-b border-outline-variant"
>
  <div class="mx-auto flex h-full max-w-[1440px] items-center justify-between px-4 md:px-page-margin">
    <div class="flex items-center gap-gutter-sm">
      <span class="material-symbols-outlined text-[22px] text-primary" aria-hidden="true">
        terrain
      </span>
      <div class="flex items-baseline gap-gutter-sm">
        <span class="font-body text-title-md tracking-tight text-on-surface">TrailArc</span>
        <span class="hidden sm:inline font-body text-body-sm text-on-surface-variant">
          trailarc.run
        </span>
      </div>
    </div>

    <nav class="flex h-full items-center gap-gutter-xs sm:gap-gutter-sm" aria-label="Primary">
      {#each [
        { id: 'calendar', label: 'Race Calendar', icon: 'calendar_month' },
        { id: 'studio', label: 'GPX Pace Studio', icon: 'route' },
        { id: 'season', label: 'Season Arc', icon: 'timeline' },
      ] as tab (tab.id)}
        <button
          type="button"
          onclick={() => (activeTab = tab.id as NavTab)}
          class="relative flex h-full items-center gap-1.5 px-2.5 sm:px-3 text-label-lg transition-colors duration-state-change {activeTab === tab.id
            ? 'text-primary font-semibold'
            : 'text-on-surface-variant hover:text-on-surface'}"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">{tab.icon}</span>
          <span class="hidden sm:inline">{tab.label}</span>
          {#if activeTab === tab.id}
            <span class="absolute bottom-0 left-2 right-2 h-[2px] bg-primary"></span>
          {/if}
        </button>
      {/each}
    </nav>

    <div class="flex items-center gap-gutter-sm">
      <button
        type="button"
        onclick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        class="flex h-9 items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 text-label-md text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
          {isDark ? 'light_mode' : 'dark_mode'}
        </span>
        <span class="hidden md:inline">{isDark ? 'Light' : 'Dark'}</span>
      </button>
    </div>
  </div>
</header>

<main class="mx-auto max-w-[1440px] px-4 py-6 md:px-page-margin">
  {#if activeTab !== 'studio'}
    <section
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-6"
    >
      <div class="flex items-center gap-2 text-primary">
        <span class="material-symbols-outlined text-[20px]">construction</span>
        <span class="text-label-sm uppercase tracking-wider">Milestone Roadmap</span>
      </div>
      <h1 class="mt-2 text-headline-lg text-on-surface">
        {activeTab === 'calendar'
          ? 'Trail Race Calendar & Decision Matrix'
          : '12-Month Season Arc'}
      </h1>
      <p class="mt-2 max-w-2xl text-body-md text-on-surface-variant">
        {activeTab === 'calendar'
          ? 'Scheduled for Milestone 3. Derived trail difficulty metrics (Effort-KM, Effort/hr, Vertical Density) and personal readiness scoring are live and unit-tested in the core engine.'
          : 'Scheduled for Milestone 4. Portable .trailarc.json schemas and runner profile types are already defined in Milestone 1.'}
      </p>
      <button
        type="button"
        onclick={() => (activeTab = 'studio')}
        class="mt-4 inline-flex items-center gap-2 rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]">route</span>
        Open Milestone 1 GPX &amp; Pacing Engine
      </button>
    </section>
  {:else}
    <!-- Header Row -->
    <div class="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <div class="flex items-center gap-2">
          <span
            class="inline-flex items-center rounded-sm bg-secondary-container px-2 py-0.5 text-label-sm uppercase text-secondary-on-container"
          >
            Milestone 1 · Core Engine
          </span>
          {#if solveMs !== null}
            <span class="telemetry text-metric-sm text-on-surface-variant">
              Worker solve: {solveMs.toFixed(1)} ms
            </span>
          {/if}
        </div>
        <h1 class="mt-1.5 text-headline-lg text-on-surface">
          {course ? course.name : 'GPX Pace Studio'}
        </h1>
        <p class="text-body-sm text-on-surface-variant">
          100 m Haversine resampler · 200 m elevation smoother · Hybrid Minetti/GAP + COT solver (Web Worker)
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-gutter-sm">
        <label
          class="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-3.5 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
          <span>Upload .GPX</span>
          <input type="file" accept=".gpx,application/gpx+xml" onchange={handleFileUpload} class="hidden" />
        </label>

        <button
          type="button"
          onclick={() => loadGpxXml(buildDemoMountain36kGpx())}
          class="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3.5 py-2 text-label-lg text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">replay</span>
          <span>Load 36K Demo</span>
        </button>
      </div>
    </div>

    {#if parseError}
      <div
        role="alert"
        class="mb-6 flex items-center gap-2 rounded-md border border-status-danger bg-status-danger-bg px-4 py-3 text-body-md text-status-danger"
      >
        <span class="material-symbols-outlined text-[20px]">error</span>
        <span>{parseError}</span>
      </div>
    {/if}

    <!-- KPI Strip -->
    <section class="mb-6 grid grid-cols-2 gap-gutter-md sm:grid-cols-3 lg:grid-cols-6">
      <div
        class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
      >
        <div class="text-label-sm uppercase text-on-surface-variant">Distance</div>
        <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
          {formatMetric(course?.distanceKm, 1, ' km')}
        </div>
        <div class="mt-0.5 text-body-sm text-on-surface-variant">
          {course ? `${course.points.length} pts @ 100 m` : '—'}
        </div>
      </div>

      <div
        class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
      >
        <div class="text-label-sm uppercase text-on-surface-variant">Elevation Gain (+D)</div>
        <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
          {formatElevation(course?.elevationGainM, { signed: true })}
        </div>
        <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
          Loss {formatElevation(course?.elevationLossM)}
        </div>
      </div>

      <div
        class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
      >
        <div class="text-label-sm uppercase text-on-surface-variant">Effort-KM</div>
        <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
          {formatMetric(derivedMetrics?.effortKm, 1)}
        </div>
        <div class="mt-0.5 text-body-sm text-on-surface-variant">
          {formatMetric(derivedMetrics?.verticalDensity, 0, ' m/km')} density
        </div>
      </div>

      <div
        class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
      >
        <div class="text-label-sm uppercase text-on-surface-variant">COT Tightness</div>
        <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
          {formatMetric(derivedMetrics?.effortPerHr, 2, ' e-km/h')}
        </div>
        <div class="mt-0.5 text-body-sm text-on-surface-variant">
          Overall COT {overallCotMinutes ? formatDuration(overallCotMinutes * 60, { compact: true }) : '—'}
        </div>
      </div>

      <div
        class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
      >
        <div class="text-label-sm uppercase text-on-surface-variant">Base Flat Pace</div>
        <div class="mt-1 telemetry text-metric-lg text-primary">
          {formatPace(result?.baseFlatPaceSecPerKm)}
        </div>
        <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
          Avg move {formatPace(result?.avgMovingPaceSecPerKm)}
        </div>
      </div>

      <div
        class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
      >
        <div class="text-label-sm uppercase text-on-surface-variant">Tightest COT</div>
        <div class="mt-1 flex items-center gap-2">
          <span class="telemetry text-metric-lg text-telemetry-ink">
            {formatCotMargin(result?.worstCotMarginSec)}
          </span>
          {#if result && result.worstCotStatus !== 'none'}
            <span
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-label-sm {cotBadgeClasses(result.worstCotStatus)}"
            >
              <span class="h-1.5 w-1.5 rounded-full {cotDotClasses(result.worstCotStatus)}"></span>
              {cotStatusLabel(result.worstCotStatus)}
            </span>
          {/if}
        </div>
        <div class="mt-0.5 text-body-sm text-on-surface-variant">
          Rest {formatDuration(result?.totalRestSec, { compact: true })}
        </div>
      </div>
    </section>

    <!-- Asymmetric 62% / 38% Desktop Layout (DESIGN.md Section 5) -->
    <div class="grid grid-cols-1 gap-gutter-lg lg:grid-cols-12">
      <!-- Left 62% (7 cols on 12-col grid): Aid-Station Splits & Auto-Detected Course Segments -->
      <div class="space-y-gutter-lg lg:col-span-8">
        <!-- Aid-Station Split Table -->
        <section
          class="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
        >
          <div class="flex items-center justify-between border-b border-outline-variant px-4 py-3">
            <div>
              <h2 class="text-title-md text-on-surface">Aid-Station Splits &amp; COT Margins</h2>
              <p class="text-body-sm text-on-surface-variant">
                Auto-extracted GPX &lt;wpt&gt; checkpoints · ETA, ETD, and COT margin (COT − ETD)
              </p>
            </div>
            <span class="telemetry text-metric-sm text-on-surface-variant">
              {result ? `${result.legs.length} legs` : '—'}
            </span>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-left">
              <thead>
                <tr
                  class="border-b border-outline-variant bg-surface-container-low dark:bg-surface-container text-label-sm uppercase text-on-surface-variant"
                >
                  <th class="px-4 py-2.5">Checkpoint</th>
                  <th class="px-3 py-2.5 text-right">KM</th>
                  <th class="px-3 py-2.5 text-right">+D</th>
                  <th class="px-3 py-2.5 text-right">Avg Pace</th>
                  <th class="px-3 py-2.5 text-right">ETA</th>
                  <th class="px-3 py-2.5 text-right">Rest</th>
                  <th class="px-3 py-2.5 text-right">ETD</th>
                  <th class="px-4 py-2.5 text-right">COT Margin</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant/60 text-body-md">
                {#if result && result.feasible}
                  {#each result.legs as leg (leg.index)}
                    <tr class="hover:bg-surface-container-low/60 dark:hover:bg-surface-container-high/50">
                      <td class="px-4 py-2.5">
                        <div class="font-medium text-on-surface">{leg.toName}</div>
                        <div class="text-body-sm text-on-surface-variant">
                          Leg {leg.index + 1} · {formatMetric(leg.distKm, 1, ' km')} · {formatGrade(leg.avgGrade)}
                          {#if leg.avgTerrainMult > 1.01}
                            · Terrain ×{leg.avgTerrainMult.toFixed(2)}
                          {/if}
                        </div>
                      </td>
                      <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                        {formatMetric(leg.toKm, 1)}
                      </td>
                      <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                        {formatElevation(leg.gainM, { signed: true, unit: false })}
                      </td>
                      <td class="px-3 py-2.5 text-right telemetry text-metric-md text-telemetry-ink">
                        {formatPace(leg.avgPaceSecPerKm, false)}
                      </td>
                      <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                        <div>{formatClockTime(startTimeISO, leg.arrivalSec)}</div>
                        <div class="text-body-sm text-on-surface-variant">
                          {formatDuration(leg.arrivalSec, { compact: true })}
                        </div>
                      </td>
                      <td class="px-3 py-2.5 text-right">
                        {#if leg.waypointId && leg.waypointType !== 'finish'}
                          <input
                            type="number"
                            min="0"
                            max="180"
                            step="1"
                            value={Math.round(leg.restSec / 60)}
                            oninput={(e) =>
                              updateWaypointRest(
                                leg.waypointId!,
                                Number((e.currentTarget as HTMLInputElement).value),
                              )}
                            aria-label={`Rest minutes at ${leg.toName}`}
                            class="w-16 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
                          />
                        {:else}
                          <span class="telemetry text-metric-sm text-on-surface-variant">—</span>
                        {/if}
                      </td>
                      <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                        {formatClockTime(startTimeISO, leg.departureSec)}
                      </td>
                      <td class="px-4 py-2.5 text-right">
                        {#if leg.cotStatus !== 'none'}
                          <span
                            class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 telemetry text-metric-sm {cotBadgeClasses(leg.cotStatus)}"
                          >
                            <span class="h-1.5 w-1.5 rounded-full {cotDotClasses(leg.cotStatus)}"></span>
                            {formatCotMargin(leg.cotMarginSec)}
                          </span>
                        {:else}
                          <span class="telemetry text-metric-sm text-on-surface-variant">—</span>
                        {/if}
                      </td>
                    </tr>
                  {/each}
                {:else}
                  <tr>
                    <td colspan="8" class="px-4 py-8 text-center text-body-md text-on-surface-variant">
                      {#if isParsing}
                        Preprocessing GPX track in Web Worker…
                      {:else if result && !result.feasible}
                        {result.warnings[0] ?? 'Target finish time is not feasible with current rest stops.'}
                      {:else}
                        Upload a .gpx file or load the demo route to compute pace splits.
                      {/if}
                    </td>
                  </tr>
                {/if}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Auto-Detected Course Segments -->
        {#if course && course.segments.length > 0}
          <section
            class="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
          >
            <div class="flex items-center justify-between border-b border-outline-variant px-4 py-3">
              <div>
                <h2 class="text-title-md text-on-surface">Auto-Detected Course Segments</h2>
                <p class="text-body-sm text-on-surface-variant">
                  Classified from 200 m smoothed grade profile into climbs, descents, and flats
                </p>
              </div>
              <span class="telemetry text-metric-sm text-on-surface-variant">
                {course.segments.length} segments
              </span>
            </div>
            <div class="grid grid-cols-1 gap-gutter-sm p-4 sm:grid-cols-2 md:grid-cols-3">
              {#each course.segments as seg (seg.index)}
                <div
                  class="rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-3"
                >
                  <div class="flex items-center justify-between">
                    <span
                      class="rounded-sm px-1.5 py-0.5 text-label-sm uppercase {seg.kind === 'climb'
                        ? 'bg-status-caution-bg text-status-caution'
                        : seg.kind === 'descent'
                          ? 'bg-status-safe-bg text-status-safe'
                          : 'bg-surface-container-highest text-on-surface-variant'}"
                    >
                      {seg.kind}
                    </span>
                    <span class="telemetry text-metric-sm text-telemetry-ink">
                      {formatGrade(seg.avgGrade)}
                    </span>
                  </div>
                  <div class="mt-2 telemetry text-metric-md text-telemetry-ink">
                    {formatMetric(seg.fromKm, 1)} – {formatMetric(seg.toKm, 1, ' km')}
                  </div>
                  <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
                    +{Math.round(seg.gainM)} m / −{Math.round(seg.lossM)} m · {(seg.distMeters / 1000).toFixed(1)} km
                  </div>
                </div>
              {/each}
            </div>
          </section>
        {/if}
      </div>

      <!-- Right 38% (4 cols): Sticky Pace Strategy Panel -->
      <aside class="lg:col-span-4">
        <div
          class="sticky top-20 space-y-gutter-lg rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-5"
        >
          <div class="border-b border-outline-variant pb-4">
            <div class="text-label-sm uppercase text-on-surface-variant">Target Finish Time</div>
            <div class="mt-1 telemetry text-display-md text-telemetry-ink">
              {formatDuration(targetTotalSec)}
            </div>
            <input
              type="range"
              min={3 * 3600}
              max={18 * 3600}
              step={300}
              bind:value={targetTotalSec}
              aria-label="Target finish time"
              class="ta-slider mt-3 w-full"
            />
            <div class="mt-1 flex justify-between telemetry text-body-sm text-on-surface-variant">
              <span>03:00</span>
              <span>Flag-off {formatClockTime(startTimeISO, 0)}</span>
              <span>18:00</span>
            </div>
          </div>

          <div class="border-b border-outline-variant pb-4">
            <div class="flex items-baseline justify-between">
              <label for="fatigue-slider" class="text-label-sm uppercase text-on-surface-variant">
                Fatigue Drift (Split Strategy)
              </label>
              <span class="telemetry text-metric-sm text-telemetry-ink">
                {fatigueDrift > 0 ? `+${Math.round(fatigueDrift * 100)}%` : `${Math.round(fatigueDrift * 100)}%`}
              </span>
            </div>
            <input
              id="fatigue-slider"
              type="range"
              min={-0.15}
              max={0.35}
              step={0.01}
              bind:value={fatigueDrift}
              class="ta-slider mt-2 w-full"
            />
            <div class="mt-1 flex justify-between text-body-sm text-on-surface-variant">
              <span>Negative (−15%)</span>
              <span>Even (0%)</span>
              <span>Ultra Drift (+35%)</span>
            </div>
          </div>

          <div class="space-y-gutter-sm border-b border-outline-variant pb-4">
            <div class="text-label-sm uppercase text-on-surface-variant">Terrain Override Demo</div>
            <label
              class="flex cursor-pointer items-center justify-between rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container px-3 py-2.5"
            >
              <div>
                <div class="text-body-md font-medium text-on-surface">
                  Technical Ridge Scree (×1.35)
                </div>
                <div class="text-body-sm text-on-surface-variant">
                  Auto-rebalances unlocked legs to preserve target finish time
                </div>
              </div>
              <input
                type="checkbox"
                bind:checked={technicalClimbOverride}
                class="h-4 w-4 accent-primary"
              />
            </label>
          </div>

          <div class="grid grid-cols-2 gap-gutter-sm text-body-sm">
            <div class="rounded bg-surface-container-low dark:bg-surface-container p-3">
              <div class="text-label-sm uppercase text-on-surface-variant">Moving Time</div>
              <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
                {formatDuration(result?.totalMovingSec)}
              </div>
            </div>
            <div class="rounded bg-surface-container-low dark:bg-surface-container p-3">
              <div class="text-label-sm uppercase text-on-surface-variant">Projected Finish</div>
              <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
                {formatClockTime(startTimeISO, result?.projectedTotalSec)}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  {/if}
</main>
