<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    CotStatus,
    NutritionTargets,
    PacePlan,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    Race,
    RaceCategory,
    SegmentOverride,
  } from '../types/domain.ts';
  import {
    assessRaceReadiness,
    buildEnrichedGpx,
    computeEffortSliderBounds,
    computeTrailMetrics,
    DEFAULT_NUTRITION_TARGETS,
    defaultRestSecondsForType,
    downloadTextFile,
    estimateCourseAltitudeMultiplier,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
    interpolatePointAtKm,
    mergeCourseWaypoints,
    resolveStudioStartTimeISO,
    seedTargetSecondsForCategory,
    type RacePreloadPayload,
    type RunnerReadinessProfile,
  } from '../engine/index.ts';
  import { supportPromptStore } from '../stores/supportPromptStore.svelte.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { runnerProfileStore } from '../stores/runnerProfile.svelte.ts';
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

  type ExportTab = 'lockscreen' | 'credit_card' | 'a4_sheet' | 'gpx_crew';

  interface CatalogGpxOption {
    key: string;
    label: string;
    race: Race;
    category: RaceCategory;
  }

  interface Props {
    isDark: boolean;
    preloadedRace?: RacePreloadPayload | null;
    profile?: RunnerReadinessProfile | null;
    openExportSignal?: number;
    onBackToCalendar?: () => void;
    onConsumeExportSignal?: () => void;
    onClearPreload?: () => void;
    onSyncActivePlan?: (plan: PacePlan | null) => void;
  }

  let {
    isDark,
    preloadedRace = null,
    profile = null,
    openExportSignal = 0,
    onBackToCalendar,
    onConsumeExportSignal,
    onClearPreload,
    onSyncActivePlan,
  }: Props = $props();

  let activeDemoId = $state<DemoRouteMeta['id'] | 'custom'>('mountain-36k');
  let activeRaceContext = $state<RacePreloadPayload | null>(null);
  let isDemoFallback = $state(false);
  let catalogGpxOptions = $state<CatalogGpxOption[]>([]);
  let lastAppliedPreloadKey = '';
  let isParsing = $state(false);
  let parseError = $state<string | null>(null);
  let solveMs = $state<number | null>(null);
  let isDraggingFile = $state(false);
  let exportModalOpen = $state(false);
  let exportInitialTab = $state<ExportTab>('lockscreen');

  // Mobile (< 1024px) tab & utility state
  let mobileTab = $state<'map' | 'splits' | 'plan'>('map');
  let mobileToolsOpen = $state(false);
  let selectedLegIndex = $state<number | null>(null);
  let isDesktop = $state(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);

  let course = $state<PreprocessedCourse | null>(null);
  let waypoints = $state<PlanWaypoint[]>([]);
  let segmentOverrides = $state<SegmentOverride[]>([]);
  let targetTotalSec = $state(9 * 3600);
  let fatigueDrift = $state(0.08);
  let flagOffTime = $state('06:00');
  let customRaceDate = $state<string | null>(null);
  let nutritionTargets = $state<NutritionTargets>({ ...DEFAULT_NUTRITION_TARGETS });
  let result = $state<PaceStrategyResult | null>(null);

  $effect(() => {
    if (openExportSignal > 0 && result && result.feasible) {
      exportInitialTab = 'a4_sheet';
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

  const startTimeInfo = $derived(
    resolveStudioStartTimeISO({
      race: activeRaceContext?.race ?? null,
      customDateISO: customRaceDate,
      flagOffTime,
    }),
  );
  const startTimeISO = $derived(startTimeInfo.iso);

  const courseDisplayTitle = $derived(
    activeRaceContext
      ? `${activeRaceContext.race.name} — ${activeRaceContext.category.label}`
      : (course?.name ?? 'GPX Pace Studio'),
  );

  const courseShortTitle = $derived(
    activeRaceContext
      ? `${activeRaceContext.race.name} · ${activeRaceContext.category.label}`
      : (course?.name ?? 'GPX Pace Studio'),
  );

  const selectedRouteKey = $derived.by(() => {
    if (activeRaceContext && !isDemoFallback) {
      const candidate = `catalog:${activeRaceContext.race.id}:${activeRaceContext.category.id}`;
      if (catalogGpxOptions.some((o) => o.key === candidate)) {
        return candidate;
      }
      return 'custom';
    }
    if (activeDemoId !== 'custom') {
      return `demo:${activeDemoId}`;
    }
    return 'custom';
  });

  const maxCourseKm = $derived(course?.distanceKm ?? 36);

  const finishWaypoint = $derived.by(() => {
    if (!course) return null;
    return waypoints.find((wp) => wp.km >= course!.distanceKm - 0.15) ?? null;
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

  const sliderBounds = $derived(
    computeEffortSliderBounds({
      distanceKm: course?.distanceKm ?? 36,
      elevationGainM: course?.elevationGainM ?? 1500,
      overallCotMinutes,
      targetTotalSec,
    }),
  );
  const minSliderSec = $derived(sliderBounds.minSec);
  const maxSliderSec = $derived(sliderBounds.maxSec);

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

  // Identify highest-elevation checkpoint leg for Summit highlight (#F97316 left accent)
  const summitLegIndex = $derived.by<number | null>(() => {
    if (!course || !result?.feasible || result.legs.length === 0) return null;
    let bestIdx: number | null = null;
    let bestEle = -Infinity;
    for (const leg of result.legs) {
      const sample = interpolatePointAtKm(course.points, leg.toKm);
      const ele = sample?.ele;
      if (ele !== null && ele !== undefined && Number.isFinite(ele) && ele > bestEle) {
        bestEle = ele;
        bestIdx = leg.index;
      }
    }
    return bestIdx;
  });

  // Mini elevation profile geometry for Mobile SPLITS sticky strip
  const miniProfile = $derived.by(() => {
    const W = 340;
    const H = 44;
    const padX = 8;
    const padTop = 7;
    const padBottom = 4;
    const innerW = W - padX * 2;
    const innerH = H - padTop - padBottom;

    if (!course || course.points.length < 2) {
      return {
        linePath: '',
        areaPath: '',
        dots: [] as Array<{
          legIndex: number;
          x: number;
          y: number;
          name: string;
          km: number;
          isSummit: boolean;
        }>,
      };
    }

    const pts = course.points;
    const totalM = Math.max(1, pts[pts.length - 1]!.cumDistMeters);
    const eles = pts
      .map((p) => p.ele)
      .filter((e): e is number => e !== null && Number.isFinite(e));
    const minEle = eles.length > 0 ? Math.min(...eles) : 0;
    const maxEle = eles.length > 0 ? Math.max(...eles) : 100;
    const spanEle = Math.max(1, maxEle - minEle);

    const step = Math.max(1, Math.floor(pts.length / 72));
    const sampled: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i]!;
      const x = padX + (p.cumDistMeters / totalM) * innerW;
      const e = p.ele ?? minEle;
      const y = H - padBottom - ((e - minEle) / spanEle) * innerH;
      sampled.push([Number(x.toFixed(1)), Number(y.toFixed(1))]);
    }
    const lastP = pts[pts.length - 1]!;
    const lastX = Number((padX + innerW).toFixed(1));
    const lastY = Number(
      (H - padBottom - (((lastP.ele ?? minEle) - minEle) / spanEle) * innerH).toFixed(1),
    );
    if (sampled.length === 0 || sampled[sampled.length - 1]![0] < lastX - 1) {
      sampled.push([lastX, lastY]);
    }

    const linePath = sampled.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
    const areaPath = `${linePath} L ${lastX} ${H} L ${padX} ${H} Z`;

    const dots = (result?.legs ?? []).map((leg) => {
      const sample = interpolatePointAtKm(pts, leg.toKm);
      const kmRatio = Math.max(0, Math.min(1, (leg.toKm * 1000) / totalM));
      const x = Number((padX + kmRatio * innerW).toFixed(1));
      const e = sample?.ele ?? minEle;
      const y = Number((H - padBottom - ((e - minEle) / spanEle) * innerH).toFixed(1));
      return {
        legIndex: leg.index,
        x,
        y,
        name: leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, ''),
        km: leg.toKm,
        isSummit: summitLegIndex === leg.index,
      };
    });

    return { linePath, areaPath, dots };
  });

  const readinessStamp = $derived.by<{
    short: string;
    full: string;
    classes: string;
  }>(() => {
    if (!result || !result.feasible) {
      return {
        short: 'CHECK',
        full: 'ADJUST TARGET',
        classes: 'border-danger-red bg-status-danger-bg text-danger-red',
      };
    }
    const status: CotStatus = result.worstCotStatus;
    const marginText = formatCotMargin(result.worstCotMarginSec);
    if (status === 'safe') {
      return {
        short: 'READY',
        full: `READY · ${marginText} vs COT`,
        classes: 'border-trail-emerald bg-status-safe-bg text-trail-emerald',
      };
    }
    if (status === 'tight') {
      return {
        short: 'STRETCH',
        full: `STRETCH · ${marginText} vs COT`,
        classes: 'border-summit-orange bg-status-caution-bg text-status-caution',
      };
    }
    if (status === 'missed') {
      return {
        short: 'RISK',
        full: `RISK · ${marginText} vs COT`,
        classes: 'border-danger-red bg-status-danger-bg text-danger-red',
      };
    }
    return {
      short: profile ? `PI ${profile.itraIndex}` : 'NO COT',
      full: profile ? `ITRA ${profile.itraIndex} · NO COT SET` : 'NO COT SET',
      classes: 'border-ink/40 bg-sheet text-ink-muted',
    };
  });

  function openExportStudio(tab: ExportTab) {
    if (!result || !result.feasible) return;
    exportInitialTab = tab;
    exportModalOpen = true;
  }

  function directExportGpx() {
    if (!course) return;
    const xml = buildEnrichedGpx({
      planName: courseDisplayTitle,
      course,
      waypoints,
      result,
      startTimeISO,
    });
    const slug =
      courseDisplayTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'trailarc-plan';
    downloadTextFile(`${slug}-trailarc.gpx`, xml, 'application/gpx+xml;charset=utf-8');
    supportPromptStore.notifyExport('Waypoint GPX');
  }

  function seedTargetFromProfile() {
    if (!profile || !course) return;
    const validEles = course.points
      .map((p) => p.ele)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const assessment = assessRaceReadiness(profile, {
      distanceKm: course.distanceKm,
      elevationGainM: course.elevationGainM,
      summitElevationM: validEles.length > 0 ? Math.max(...validEles) : null,
      baseElevationM: validEles.length > 0 ? Math.min(...validEles) : null,
      overallCotMinutes,
    });
    if (assessment.predictedFinishSec !== null && Number.isFinite(assessment.predictedFinishSec)) {
      const rounded = Math.round(assessment.predictedFinishSec / 300) * 300;
      targetTotalSec = Math.max(1800, Math.min(72 * 3600, rounded));
    }
  }

  async function loadGpxXml(
    xml: string,
    presets?: {
      flagOff?: string;
      targetSec?: number;
      sourceId?: DemoRouteMeta['id'] | 'custom';
      raceContext?: RacePreloadPayload | null;
      fallbackMode?: boolean;
    },
  ) {
    if (!workerClient) return;
    isParsing = true;
    parseError = null;
    hoveredKm = null;
    selectedLegIndex = null;
    try {
      const parsed = await workerClient.parseGpx(xml);
      course = parsed;
      segmentOverrides = [];
      activeDemoId = presets?.sourceId ?? 'custom';
      const fallbackMode = Boolean(presets?.fallbackMode);
      isDemoFallback = fallbackMode;

      const ctx = presets?.raceContext !== undefined ? presets.raceContext : activeRaceContext;

      const parsedWaypoints: PlanWaypoint[] = parsed.waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: wp.km,
        type: wp.type,
        restSec: wp.km >= parsed.distanceKm - 0.15 ? 0 : wp.defaultRestSec,
        cotMin: wp.cotMin,
        note: wp.desc,
      }));

      // Preserve all GPX aid stations while merging official COPs + Finish COT cleanly
      waypoints = mergeCourseWaypoints(parsedWaypoints, {
        courseDistanceKm: parsed.distanceKm,
        officialWaypoints: ctx && !fallbackMode ? ctx.category.officialWaypoints : undefined,
        overallCotMinutes: ctx && !fallbackMode ? ctx.category.overallCotMinutes : null,
      });

      if (presets?.flagOff) {
        flagOffTime = presets.flagOff;
      } else if (ctx?.category.flagOffTime) {
        flagOffTime = ctx.category.flagOffTime;
      }

      if (presets?.targetSec) {
        targetTotalSec = presets.targetSec;
      } else if (ctx && !fallbackMode) {
        targetTotalSec = ctx.seededTargetSec;
      } else {
        const eKm = parsed.distanceKm + parsed.elevationGainM / 100;
        const validEles = parsed.points
          .map((p) => p.ele)
          .filter((v): v is number => v !== null && Number.isFinite(v));
        const maxEle = validEles.length > 0 ? Math.max(...validEles) : null;
        const minEle = validEles.length > 0 ? Math.min(...validEles) : undefined;
        const altMult = estimateCourseAltitudeMultiplier(maxEle, minEle, {
          acclimatization: runnerProfileStore.altitudeAcclimatization,
        });
        const estimatedSec = Math.round((((eKm / 5.5) * 3600) * altMult) / 300) * 300;
        targetTotalSec = Math.max(1800, Math.min(72 * 3600, estimatedSec));
      }
    } catch (err) {
      parseError = err instanceof Error ? err.message : 'Unable to parse GPX file.';
    } finally {
      isParsing = false;
    }
  }

  async function applyPreloadedRace(payload: RacePreloadPayload) {
    activeRaceContext = payload;
    customRaceDate = null;
    if (payload.category.flagOffTime) {
      flagOffTime = payload.category.flagOffTime;
    }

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
          fallbackMode: false,
        });
        return;
      } catch (err) {
        parseError = `Could not fetch hosted GPX (${err instanceof Error ? err.message : String(err)}). Loaded a demo silhouette — upload the official .GPX below.`;
      } finally {
        isParsing = false;
      }
    }

    const dist = payload.category.distanceKm ?? 36;
    const fallbackDemo =
      dist <= 28
        ? DEMO_ROUTES[0]!
        : dist >= 46
          ? DEMO_ROUTES[2]!
          : DEMO_ROUTES[1]!;

    // Keep demo track's realistic target time so a 162K seeded target is never forced onto a 54K demo silhouette
    await loadGpxXml(fallbackDemo.buildGpx(), {
      flagOff: payload.category.flagOffTime ?? fallbackDemo.defaultFlagOff,
      targetSec: fallbackDemo.defaultTargetSec,
      sourceId: fallbackDemo.id,
      raceContext: payload,
      fallbackMode: true,
    });
  }

  async function loadDemoRoute(demo: DemoRouteMeta) {
    activeRaceContext = null;
    customRaceDate = null;
    isDemoFallback = false;
    onClearPreload?.();
    await loadGpxXml(demo.buildGpx(), {
      flagOff: demo.defaultFlagOff,
      targetSec: demo.defaultTargetSec,
      sourceId: demo.id,
      raceContext: null,
      fallbackMode: false,
    });
  }

  async function handleSelectRouteKey(key: string) {
    if (key.startsWith('demo:')) {
      const id = key.slice('demo:'.length);
      const found = DEMO_ROUTES.find((d) => d.id === id);
      if (found) await loadDemoRoute(found);
      return;
    }
    if (key.startsWith('catalog:')) {
      const opt = catalogGpxOptions.find((o) => o.key === key);
      if (!opt) return;
      const seededTargetSec = seedTargetSecondsForCategory(opt.category, profile);
      await applyPreloadedRace({
        race: opt.race,
        category: opt.category,
        seededTargetSec,
      });
    }
  }

  async function handleFile(file: File) {
    const text = await file.text();
    // If replacing a demo fallback for an active catalog race, keep the race context and apply real race metadata
    await loadGpxXml(text, {
      sourceId: 'custom',
      raceContext: activeRaceContext,
      flagOff: activeRaceContext?.category.flagOffTime ?? undefined,
      targetSec: activeRaceContext && isDemoFallback ? activeRaceContext.seededTargetSec : undefined,
      fallbackMode: false,
    });
  }

  async function handleFileInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    await handleFile(file);
    input.value = '';
    mobileToolsOpen = false;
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

  async function loadCatalogGpxOptions() {
    try {
      const res = await fetch('./data/races.json');
      if (!res.ok) return;
      const races = (await res.json()) as Race[];
      if (!Array.isArray(races)) return;
      const opts: CatalogGpxOption[] = [];
      const sorted = [...races].sort(
        (a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name),
      );
      for (const race of sorted) {
        for (const category of race.categories) {
          if (category.gpxUrl) {
            opts.push({
              key: `catalog:${race.id}:${category.id}`,
              label: `${race.name} — ${category.label}`,
              race,
              category,
            });
          }
        }
      }
      catalogGpxOptions = opts;
    } catch {
      // catalog picker is optional enhancement
    }
  }

  // Reactive Web Worker pacing solve (< 5ms)
  $effect(() => {
    const activeCourse = course;
    const activeWaypoints = waypoints;
    const activeTarget = targetTotalSec;
    const activeDrift = fatigueDrift;
    const activeAltitude = runnerProfileStore.altitudeAcclimatization;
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
        altitudeAcclimatization: activeAltitude,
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
      planName: courseDisplayTitle,
      startTimeISO,
      targetTotalSec,
      fatigueDrift,
      altitudeAcclimatization: runnerProfileStore.altitudeAcclimatization,
      nutritionTargets: $state.snapshot(nutritionTargets),
      waypoints: $state.snapshot(waypoints),
      segmentOverrides: $state.snapshot(segmentOverrides),
    });
  });

  onMount(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const syncViewport = () => {
      isDesktop = mq.matches;
    };
    syncViewport();
    mq.addEventListener('change', syncViewport);

    void loadCatalogGpxOptions();

    workerClient = new GpxEngineWorkerClient();
    workerReady = true;
    if (!preloadedRace) {
      const initial = DEMO_ROUTES.find((r) => r.id === 'mountain-36k') ?? DEMO_ROUTES[0]!;
      loadDemoRoute(initial);
    }

    return () => {
      mq.removeEventListener('change', syncViewport);
    };
  });

  onDestroy(() => {
    workerClient?.terminate();
  });
</script>

<!-- Drag-and-drop GPX Workspace -->
<div
  role="region"
  aria-label="GPX Pace Studio workspace"
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
  class="relative flex min-h-[100dvh] flex-col bg-sheet lg:block lg:min-h-0 lg:bg-transparent"
>
  {#if isDraggingFile}
    <div
      class="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-sheet/95 p-6"
    >
      <div
        class="bg-topo-contours flex flex-col items-center gap-3 rounded-[2px] border-2 border-dashed border-ink px-10 py-8 text-center"
      >
        <span class="material-symbols-outlined text-[40px] text-trail-emerald">upload_file</span>
        <div class="font-display text-2xl font-extrabold uppercase text-ink">
          Drop your .GPX track anywhere
        </div>
        <div class="font-sans text-sm text-ink-muted">
          Resamples to 100 m, smooths elevation, and extracts embedded &lt;wpt&gt; aid stations locally
        </div>
      </div>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════════
       MOBILE (< 1024px) STICKY COMPACT TOP HEADER + FULL-WIDTH MAP | SPLITS | PLAN
       ═══════════════════════════════════════════════════════════════════════ -->
  <header
    class="ta-no-print lg:hidden sticky top-0 z-30 flex h-12 w-full items-center justify-between gap-2 border-b border-ink bg-sheet-alt px-3"
  >
    <div class="flex min-w-0 items-center gap-2">
      <button
        type="button"
        onclick={() => onBackToCalendar?.()}
        aria-label="Back to race calendar"
        class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] text-ink hover:bg-sheet"
      >
        <span class="material-symbols-outlined text-[20px]">arrow_back</span>
      </button>
      <h1 class="truncate font-display text-lg font-extrabold uppercase tracking-tight text-ink">
        {courseShortTitle}
      </h1>
    </div>

    <div class="flex shrink-0 items-center gap-1.5">
      <span
        class="rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tabular-nums {readinessStamp.classes}"
      >
        {readinessStamp.short}
      </span>

      <button
        type="button"
        onclick={() => (mobileToolsOpen = !mobileToolsOpen)}
        aria-label="Toggle route and GPX options"
        aria-expanded={mobileToolsOpen}
        class="inline-flex h-7 w-7 items-center justify-center rounded-[2px] border border-ink text-ink {mobileToolsOpen
          ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
          : 'bg-sheet'}"
      >
        <span class="material-symbols-outlined text-[16px]">tune</span>
      </button>
    </div>
  </header>

  <!-- Mobile Edge-to-Edge Route Switcher / Upload / Watch GPX Drawer (toggled via tune icon) -->
  {#if mobileToolsOpen}
    <div class="lg:hidden border-b border-ink bg-sheet-alt px-3 py-3 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Route &amp; GPX Track
        </span>
        <div class="flex items-center gap-1.5">
          <label
            class="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-ink bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink"
          >
            <span class="material-symbols-outlined text-[14px]">upload_file</span>
            <span>Upload .GPX</span>
            <input type="file" accept=".gpx,application/gpx+xml" onchange={handleFileInput} class="hidden" />
          </label>
          <button
            type="button"
            disabled={!course}
            onclick={() => {
              directExportGpx();
              mobileToolsOpen = false;
            }}
            class="inline-flex items-center gap-1 rounded-[2px] bg-ink px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-white disabled:opacity-45 dark:bg-white dark:text-slate-950"
          >
            <span class="material-symbols-outlined text-[14px]">watch</span>
            <span>Export GPX</span>
          </button>
        </div>
      </div>

      <select
        aria-label="Select official race GPX or demo course"
        value={selectedRouteKey}
        onchange={(e) => {
          void handleSelectRouteKey((e.currentTarget as HTMLSelectElement).value);
          mobileToolsOpen = false;
        }}
        class="w-full rounded-[2px] border border-ink/50 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
      >
        {#if catalogGpxOptions.length > 0}
          <optgroup label={`Official Race GPX (${catalogGpxOptions.length})`}>
            {#each catalogGpxOptions as opt (opt.key)}
              <option value={opt.key}>{opt.label}</option>
            {/each}
          </optgroup>
        {/if}
        <optgroup label="Demo Courses">
          {#each DEMO_ROUTES as demo (demo.id)}
            <option value={`demo:${demo.id}`}>{demo.label}</option>
          {/each}
        </optgroup>
        {#if selectedRouteKey === 'custom'}
          <option value="custom">Custom Uploaded GPX</option>
        {/if}
      </select>

      <div class="flex items-center justify-between gap-2 border-t border-dashed border-ink/20 pt-2">
        <label class="flex items-center gap-1.5 font-sans text-xs text-ink-muted">
          <span>Flag-Off ({startTimeInfo.tzLabel})</span>
          <input
            type="time"
            value={flagOffTime}
            oninput={(e) => (flagOffTime = (e.currentTarget as HTMLInputElement).value)}
            class="rounded-[2px] border border-ink bg-sheet px-1.5 py-0.5 font-mono text-xs tabular-nums text-ink"
          />
        </label>
        <div class="flex items-center gap-1">
          {#each [
            { label: 'Even', val: 0 },
            { label: '+8%', val: 0.08 },
            { label: '+15%', val: 0.15 },
          ] as p (p.label)}
            <button
              type="button"
              onclick={() => (fatigueDrift = p.val)}
              class="rounded-[2px] border border-ink px-2 py-0.5 font-mono text-[10px] font-semibold {Math.abs(fatigueDrift - p.val) < 0.01
                ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                : 'bg-sheet text-ink'}"
            >
              {p.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 border-t border-dashed border-ink/20 pt-2">
        <span class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Altitude (&gt;1,500m)
        </span>
        <div
          class="inline-grid grid-cols-3 divide-x divide-ink/35 rounded-[2px] border border-ink bg-sheet"
          role="radiogroup"
          aria-label="Mobile altitude slowdown mode"
        >
          {#each [
            { value: 'lowland' as const, label: 'LOWLAND' },
            { value: 'acclimatized' as const, label: 'ACCLIM' },
            { value: 'off' as const, label: 'OFF' },
          ] as mode (mode.value)}
            <button
              type="button"
              role="radio"
              aria-checked={runnerProfileStore.altitudeAcclimatization === mode.value}
              onclick={() => runnerProfileStore.setAltitudeAcclimatization(mode.value)}
              class="px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {runnerProfileStore.altitudeAcclimatization === mode.value
                ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                : 'bg-sheet text-ink-muted hover:text-ink'}"
            >
              {mode.label}
            </button>
          {/each}
        </div>
      </div>
    </div>
  {/if}

  <!-- Mobile Full-Width Segmented View Switcher: MAP | SPLITS | PLAN -->
  <div
    class="ta-no-print lg:hidden sticky top-12 z-20 grid w-full grid-cols-3 border-b border-ink bg-sheet-alt"
    role="tablist"
    aria-label="Mobile Pace Studio view"
  >
    {#each [
      { id: 'map' as const, label: 'MAP' },
      { id: 'splits' as const, label: 'SPLITS' },
      { id: 'plan' as const, label: 'PLAN' },
    ] as tab (tab.id)}
      <button
        type="button"
        role="tab"
        aria-selected={mobileTab === tab.id}
        onclick={() => (mobileTab = tab.id)}
        class="py-2.5 text-center font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {mobileTab === tab.id
          ? 'border-b-2 border-ink text-ink'
          : 'border-b-2 border-transparent text-ink-muted'}"
      >
        {tab.label}
      </button>
    {/each}
  </div>

  <!-- ═══════════════════════════════════════════════════════════════════════
       DESKTOP (lg+) SINGLE-ROW SUBHEADER CONTROL STRIP
       ═══════════════════════════════════════════════════════════════════════ -->
  <section
    class="ta-no-print hidden lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(230px,0.8fr)_auto] lg:items-center lg:gap-4 border-b border-ink bg-sheet-alt px-4 py-3"
  >
    <!-- Left: Course Title + Sharp Readiness Badge -->
    <div class="min-w-0">
      <div class="flex items-center gap-2 min-w-0">
        <h1
          class="truncate font-display text-2xl font-extrabold uppercase tracking-tight text-ink"
          title={courseDisplayTitle}
        >
          {courseDisplayTitle}
        </h1>
        <span
          class="shrink-0 rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tabular-nums {readinessStamp.classes}"
        >
          {readinessStamp.full}
        </span>
      </div>
      <div class="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
        <span>{formatMetric(course?.distanceKm, 1, ' km')}</span>
        <span>{formatElevation(course?.elevationGainM, { signed: true })}</span>
        <span>E-KM {formatMetric(derivedMetrics?.effortKm, 1)}</span>
        <span>BASE {formatPace(result?.baseFlatPaceSecPerKm)}</span>
        {#if result && result.feasible && result.highAltitudePct > 0}
          <span
            class="rounded-[2px] border border-summit-orange/50 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-summit-orange"
            title="Route share above 1,500m and hypoxic pace cost (Bassett 1999)"
          >
            &gt;1,500m: {Math.round(result.highAltitudePct)}%{result.altitudePenaltySec >= 60
              ? ` · +${formatDuration(result.altitudePenaltySec, { compact: true })} ALT`
              : runnerProfileStore.altitudeAcclimatization === 'off'
                ? ' · OFF'
                : ''}
          </span>
        {/if}
        {#if solveMs !== null}
          <span>· {solveMs.toFixed(1)} ms</span>
        {/if}
      </div>
    </div>

    <!-- Center: Target Finish HH:MM:SS + Effort-KM Scaled Slider -->
    <div class="flex min-w-0 flex-col gap-1">
      <div class="flex items-baseline justify-between gap-2">
        <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          TARGET FINISH
        </span>
        <span class="font-mono text-base font-semibold tabular-nums text-ink">
          {formatDuration(targetTotalSec)}
        </span>
      </div>
      <input
        type="range"
        min={minSliderSec}
        max={maxSliderSec}
        step={300}
        value={Math.max(minSliderSec, Math.min(maxSliderSec, targetTotalSec))}
        oninput={(e) => (targetTotalSec = Number((e.currentTarget as HTMLInputElement).value))}
        aria-label="Target finish time"
        class="ta-slider w-full"
      />
    </div>

    <!-- Right: Catalog/Demo Switcher + Upload .GPX + SHARE STORY + EXPORT GPX -->
    <div class="flex shrink-0 items-center gap-1.5">
      <select
        aria-label="Select official race GPX or demo course"
        value={selectedRouteKey}
        onchange={(e) => void handleSelectRouteKey((e.currentTarget as HTMLSelectElement).value)}
        class="h-8 max-w-[185px] rounded-[2px] border border-ink/40 bg-sheet px-2 font-sans text-xs font-medium text-ink focus:border-ink focus:outline-none"
      >
        {#if catalogGpxOptions.length > 0}
          <optgroup label={`Official Race GPX (${catalogGpxOptions.length})`}>
            {#each catalogGpxOptions as opt (opt.key)}
              <option value={opt.key}>{opt.label}</option>
            {/each}
          </optgroup>
        {/if}
        <optgroup label="Demo Courses">
          {#each DEMO_ROUTES as demo (demo.id)}
            <option value={`demo:${demo.id}`}>{demo.label}</option>
          {/each}
        </optgroup>
        {#if selectedRouteKey === 'custom'}
          <option value="custom">Custom GPX</option>
        {/if}
      </select>

      <label
        class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:border-ink transition-colors duration-100"
        title="Upload .GPX file"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">upload_file</span>
        <span>.GPX</span>
        <input type="file" accept=".gpx,application/gpx+xml" onchange={handleFileInput} class="hidden" />
      </label>

      <button
        type="button"
        disabled={!result || !result.feasible}
        onclick={() => openExportStudio('gpx_crew')}
        class="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-ink bg-sheet px-2.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white disabled:opacity-45 dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">share</span>
        <span>SHARE</span>
      </button>

      <button
        type="button"
        disabled={!course}
        onclick={directExportGpx}
        class="inline-flex h-8 items-center gap-1.5 rounded-[2px] bg-ink px-2.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald disabled:opacity-45 dark:bg-white dark:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">download</span>
        <span>EXPORT GPX</span>
      </button>
    </div>
  </section>

  <!-- Active Race Context / Demo Fallback Banner -->
  {#if activeRaceContext}
    {#if isDemoFallback}
      <div
        role="status"
        class="flex flex-wrap items-center justify-between gap-2 border-b border-summit-orange bg-status-caution-bg px-3 py-2 text-xs lg:mx-4 lg:mt-4 lg:rounded-[2px] lg:border"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="material-symbols-outlined shrink-0 text-[16px] text-summit-orange" aria-hidden="true">
            warning
          </span>
          <span class="font-sans text-ink">
            <strong class="font-mono text-[11px] uppercase text-summit-orange">DEMO SILHOUETTE</strong>
            · No hosted GPX for <strong>{activeRaceContext.race.name} ({activeRaceContext.category.label})</strong>. Upload the official file to compute exact splits.
          </span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <label
            class="inline-flex cursor-pointer items-center gap-1 rounded-[2px] bg-ink px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950"
          >
            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">upload_file</span>
            <span>Upload .GPX</span>
            <input type="file" accept=".gpx,application/gpx+xml" onchange={handleFileInput} class="hidden" />
          </label>
          {#if activeRaceContext.category.gpxSourceUrl}
            <a
              href={activeRaceContext.category.gpxSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="rounded-[2px] border border-ink bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase text-ink"
            >
              Source
            </a>
          {/if}
          <button
            type="button"
            onclick={() => {
              activeRaceContext = null;
              isDemoFallback = false;
              onClearPreload?.();
            }}
            class="font-sans text-[11px] font-semibold uppercase text-ink-muted hover:text-ink"
          >
            Clear
          </button>
        </div>
      </div>
    {:else}
      <div
        class="flex items-center justify-between gap-2 border-b border-ink bg-status-safe-bg px-3 py-2 text-xs lg:mx-4 lg:mt-4 lg:rounded-[2px] lg:border"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="material-symbols-outlined shrink-0 text-[16px] text-trail-emerald" aria-hidden="true">
            flag
          </span>
          <span class="truncate font-sans text-ink">
            <strong class="font-semibold">{activeRaceContext.race.name} ({activeRaceContext.category.label})</strong>
            · <span class="font-mono tabular-nums">{startTimeInfo.dateISO}</span>
            · Flag-off <span class="font-mono tabular-nums">{flagOffTime} {startTimeInfo.tzLabel}</span>
          </span>
        </div>
        <button
          type="button"
          onclick={() => {
            activeRaceContext = null;
            customRaceDate = null;
            onClearPreload?.();
          }}
          class="shrink-0 font-sans text-[11px] font-semibold uppercase text-ink-muted hover:text-ink"
        >
          Clear
        </button>
      </div>
    {/if}
  {/if}

  {#if parseError}
    <div
      role="alert"
      class="flex items-center justify-between gap-2 border-b border-danger-red bg-status-danger-bg px-3 py-2.5 font-sans text-xs text-danger-red lg:mx-4 lg:mt-4 lg:rounded-[2px] lg:border"
    >
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px]">error</span>
        <span>{parseError}</span>
      </div>
      <button type="button" onclick={() => (parseError = null)} class="underline font-semibold shrink-0">
        Dismiss
      </button>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════════
       MAIN WORKSPACE
       Desktop (lg+): 2-Column Split (1.65fr Map+Elevation | 1fr Checkpoint Roadbook)
       Mobile (< lg): Edge-to-Edge Cardless Tab 1 (MAP) or Tab 2 (SPLITS)
       ═══════════════════════════════════════════════════════════════════════ -->
  <div class="lg:grid lg:grid-cols-[1.65fr_1fr] lg:items-start lg:gap-4 lg:p-4 {mobileTab === 'plan' ? 'hidden lg:grid' : 'flex-1'}">
    <!-- LEFT COLUMN / MOBILE TAB 1 (MAP) -->
    <div
      class="min-w-0 lg:block lg:space-y-4 {mobileTab === 'map' ? 'block' : 'hidden'}"
    >
      <!-- Full-Bleed MapLibre Canvas (mobile) / Bordered Top Sheet (desktop) -->
      <RouteMap
        points={course?.points ?? []}
        {waypoints}
        paceResult={result}
        {isDark}
        {hoveredKm}
        isVisible={isDesktop || mobileTab === 'map'}
        onHoverKm={(km) => (hoveredKm = km)}
        onAddWaypointAtKm={openAddWaypointAtKm}
        onEditWaypoint={openEditWaypoint}
      />

      <!-- Mobile-Only Full-Width 4-Column KPI Strip -->
      <div
        class="lg:hidden grid w-full grid-cols-4 divide-x divide-grid-line border-b border-ink bg-sheet"
      >
        <div class="px-2 py-2 text-center">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">DIST</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
            {formatMetric(course?.distanceKm, 1, 'k')}
          </div>
        </div>
        <div class="px-2 py-2 text-center">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">GAIN</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
            {formatElevation(course?.elevationGainM, { signed: true })}
          </div>
        </div>
        <div class="px-2 py-2 text-center">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">EFFORT</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
            {formatMetric(derivedMetrics?.effortKm, 1)}
          </div>
        </div>
        <div class="px-2 py-2 text-center">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">TARGET</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-trail-emerald">
            {formatDuration(targetTotalSec, { compact: true })}
          </div>
        </div>
      </div>

      <!-- Full-Bleed Elevation Profile (mobile h-[180px]) / Bordered Bottom Sheet (desktop) -->
      <ElevationPaceChart
        points={course?.points ?? []}
        {waypoints}
        paceResult={result}
        {startTimeISO}
        {isDark}
        {hoveredKm}
        isVisible={isDesktop || mobileTab === 'map'}
        onHoverKm={(km) => (hoveredKm = km)}
        onAddWaypointAtKm={openAddWaypointAtKm}
        onEditWaypoint={openEditWaypoint}
      />

      <!-- Mobile-Only Full-Width Target Pace Slider Band -->
      <div class="lg:hidden w-full border-b border-ink bg-sheet-alt px-3 pt-3 pb-5">
        <div class="flex items-baseline justify-between gap-2">
          <span class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            TARGET FINISH
          </span>
          <span class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatDuration(targetTotalSec)}
          </span>
        </div>
        <input
          type="range"
          min={minSliderSec}
          max={maxSliderSec}
          step={300}
          value={Math.max(minSliderSec, Math.min(maxSliderSec, targetTotalSec))}
          oninput={(e) => (targetTotalSec = Number((e.currentTarget as HTMLInputElement).value))}
          aria-label="Target finish time slider"
          class="ta-slider mt-2 w-full"
        />
        <div class="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
          <span>BASE {formatPace(result?.baseFlatPaceSecPerKm)}</span>
          {#if result && result.feasible && result.highAltitudePct > 0}
            <span
              class="rounded-[2px] border border-summit-orange/50 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-summit-orange"
            >
              &gt;1,500m: {Math.round(result.highAltitudePct)}%{result.altitudePenaltySec >= 60
                ? ` · +${formatDuration(result.altitudePenaltySec, { compact: true })} ALT`
                : runnerProfileStore.altitudeAcclimatization === 'off'
                  ? ' · OFF'
                  : ''}
            </span>
          {/if}
          <span>COT {formatCotMargin(result?.worstCotMarginSec)}</span>
        </div>
      </div>
    </div>

    <!-- RIGHT COLUMN / MOBILE TAB 2 (SPLITS) -->
    <div
      class="min-w-0 lg:flex lg:flex-col {mobileTab === 'splits' ? 'flex flex-col' : 'hidden'}"
    >
      <!-- Mobile-Only Sticky Mini Elevation Strip (h-14) aligned flush at top-[87px] below 48px header + 39px tabs -->
      <div
        class="lg:hidden sticky top-[87px] z-10 flex h-14 w-full items-center border-b border-ink bg-sheet px-2"
      >
        {#if miniProfile.linePath}
          <svg
            viewBox="0 0 340 44"
            preserveAspectRatio="none"
            class="block h-full w-full"
            aria-label="Mini elevation course profile with checkpoints"
          >
            <defs>
              <linearGradient id="mobile-mini-ele-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#15803D" stop-opacity="0.16" />
                <stop offset="100%" stop-color="#15803D" stop-opacity="0" />
              </linearGradient>
            </defs>
            <path d={miniProfile.areaPath} fill="url(#mobile-mini-ele-grad)" />
            <path
              d={miniProfile.linePath}
              fill="none"
              stroke="#15803D"
              stroke-width="1.75"
              vector-effect="non-scaling-stroke"
            />
            {#each miniProfile.dots as dot (dot.legIndex)}
              {@const isActive = selectedLegIndex === dot.legIndex}
              {#if isActive}
                <circle
                  cx={dot.x}
                  cy={dot.y}
                  r="6.5"
                  fill="rgba(249, 115, 22, 0.25)"
                  stroke="#0F172A"
                  stroke-width="1"
                />
              {/if}
              <circle
                cx={dot.x}
                cy={dot.y}
                r={isActive || dot.isSummit ? '4' : '3'}
                fill="#F97316"
                stroke="#FFFFFF"
                stroke-width="1.25"
              />
            {/each}
          </svg>
        {:else}
          <span class="font-mono text-[11px] text-ink-muted">Elevation profile loading…</span>
        {/if}
      </div>

      <!-- Checkpoint Roadbook (Desktop full-height sheet + Mobile 5-column zero-scroll table) -->
      <SplitsTable
        {result}
        {startTimeISO}
        {isParsing}
        {summitLegIndex}
        {selectedLegIndex}
        onSelectLeg={(legIndex, km) => {
          selectedLegIndex = legIndex;
          hoveredKm = km;
        }}
        onUpdateRest={updateWaypointRest}
        onAddCheckpoint={() =>
          openAddWaypointAtKm(course ? Number((course.distanceKm / 2).toFixed(1)) : 10)}
        onEditCheckpoint={openEditWaypoint}
        onEditFinishCot={openEditFinishCot}
        onHoverKm={(km) => (hoveredKm = km)}
        onExportLockScreen={() => openExportStudio('lockscreen')}
        onPrintRoadbook={() => openExportStudio('a4_sheet')}
      />
    </div>
  </div>

  <!-- ═══════════════════════════════════════════════════════════════════════
       SECONDARY ROADBOOK MODULES (Strategy, Fueling, Weather, Segments)
       Desktop (lg+): 2-Column Split below Main Workspace
       Mobile (< lg): Edge-to-Edge Tab 3 (PLAN)
       ═══════════════════════════════════════════════════════════════════════ -->
  <div
    class="{mobileTab === 'plan' ? 'flex flex-1 flex-col' : 'hidden'} lg:grid lg:grid-cols-[1.65fr_1fr] lg:items-start lg:gap-4 lg:px-4 lg:pb-8"
  >
    <div class="order-2 min-w-0 lg:order-1 lg:space-y-4">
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
        onOverrideSegment={(fromKm, toKm) => {
          draftOverrideSpan = { fromKm, toKm };
          if (!isDesktop) {
            mobileTab = 'plan';
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
      />
    </div>

    <div class="order-1 min-w-0 lg:order-2">
      <PaceStrategyPanel
        maxKm={maxCourseKm}
        {minSliderSec}
        {maxSliderSec}
        {targetTotalSec}
        overallCotMin={finishWaypoint?.cotMin ?? overallCotMinutes}
        {fatigueDrift}
        altitudeAcclimatization={runnerProfileStore.altitudeAcclimatization}
        {flagOffTime}
        raceDateISO={startTimeInfo.dateISO}
        tzLabel={startTimeInfo.tzLabel}
        {startTimeISO}
        {profile}
        {segmentOverrides}
        {draftOverrideSpan}
        {result}
        onUpdateTargetSec={(sec) => (targetTotalSec = sec)}
        onUpdateOverallCotMin={updateOverallCotMin}
        onUpdateFatigueDrift={(drift) => (fatigueDrift = drift)}
        onUpdateAltitudeAcclimatization={(mode) => runnerProfileStore.setAltitudeAcclimatization(mode)}
        onUpdateFlagOffTime={(hhmm) => (flagOffTime = hhmm)}
        onUpdateRaceDate={(isoDate) => (customRaceDate = isoDate || null)}
        onSeedFromProfile={seedTargetFromProfile}
        onAddOverride={addSegmentOverride}
        onRemoveOverride={removeSegmentOverride}
        onClearDraftOverride={() => (draftOverrideSpan = null)}
      />
    </div>
  </div>

  <!-- ═══════════════════════════════════════════════════════════════════════
       MOBILE (< 1024px) DOCKED EDGE-TO-EDGE EXPORT BAR
       ═══════════════════════════════════════════════════════════════════════ -->
  <div
    class="ta-no-print lg:hidden sticky bottom-0 z-30 mt-auto grid w-full grid-cols-2 gap-2 border-t border-ink bg-sheet px-3 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]"
  >
    <button
      type="button"
      disabled={!result || !result.feasible}
      onclick={() => openExportStudio('lockscreen')}
      class="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-ink px-2.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald disabled:opacity-45 dark:bg-white dark:text-slate-950 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">smartphone</span>
      <span>LOCK-SCREEN PNG</span>
    </button>

    <button
      type="button"
      disabled={!result || !result.feasible}
      onclick={() => openExportStudio('gpx_crew')}
      class="inline-flex items-center justify-center gap-1.5 rounded-[2px] border border-ink bg-sheet px-2.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white disabled:opacity-45 dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">share</span>
      <span>EXPORT / CREW</span>
    </button>
  </div>
</div>

<WaypointModal
  open={modalOpen}
  mode={modalMode}
  initialWaypoint={editingWaypoint}
  autoEnableCot={modalAutoEnableCot}
  maxKm={maxCourseKm}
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
  initialTab={exportInitialTab}
  planName={courseDisplayTitle}
  subtitle={activeRaceContext
    ? `${startTimeInfo.dateISO} · ${activeRaceContext.race.location}`
    : `${startTimeInfo.dateISO} · Flag-Off ${flagOffTime} ${startTimeInfo.tzLabel}`}
  {startTimeISO}
  {course}
  {waypoints}
  {result}
  {nutritionTargets}
  onClose={() => (exportModalOpen = false)}
/>
