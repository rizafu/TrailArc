<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    CotStatus,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    SegmentOverride,
  } from '../types/domain.ts';
  import {
    computeTrailMetrics,
    defaultRestSecondsForType,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
  } from '../engine/index.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { DEMO_ROUTES, type DemoRouteMeta } from '../demo/demoRoute.ts';
  import RouteMap from './RouteMap.svelte';
  import ElevationPaceChart from './ElevationPaceChart.svelte';
  import PaceStrategyPanel from './PaceStrategyPanel.svelte';
  import SplitsTable from './SplitsTable.svelte';
  import CourseSegmentsGrid from './CourseSegmentsGrid.svelte';
  import WaypointModal from './WaypointModal.svelte';

  interface Props {
    isDark: boolean;
  }

  let { isDark }: Props = $props();

  let activeDemoId = $state<DemoRouteMeta['id'] | 'custom'>('mountain-36k');
  let isParsing = $state(false);
  let parseError = $state<string | null>(null);
  let solveMs = $state<number | null>(null);
  let isDraggingFile = $state(false);

  let course = $state<PreprocessedCourse | null>(null);
  let waypoints = $state<PlanWaypoint[]>([]);
  let segmentOverrides = $state<SegmentOverride[]>([]);
  let targetTotalSec = $state(9 * 3600);
  let fatigueDrift = $state(0.08);
  let flagOffTime = $state('06:00');
  let result = $state<PaceStrategyResult | null>(null);

  // Bidirectional Chart <-> Map hover cursor state
  let hoveredKm = $state<number | null>(null);

  // Waypoint Add/Edit modal state
  let modalOpen = $state(false);
  let modalMode = $state<'add' | 'edit'>('add');
  let modalAutoEnableCot = $state(false);
  let editingWaypoint = $state<PlanWaypoint | null>(null);

  // Pre-fill span when user clicks "Override" on an auto-detected segment
  let draftOverrideSpan = $state<{ fromKm: number; toKm: number } | null>(null);

  let workerClient: GpxEngineWorkerClient | null = null;
  let solveToken = 0;

  const startTimeISO = $derived(`2026-05-02T${flagOffTime || '06:00'}:00+08:00`);

  const finishWaypoint = $derived.by(() => {
    if (!course) return null;
    return waypoints.find((wp) => wp.km >= course!.distanceKm - 0.05) ?? null;
  });

  const overallCotMinutes = $derived.by(() => {
    if (finishWaypoint && finishWaypoint.cotMin !== null && finishWaypoint.cotMin > 0) {
      return finishWaypoint.cotMin;
    }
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

  async function loadGpxXml(
    xml: string,
    presets?: { flagOff?: string; targetSec?: number; sourceId?: DemoRouteMeta['id'] | 'custom' },
  ) {
    if (!workerClient) return;
    isParsing = true;
    parseError = null;
    hoveredKm = null;
    try {
      const parsed = await workerClient.parseGpx(xml);
      course = parsed;
      segmentOverrides = [];
      activeDemoId = presets?.sourceId ?? 'custom';

      waypoints = parsed.waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: wp.km,
        type: wp.type,
        restSec: wp.km >= parsed.distanceKm - 0.05 ? 0 : wp.defaultRestSec,
        cotMin: wp.cotMin,
        note: wp.desc,
      }));

      if (presets?.flagOff) {
        flagOffTime = presets.flagOff;
      }

      if (presets?.targetSec) {
        targetTotalSec = presets.targetSec;
      } else {
        const eKm = parsed.distanceKm + parsed.elevationGainM / 100;
        const estimatedSec = Math.round(((eKm / 5.5) * 3600) / 300) * 300;
        targetTotalSec = Math.max(1800, Math.min(48 * 3600, estimatedSec));
      }
    } catch (err) {
      parseError = err instanceof Error ? err.message : 'Unable to parse GPX file.';
    } finally {
      isParsing = false;
    }
  }

  async function loadDemoRoute(demo: DemoRouteMeta) {
    await loadGpxXml(demo.buildGpx(), {
      flagOff: demo.defaultFlagOff,
      targetSec: demo.defaultTargetSec,
      sourceId: demo.id,
    });
  }

  async function handleFile(file: File) {
    const text = await file.text();
    await loadGpxXml(text, { sourceId: 'custom' });
  }

  async function handleFileInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    await handleFile(file);
    input.value = '';
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault();
    if (e.dataTransfer?.types.includes('Files')) {
      isDraggingFile = true;
    }
  }

  function handleDragLeave(e: DragEvent) {
    if (e.currentTarget === e.target) {
      isDraggingFile = false;
    }
  }

  async function handleDrop(e: DragEvent) {
    e.preventDefault();
    isDraggingFile = false;
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      await handleFile(file);
    }
  }

  function openAddWaypointAtKm(km: number) {
    if (!course) return;
    const clampedKm = Math.max(0.1, Math.min(course.distanceKm - 0.05, km));
    modalMode = 'add';
    modalAutoEnableCot = false;
    editingWaypoint = {
      id: `wp-custom-${Date.now()}`,
      name: `AS ${waypoints.length + 1} (KM ${clampedKm.toFixed(1)})`,
      km: Number(clampedKm.toFixed(2)),
      type: 'aid',
      restSec: defaultRestSecondsForType('aid'),
      cotMin: null,
    };
    modalOpen = true;
  }

  function openEditWaypoint(waypointId: string, focusCot = false) {
    const found = waypoints.find((wp) => wp.id === waypointId);
    if (!found) return;
    modalMode = 'edit';
    modalAutoEnableCot = focusCot;
    editingWaypoint = { ...found };
    modalOpen = true;
  }

  function openEditFinishCot() {
    if (!course) return;
    if (finishWaypoint) {
      openEditWaypoint(finishWaypoint.id, true);
      return;
    }
    modalMode = 'add';
    modalAutoEnableCot = true;
    editingWaypoint = {
      id: 'wp-finish-cot',
      name: 'Finish',
      km: Number(course.distanceKm.toFixed(2)),
      type: 'checkpoint',
      restSec: 0,
      cotMin: null,
    };
    modalOpen = true;
  }

  function updateOverallCotMin(nextCotMin: number | null) {
    if (!course) return;
    const cleanCot =
      nextCotMin !== null && Number.isFinite(nextCotMin) && nextCotMin > 0
        ? Math.round(nextCotMin)
        : null;

    if (finishWaypoint) {
      waypoints = waypoints.map((wp) =>
        wp.id === finishWaypoint.id ? { ...wp, cotMin: cleanCot } : wp,
      );
      return;
    }

    if (cleanCot !== null) {
      const nextFinish: PlanWaypoint = {
        id: 'wp-finish-cot',
        name: 'Finish',
        km: Number(course.distanceKm.toFixed(2)),
        type: 'checkpoint',
        restSec: 0,
        cotMin: cleanCot,
      };
      waypoints = [...waypoints, nextFinish].sort((a, b) => a.km - b.km);
    }
  }

  function saveWaypoint(saved: PlanWaypoint) {
    const exists = waypoints.some((wp) => wp.id === saved.id);
    if (!exists) {
      waypoints = [...waypoints, saved].sort((a, b) => a.km - b.km);
    } else {
      waypoints = waypoints
        .map((wp) => (wp.id === saved.id ? saved : wp))
        .sort((a, b) => a.km - b.km);
    }
    modalOpen = false;
    modalAutoEnableCot = false;
    editingWaypoint = null;
  }

  function deleteWaypoint(id: string) {
    waypoints = waypoints.filter((wp) => wp.id !== id);
    modalOpen = false;
    modalAutoEnableCot = false;
    editingWaypoint = null;
  }

  function updateWaypointRest(id: string, restMinutes: number) {
    const safeMin = Number.isFinite(restMinutes) ? Math.max(0, Math.min(180, restMinutes)) : 0;
    waypoints = waypoints.map((wp) =>
      wp.id === id ? { ...wp, restSec: Math.round(safeMin * 60) } : wp,
    );
  }

  function addSegmentOverride(override: SegmentOverride) {
    segmentOverrides = [...segmentOverrides, override];
  }

  function removeSegmentOverride(index: number) {
    segmentOverrides = segmentOverrides.filter((_, i) => i !== index);
  }

  // Reactive Web Worker pacing solve (< 5ms)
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
    workerClient = new GpxEngineWorkerClient();
    const initial = DEMO_ROUTES.find((r) => r.id === 'mountain-36k') ?? DEMO_ROUTES[0]!;
    loadDemoRoute(initial);
  });

  onDestroy(() => {
    workerClient?.terminate();
  });
</script>

<!-- Drag-and-drop GPX wrapper -->
<div
  role="region"
  aria-label="GPX Pace Studio workspace"
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
  class="relative"
>
  {#if isDraggingFile}
    <div
      class="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-surface-container-lowest/90 dark:bg-surface-container-lowest/90 p-6"
    >
      <div
        class="flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-primary bg-surface-container-lowest dark:bg-surface-container-low px-10 py-8 text-center"
      >
        <span class="material-symbols-outlined text-[40px] text-primary">upload_file</span>
        <div class="text-headline-md text-on-surface">Drop your .GPX track anywhere</div>
        <div class="text-body-md text-on-surface-variant">
          Resamples to 100 m, smooths elevation, and extracts embedded &lt;wpt&gt; aid stations locally
        </div>
      </div>
    </div>
  {/if}

  <!-- Workspace Header + Curated Demo Switcher & GPX Upload -->
  <div class="mb-5 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
    <div>
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="inline-flex items-center rounded-sm bg-secondary-container px-2 py-0.5 text-label-sm uppercase text-secondary-on-container"
        >
          GPX Pace Studio
        </span>
        {#if solveMs !== null}
          <span class="telemetry text-metric-sm text-on-surface-variant">
            Solver {solveMs.toFixed(1)} ms
          </span>
        {/if}
        {#if course}
          <span class="telemetry text-body-sm text-on-surface-variant">
            · {course.points.length} pts @ 100 m
          </span>
        {/if}
      </div>
      <h1 class="mt-1 text-headline-lg text-on-surface">
        {course ? course.name : 'GPX Pace Studio'}
      </h1>
    </div>

    <div class="flex flex-wrap items-center gap-gutter-sm">
      <!-- Curated Demo Mode Switcher (Steep Skyrace + 36K + Mountain 50K+ Ultra) -->
      <div
        class="flex flex-wrap items-center gap-1 rounded border border-outline-variant bg-surface-container p-1"
        role="group"
        aria-label="Built-in demo routes"
      >
        {#each DEMO_ROUTES as demo (demo.id)}
          <button
            type="button"
            onclick={() => loadDemoRoute(demo)}
            title={demo.subtitle}
            class="rounded-sm px-2.5 py-1 text-label-md transition-colors duration-state-change {activeDemoId === demo.id
              ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
              : 'text-on-surface-variant hover:text-on-surface'}"
          >
            {demo.label}
          </button>
        {/each}
      </div>

      <label
        class="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-3.5 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
        <span>Upload .GPX</span>
        <input type="file" accept=".gpx,application/gpx+xml" onchange={handleFileInput} class="hidden" />
      </label>
    </div>
  </div>

  {#if parseError}
    <div
      role="alert"
      class="mb-5 flex items-center justify-between gap-2 rounded-md border border-status-danger bg-status-danger-bg px-4 py-3 text-body-md text-status-danger"
    >
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[20px]">error</span>
        <span>{parseError}</span>
      </div>
      <button
        type="button"
        onclick={() => (parseError = null)}
        class="text-label-md underline"
      >
        Dismiss
      </button>
    </div>
  {/if}

  <!-- Top Telemetry KPI Strip -->
  <section class="mb-5 grid grid-cols-2 gap-gutter-md sm:grid-cols-3 lg:grid-cols-6">
    <div
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
    >
      <div class="text-label-sm uppercase text-on-surface-variant">Distance</div>
      <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
        {formatMetric(course?.distanceKm, 1, ' km')}
      </div>
      <div class="mt-0.5 text-body-sm text-on-surface-variant">
        {waypoints.length} checkpoints
      </div>
    </div>

    <div
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
    >
      <div class="text-label-sm uppercase text-on-surface-variant">Elevation (+D)</div>
      <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
        {formatElevation(course?.elevationGainM, { signed: true })}
      </div>
      <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
        −{formatElevation(course?.elevationLossM)}
      </div>
    </div>

    <div
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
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
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
    >
      <div class="text-label-sm uppercase text-on-surface-variant">COT Tightness</div>
      <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
        {formatMetric(derivedMetrics?.effortPerHr, 2, ' e-km/h')}
      </div>
      <div class="mt-0.5 text-body-sm text-on-surface-variant">
        COT {overallCotMinutes ? formatDuration(overallCotMinutes * 60, { compact: true }) : '—'}
      </div>
    </div>

    <div
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
    >
      <div class="text-label-sm uppercase text-on-surface-variant">Base Flat Pace</div>
      <div class="mt-1 telemetry text-metric-lg text-primary">
        {formatPace(result?.baseFlatPaceSecPerKm)}
      </div>
      <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
        Move {formatPace(result?.avgMovingPaceSecPerKm)}
      </div>
    </div>

    <div
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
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
  <div class="grid grid-cols-1 gap-gutter-lg lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)]">
    <!-- Left 62%: 2D/3D Map + Synced Elevation/Pace Chart + Splits + Auto-Segments -->
    <div class="min-w-0 space-y-gutter-lg">
      <RouteMap
        points={course?.points ?? []}
        {waypoints}
        paceResult={result}
        {isDark}
        {hoveredKm}
        onHoverKm={(km) => (hoveredKm = km)}
        onAddWaypointAtKm={openAddWaypointAtKm}
        onEditWaypoint={openEditWaypoint}
      />

      <ElevationPaceChart
        points={course?.points ?? []}
        {waypoints}
        paceResult={result}
        {startTimeISO}
        {isDark}
        {hoveredKm}
        onHoverKm={(km) => (hoveredKm = km)}
        onAddWaypointAtKm={openAddWaypointAtKm}
        onEditWaypoint={openEditWaypoint}
      />

      <SplitsTable
        {result}
        {startTimeISO}
        {isParsing}
        onUpdateRest={updateWaypointRest}
        onAddCheckpoint={() =>
          openAddWaypointAtKm(course ? Number((course.distanceKm / 2).toFixed(1)) : 10)}
        onEditCheckpoint={openEditWaypoint}
        onEditFinishCot={openEditFinishCot}
        onHoverKm={(km) => (hoveredKm = km)}
      />

      <CourseSegmentsGrid
        segments={course?.segments ?? []}
        onHoverKm={(km) => (hoveredKm = km)}
        onOverrideSegment={(fromKm, toKm) => (draftOverrideSpan = { fromKm, toKm })}
      />
    </div>

    <!-- Right 38%: Sticky Pace Strategy Panel -->
    <div class="min-w-0">
      <PaceStrategyPanel
        maxKm={course?.distanceKm ?? 36}
        {targetTotalSec}
        overallCotMin={finishWaypoint?.cotMin ?? overallCotMinutes}
        {fatigueDrift}
        {flagOffTime}
        {startTimeISO}
        {segmentOverrides}
        {draftOverrideSpan}
        {result}
        onUpdateTargetSec={(sec) => (targetTotalSec = sec)}
        onUpdateOverallCotMin={updateOverallCotMin}
        onUpdateFatigueDrift={(drift) => (fatigueDrift = drift)}
        onUpdateFlagOffTime={(hhmm) => (flagOffTime = hhmm)}
        onAddOverride={addSegmentOverride}
        onRemoveOverride={removeSegmentOverride}
        onClearDraftOverride={() => (draftOverrideSpan = null)}
      />
    </div>
  </div>
</div>

<WaypointModal
  open={modalOpen}
  mode={modalMode}
  initialWaypoint={editingWaypoint}
  autoEnableCot={modalAutoEnableCot}
  maxKm={course?.distanceKm ?? 36}
  {startTimeISO}
  onSave={saveWaypoint}
  onDelete={deleteWaypoint}
  onClose={() => {
    modalOpen = false;
    modalAutoEnableCot = false;
    editingWaypoint = null;
  }}
/>
