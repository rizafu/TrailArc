<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    CotStatus,
    NutritionTargets,
    PacePlan,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    SegmentOverride,
  } from '../types/domain.ts';
  import {
    computeTrailMetrics,
    DEFAULT_NUTRITION_TARGETS,
    defaultRestSecondsForType,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
    type RacePreloadPayload,
  } from '../engine/index.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { DEMO_ROUTES, type DemoRouteMeta } from '../demo/demoRoute.ts';
  import RouteMap from './RouteMap.svelte';
  import ElevationPaceChart from './ElevationPaceChart.svelte';
  import PaceStrategyPanel from './PaceStrategyPanel.svelte';
  import SplitsTable from './SplitsTable.svelte';
  import CourseSegmentsGrid from './CourseSegmentsGrid.svelte';
  import WaypointModal from './WaypointModal.svelte';
  import RouteWeatherCard from './RouteWeatherCard.svelte';
  import NutritionGearCard from './NutritionGearCard.svelte';
  import ExportStudioModal from './exports/ExportStudioModal.svelte';

  interface Props {
    isDark: boolean;
    preloadedRace?: RacePreloadPayload | null;
    openExportSignal?: number;
    onConsumeExportSignal?: () => void;
    onClearPreload?: () => void;
    onSyncActivePlan?: (plan: PacePlan | null) => void;
  }

  let {
    isDark,
    preloadedRace = null,
    openExportSignal = 0,
    onConsumeExportSignal,
    onClearPreload,
    onSyncActivePlan,
  }: Props = $props();

  let activeDemoId = $state<DemoRouteMeta['id'] | 'custom'>('mountain-36k');
  let activeRaceContext = $state<RacePreloadPayload | null>(null);
  let lastAppliedPreloadKey = '';
  let isParsing = $state(false);
  let parseError = $state<string | null>(null);
  let solveMs = $state<number | null>(null);
  let isDraggingFile = $state(false);
  let exportModalOpen = $state(false);

  let course = $state<PreprocessedCourse | null>(null);
  let waypoints = $state<PlanWaypoint[]>([]);
  let segmentOverrides = $state<SegmentOverride[]>([]);
  let targetTotalSec = $state(9 * 3600);
  let fatigueDrift = $state(0.08);
  let flagOffTime = $state('06:00');
  let nutritionTargets = $state<NutritionTargets>({ ...DEFAULT_NUTRITION_TARGETS });
  let result = $state<PaceStrategyResult | null>(null);

  $effect(() => {
    if (openExportSignal > 0 && result && result.feasible) {
      exportModalOpen = true;
      onConsumeExportSignal?.();
    }
  });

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

  const startTimeISO = $derived(
    `${activeRaceContext?.race.startDate ?? '2026-05-02'}T${flagOffTime || '06:00'}:00+08:00`,
  );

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

  function buildOfficialWaypointsForDistance(
    payload: RacePreloadPayload,
    courseDistanceKm: number,
  ): PlanWaypoint[] {
    const official = payload.category.officialWaypoints ?? [];
    const mapped: PlanWaypoint[] = official
      .filter((wp) => wp.km > 0 && wp.km <= courseDistanceKm + 1.5)
      .map((wp, idx) => {
        const clampedKm = Math.min(courseDistanceKm, wp.km);
        const isFin = clampedKm >= courseDistanceKm - 0.1;
        return {
          id: `official-wp-${idx + 1}`,
          name: wp.name,
          km: Number(clampedKm.toFixed(2)),
          type: wp.type,
          restSec: isFin ? 0 : wp.defaultRestSec,
          cotMin: wp.cotMin,
        };
      });

    // Ensure Finish overall COT is present even if officialWaypoints omitted Finish
    const hasFinish = mapped.some((wp) => wp.km >= courseDistanceKm - 0.1);
    if (!hasFinish && payload.category.overallCotMinutes) {
      mapped.push({
        id: 'wp-finish-cot',
        name: 'Finish',
        km: Number(courseDistanceKm.toFixed(2)),
        type: 'checkpoint',
        restSec: 0,
        cotMin: payload.category.overallCotMinutes,
      });
    }

    return mapped.sort((a, b) => a.km - b.km);
  }

  async function loadGpxXml(
    xml: string,
    presets?: {
      flagOff?: string;
      targetSec?: number;
      sourceId?: DemoRouteMeta['id'] | 'custom';
      raceContext?: RacePreloadPayload | null;
    },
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

      const ctx = presets?.raceContext !== undefined ? presets.raceContext : activeRaceContext;

      const parsedWaypoints: PlanWaypoint[] = parsed.waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: wp.km,
        type: wp.type,
        restSec: wp.km >= parsed.distanceKm - 0.05 ? 0 : wp.defaultRestSec,
        cotMin: wp.cotMin,
        note: wp.desc,
      }));

      // If a race context is active and the uploaded GPX lacks embedded COTs, overlay official COP/COTs
      const gpxHasCots = parsedWaypoints.some((wp) => wp.cotMin !== null);
      if (ctx && !gpxHasCots && (ctx.category.officialWaypoints?.length || ctx.category.overallCotMinutes)) {
        waypoints = buildOfficialWaypointsForDistance(ctx, parsed.distanceKm);
      } else {
        waypoints = parsedWaypoints;
      }

      if (presets?.flagOff) {
        flagOffTime = presets.flagOff;
      } else if (ctx?.category.flagOffTime) {
        flagOffTime = ctx.category.flagOffTime;
      }

      if (presets?.targetSec) {
        targetTotalSec = presets.targetSec;
      } else if (ctx) {
        targetTotalSec = ctx.seededTargetSec;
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

  async function applyPreloadedRace(payload: RacePreloadPayload) {
    activeRaceContext = payload;
    if (payload.category.flagOffTime) {
      flagOffTime = payload.category.flagOffTime;
    }
    targetTotalSec = payload.seededTargetSec;

    if (payload.category.gpxUrl) {
      isParsing = true;
      parseError = null;
      try {
        const res = await fetch(payload.category.gpxUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const xml = await res.text();
        await loadGpxXml(xml, {
          flagOff: payload.category.flagOffTime ?? '06:00',
          targetSec: payload.seededTargetSec,
          sourceId: 'custom',
          raceContext: payload,
        });
        return;
      } catch (err) {
        parseError = `Could not fetch hosted GPX (${err instanceof Error ? err.message : String(err)}). You can upload the official GPX below.`;
      } finally {
        isParsing = false;
      }
    }

    // No hosted GPX: load the closest matching synthetic demo shape for exploration while preserving official race banner & COPs
    const dist = payload.category.distanceKm ?? 36;
    const fallbackDemo =
      dist <= 28
        ? DEMO_ROUTES[0]!
        : dist >= 46
          ? DEMO_ROUTES[2]!
          : DEMO_ROUTES[1]!;

    await loadGpxXml(fallbackDemo.buildGpx(), {
      flagOff: payload.category.flagOffTime ?? fallbackDemo.defaultFlagOff,
      targetSec: payload.seededTargetSec,
      sourceId: fallbackDemo.id,
      raceContext: payload,
    });
  }

  async function loadDemoRoute(demo: DemoRouteMeta) {
    activeRaceContext = null;
    onClearPreload?.();
    await loadGpxXml(demo.buildGpx(), {
      flagOff: demo.defaultFlagOff,
      targetSec: demo.defaultTargetSec,
      sourceId: demo.id,
      raceContext: null,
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

  let workerReady = $state(false);

  $effect(() => {
    const payload = preloadedRace;
    if (!workerReady || !payload) return;
    const key = `${payload.race.id}:${payload.category.id}:${payload.seededTargetSec}`;
    if (key === lastAppliedPreloadKey) return;
    lastAppliedPreloadKey = key;
    applyPreloadedRace(payload);
  });

  $effect(() => {
    if (!onSyncActivePlan || !course) return;
    onSyncActivePlan({
      raceId: activeRaceContext?.race.id ?? null,
      categoryId: activeRaceContext?.category.id ?? null,
      planName: activeRaceContext
        ? `${activeRaceContext.race.name} — ${activeRaceContext.category.label}`
        : course.name,
      startTimeISO,
      targetTotalSec,
      fatigueDrift,
      nutritionTargets: $state.snapshot(nutritionTargets),
      waypoints: $state.snapshot(waypoints),
      segmentOverrides: $state.snapshot(segmentOverrides),
    });
  });

  onMount(() => {
    workerClient = new GpxEngineWorkerClient();
    workerReady = true;
    if (!preloadedRace) {
      const initial = DEMO_ROUTES.find((r) => r.id === 'mountain-36k') ?? DEMO_ROUTES[0]!;
      loadDemoRoute(initial);
    }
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

  <!-- Active Race Context Banner (when launched from Calendar "Plan This Race") -->
  {#if activeRaceContext}
    <div
      class="mb-4 flex flex-col gap-3 rounded-md border border-primary/50 bg-secondary-container/40 px-4 py-3 md:flex-row md:items-center md:justify-between"
    >
      <div class="flex items-start gap-2.5">
        <span class="material-symbols-outlined mt-0.5 text-[20px] text-primary" aria-hidden="true">
          flag
        </span>
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-title-md text-on-surface">
              {activeRaceContext.race.name} — {activeRaceContext.category.label}
            </span>
            <span class="telemetry text-body-sm text-on-surface-variant">
              {activeRaceContext.race.startDate} · {activeRaceContext.race.location}
            </span>
          </div>
          <p class="text-body-sm text-on-surface-variant">
            {#if activeRaceContext.category.gpxUrl}
              Pre-loaded with official COP schedule, flag-off ({activeRaceContext.category.flagOffTime ?? '06:00'}), and seeded finish target.
            {:else}
              Official flag-off ({activeRaceContext.category.flagOffTime ?? '06:00'}) &amp; COP/COT schedule are active. Upload the official .GPX below to overlay them onto the real course (currently previewing on a similar synthetic profile).
            {/if}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        {#if activeRaceContext.category.gpxSourceUrl && !activeRaceContext.category.gpxUrl}
          <a
            href={activeRaceContext.category.gpxSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container px-2.5 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
          >
            <span class="material-symbols-outlined text-[16px]">download</span>
            Official GPX
          </a>
        {/if}
        <button
          type="button"
          onclick={() => {
            activeRaceContext = null;
            onClearPreload?.();
          }}
          class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container px-2.5 py-1.5 text-label-md text-on-surface-variant hover:text-on-surface"
        >
          Clear Race Context
        </button>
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
        class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3.5 py-2 text-label-lg text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
        <span>Upload .GPX</span>
        <input type="file" accept=".gpx,application/gpx+xml" onchange={handleFileInput} class="hidden" />
      </label>

      <button
        type="button"
        disabled={!result || !result.feasible}
        onclick={() => (exportModalOpen = true)}
        class="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-2 text-label-lg text-primary-on hover:bg-primary-hover disabled:opacity-45 transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">ios_share</span>
        <span>Export &amp; Crew</span>
      </button>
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

  <!-- Responsive 12-Column Grid (DESIGN.md Section 5):
       Desktop (lg+): Left 7/12 stacks Map+Chart on top and Splits/Nutrition/Weather below; Right 5/12 spans both rows for Pace Strategy Panel.
       Mobile (< lg): Natural DOM order puts Map+Chart -> Pace Strategy Panel -> Aid Splits -> Nutrition & Weather. -->
  <div class="grid grid-cols-1 items-start gap-gutter-lg lg:grid-cols-12">
    <!-- Block 1 (Desktop Top-Left 7/12): 2D/3D Map + Synced Elevation/Pace Chart -->
    <div class="min-w-0 space-y-gutter-lg lg:col-span-7">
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
    </div>

    <!-- Block 2 (Desktop Right 5/12 spanning 2 rows; Mobile right below Chart): Pace Strategy Panel -->
    <div class="min-w-0 lg:col-span-5 lg:row-span-2 lg:sticky lg:top-20">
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

    <!-- Block 3 (Desktop Bottom-Left 7/12): Aid-Station Splits, Nutrition/Gear, Weather & Course Segments -->
    <div class="min-w-0 space-y-gutter-lg lg:col-span-7">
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

      <NutritionGearCard
        legs={result?.legs ?? []}
        {waypoints}
        {nutritionTargets}
        onUpdateTargets={(next) => (nutritionTargets = next)}
        onEditWaypoint={(id) => openEditWaypoint(id, false)}
      />

      <RouteWeatherCard
        points={course?.points ?? []}
        legs={result?.legs ?? []}
        {startTimeISO}
      />

      <CourseSegmentsGrid
        segments={course?.segments ?? []}
        onHoverKm={(km) => (hoveredKm = km)}
        onOverrideSegment={(fromKm, toKm) => (draftOverrideSpan = { fromKm, toKm })}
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

<ExportStudioModal
  open={exportModalOpen}
  planName={activeRaceContext
    ? `${activeRaceContext.race.name} — ${activeRaceContext.category.label}`
    : (course?.name ?? 'TrailArc Pace Plan')}
  subtitle={activeRaceContext
    ? `${activeRaceContext.race.startDate} · ${activeRaceContext.race.location}`
    : `${startTimeISO.slice(0, 10)} · Flag-Off ${flagOffTime}`}
  {startTimeISO}
  {course}
  {waypoints}
  {result}
  {nutritionTargets}
  onClose={() => (exportModalOpen = false)}
/>
