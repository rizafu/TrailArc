<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { localeStore } from '../stores/locale.svelte.ts';
  import type {
    CotStatus,
    NutritionTargets,
    PacePlan,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    Race,
    RaceCategory,
    SavedPacePlan,
    SegmentOverride,
  } from '../types/domain.ts';
  import {
    assessRaceReadiness,
    buildSavedPlanId,
    computeEffortSliderBounds,
    computeFinishTimeRange,
    computeNutritionPlan,
    computeTrailMetrics,
    DEFAULT_NUTRITION_TARGETS,
    defaultRestSecondsForType,
    encodePlanShareHash,
    estimateCourseAltitudeMultiplier,
    estimateEquivalent10kSeconds,
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
    interpolatePointAtKm,
    itraCategoryFromEffortKm,
    itraPointsFromEffortKm,
    mergeCourseWaypoints,
    resolveStudioStartTimeISO,
    savedPlanToSharePayload,
    seedTargetSecondsForCategory,
    stripWatchFileExtension,
    WATCH_FILE_ACCEPT,
    type EditablePlanSharePayload,
    type RacePreloadPayload,
    type RouteWeatherResult,
    type RunnerReadinessProfile,
  } from '../engine/index.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { runnerProfileStore } from '../stores/runnerProfile.svelte.ts';
  import { savedPlansStore } from '../stores/savedPlans.svelte.ts';
  import { pwaStore } from '../stores/pwaStore.svelte.ts';
  import { loadCustomGpxFromCache, saveCustomGpxToCache } from '../stores/gpxCache.ts';
  import { buildRouteUrl, resolvePublicAssetUrl } from '../router.ts';
  import { itraPointColor } from './calendar/calendarBadges.ts';
  import RouteMap, { type SelectedMapCheckpoint } from './RouteMap.svelte';
  import ElevationPaceChart from './ElevationPaceChart.svelte';
  import PaceStrategyPanel from './PaceStrategyPanel.svelte';
  import SplitsTable from './SplitsTable.svelte';
  import CourseSegmentsGrid from './CourseSegmentsGrid.svelte';
  import TerrainClimbCard from './TerrainClimbCard.svelte';
  import WaypointModal from './WaypointModal.svelte';
  import RouteWeatherCard from './RouteWeatherCard.svelte';
  import NutritionGearCard from './NutritionGearCard.svelte';
  import ExportStudioModal from './exports/ExportStudioModal.svelte';
  import RaceDayCompanion from './RaceDayCompanion.svelte';

  type ExportTab = 'lockscreen' | 'credit_card' | 'a4_sheet' | 'gpx_crew';

  interface CatalogGpxOption {
    key: string;
    label: string;
    shortLabel: string;
    race: Race;
    category: RaceCategory;
  }

  interface Props {
    isDark: boolean;
    preloadedRace?: RacePreloadPayload | null;
    restoredPlanShare?: EditablePlanSharePayload | null;
    resumeSavedPlan?: SavedPacePlan | null;
    profile?: RunnerReadinessProfile | null;
    openExportSignal?: number;
    globalModalOpen?: boolean;
    onBackToCalendar?: () => void;
    onConsumeExportSignal?: () => void;
    onConsumeRestoredPlan?: () => void;
    onConsumeResumeSavedPlan?: () => void;
    onClearPreload?: () => void;
    onSyncActivePlan?: (plan: PacePlan | null) => void;
  }

  let {
    isDark,
    preloadedRace = null,
    restoredPlanShare = null,
    resumeSavedPlan = null,
    profile = null,
    openExportSignal = 0,
    globalModalOpen = false,
    onBackToCalendar,
    onConsumeExportSignal,
    onConsumeRestoredPlan,
    onConsumeResumeSavedPlan,
    onClearPreload,
    onSyncActivePlan,
  }: Props = $props();

  let activeRaceContext = $state<RacePreloadPayload | null>(null);
  let customUploadName = $state<string | null>(null);
  let catalogGpxOptions = $state<CatalogGpxOption[]>([]);
  let catalogLoaded = $state(false);
  let lastAppliedPreloadKey = '';
  let lastAppliedRestoredPlanKey = '';
  let lastAppliedResumeKey = '';
  let pendingPlanHydration = $state<EditablePlanSharePayload | null>(null);
  let restoredPlanNotice = $state<string | null>(null);
  let isParsing = $state(false);
  let parseError = $state<string | null>(null);
  let solveMs = $state<number | null>(null);
  let isDraggingFile = $state(false);
  let exportModalOpen = $state(false);
  let raceDayOpen = $state(false);
  let exportInitialTab = $state<ExportTab>('lockscreen');

  // Single-page prioritized accordion states (Roadbook OPEN by default; secondary sections collapsed)
  let mobileCoursePickerOpen = $state(false);
  let exactGoalOpen = $state(false);
  let splitsOpen = $state(true);
  let terrainOpen = $state(false);
  let strategyOpen = $state(false);
  let nutritionOpen = $state(false);
  let weatherOpen = $state(false);
  let segmentsOpen = $state(false);
  let selectedLegIndex = $state<number | null>(null);

  let course = $state<PreprocessedCourse | null>(null);
  let waypoints = $state<PlanWaypoint[]>([]);
  let segmentOverrides = $state<SegmentOverride[]>([]);
  let targetTotalSec = $state(9 * 3600);
  let baselineTargetSec = $state<number | null>(null);
  let fatigueDrift = $state(0.08);
  let flagOffTime = $state('');
  const flagOffUnset = $derived(!/^\d{2}:\d{2}$/.test(flagOffTime));
  let customRaceDate = $state<string | null>(null);
  let nutritionTargets = $state<NutritionTargets>({ ...DEFAULT_NUTRITION_TARGETS });
  let result = $state<PaceStrategyResult | null>(null);
  let routeWeather = $state<RouteWeatherResult | null>(null);

  $effect(() => {
    if (openExportSignal > 0 && result && result.feasible) {
      hoveredKm = null;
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

  const courseDisplayTitle = $derived.by(() => {
    if (activeRaceContext) {
      return `${activeRaceContext.race.name} — ${activeRaceContext.category.label}`;
    }
    const parsedName = course?.name?.trim();
    if (parsedName && !/^unnamed/i.test(parsedName)) return parsedName;
    if (customUploadName) return customUploadName;
    return 'GPX Pace Studio';
  });

  const courseShortTitle = $derived.by(() => {
    if (activeRaceContext) {
      return `${activeRaceContext.race.name} · ${activeRaceContext.category.label}`;
    }
    const parsedName = course?.name?.trim();
    if (parsedName && !/^unnamed/i.test(parsedName)) return parsedName;
    if (customUploadName) return customUploadName;
    return 'GPX Pace Studio';
  });

  const selectedRouteKey = $derived.by(() => {
    if (activeRaceContext && course) {
      const candidate = `catalog:${activeRaceContext.race.id}:${activeRaceContext.category.id}`;
      if (catalogGpxOptions.some((o) => o.key === candidate)) {
        return candidate;
      }
    }
    return 'custom';
  });

  const featuredQuickPicks = $derived.by(() => {
    if (catalogGpxOptions.length === 0) return [];
    const picks: CatalogGpxOption[] = [];
    const matchers = [
      (o: CatalogGpxOption) => /rinjani/i.test(o.race.name) && /60k/i.test(o.category.label),
      (o: CatalogGpxOption) => /bts100|bromo/i.test(o.race.name) && /100k/i.test(o.category.label),
      (o: CatalogGpxOption) => /merbabu/i.test(o.race.name) && /40k/i.test(o.category.label),
      (o: CatalogGpxOption) => /hong kong 100|hk100/i.test(o.race.name) && /103k|100k/i.test(o.category.label),
    ];
    for (const match of matchers) {
      const found = catalogGpxOptions.find((o) => match(o) && !picks.includes(o));
      if (found) picks.push(found);
    }
    for (const opt of catalogGpxOptions) {
      if (picks.length >= 4) break;
      if (!picks.includes(opt)) picks.push(opt);
    }
    return picks;
  });

  const maxCourseKm = $derived(course?.distanceKm ?? 36);
  const targetHours = $derived(Math.floor(targetTotalSec / 3600));
  const targetMins = $derived(Math.floor((targetTotalSec % 3600) / 60));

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

  const itraCategory = $derived(itraCategoryFromEffortKm(derivedMetrics?.effortKm));

  const itraPointsInfo = $derived.by<{ points: number; estimated: boolean } | null>(() => {
    const official = activeRaceContext?.category.itraPoints;
    if (official !== null && official !== undefined && Number.isFinite(official)) {
      return { points: Math.max(0, Math.min(6, Math.round(official))), estimated: false };
    }
    const est = itraPointsFromEffortKm(derivedMetrics?.effortKm);
    return est !== null ? { points: est, estimated: true } : null;
  });

  const courseShapeLabel = $derived.by(() => {
    if (course?.courseShape === 'loop') return 'Loop';
    if (course?.courseShape === 'out_and_back') return 'Out & Back';
    if (course?.courseShape === 'point_to_point') return 'Point-to-Point';
    return null;
  });

  const profilePredictedSec = $derived.by<number | null>(() => {
    if (!profile || !course) return null;
    const assessment = assessRaceReadiness(
      profile,
      {
        distanceKm: course.distanceKm,
        elevationGainM: course.elevationGainM,
        summitElevationM: course.maxElevationM,
        baseElevationM: course.minElevationM,
        overallCotMinutes,
      },
      {
        gpxAltitudeMultiplier: result?.courseAltitudeMultiplier ?? null,
        altitudeAcclimatization: runnerProfileStore.altitudeAcclimatization,
      },
    );
    return assessment.predictedFinishSec;
  });

  const sliderReferenceSec = $derived(profilePredictedSec ?? baselineTargetSec);

  const sliderZoneGeometry = $derived.by(() => {
    const span = Math.max(1, maxSliderSec - minSliderSec);
    const pctOf = (sec: number) => Math.max(0, Math.min(100, ((sec - minSliderSec) / span) * 100));

    const refSec = sliderReferenceSec;
    const refPct = refSec !== null ? pctOf(refSec) : null;
    const stretchEndPct = refSec !== null ? pctOf(refSec * 0.88) : null;
    const cotSec = overallCotMinutes !== null && overallCotMinutes > 0 ? overallCotMinutes * 60 : null;
    const cotStartPct = cotSec !== null && cotSec < maxSliderSec ? pctOf(cotSec) : null;

    return { refPct, stretchEndPct, cotStartPct };
  });

  const canResetTarget = $derived(
    sliderReferenceSec !== null && Math.abs(targetTotalSec - sliderReferenceSec) >= 60,
  );

  const equivalent10kSec = $derived.by(() => {
    if (!course) return null;
    return estimateEquivalent10kSeconds(targetTotalSec, course.distanceKm, course.elevationGainM, {
      altitudeMultiplier: result?.courseAltitudeMultiplier ?? null,
      experience: profile?.roadPr?.experience ?? 'occasional-trail',
    });
  });

  const finishRange = $derived(computeFinishTimeRange(targetTotalSec));

  const nutritionSummary = $derived(
    computeNutritionPlan(result?.legs ?? [], nutritionTargets),
  );
  const dropBagNotesCount = $derived(
    waypoints.filter((wp) => Boolean(wp.note && wp.note.trim().length > 0)).length,
  );
  const segmentCounts = $derived.by(() => {
    const segs = course?.segments ?? [];
    let climbs = 0;
    let descents = 0;
    for (const s of segs) {
      if (s.kind === 'climb') climbs++;
      else if (s.kind === 'descent') descents++;
    }
    return { total: segs.length, climbs, descents };
  });

  // Active selected checkpoint metadata for RouteMap + ElevationPaceChart sync
  const selectedCheckpointForMap = $derived.by<SelectedMapCheckpoint | null>(() => {
    if (selectedLegIndex === null || !result?.feasible) return null;
    const leg = result.legs.find((l) => l.index === selectedLegIndex);
    if (!leg) return null;
    return {
      index: leg.index,
      km: leg.toKm,
      name: leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '').trim(),
      etaClock: formatClockTime(startTimeISO, leg.arrivalSec),
      waypointId: leg.waypointId,
      isFinish: leg.index === result.legs.length - 1,
    };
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

  const readinessStamp = $derived.by<{
    short: string;
    full: string;
    classes: string;
  }>(() => {
    if (!course) {
      return {
        short: 'NO GPX',
        full: 'UPLOAD .GPX',
        classes: 'border-summit-orange bg-status-caution-bg text-status-caution',
      };
    }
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

  function updateExactGoal(hours: number, mins: number) {
    const safeH = Number.isFinite(hours) ? Math.max(0, Math.min(96, Math.floor(hours))) : 0;
    const safeM = Number.isFinite(mins) ? Math.max(0, Math.min(59, Math.floor(mins))) : 0;
    targetTotalSec = Math.max(600, safeH * 3600 + safeM * 60);
  }

  function clearActiveCourse() {
    course = null;
    waypoints = [];
    segmentOverrides = [];
    result = null;
    routeWeather = null;
    baselineTargetSec = null;
    activeRaceContext = null;
    customUploadName = null;
    customRaceDate = null;
    flagOffTime = '';
    pendingPlanHydration = null;
    restoredPlanNotice = null;
    hoveredKm = null;
    selectedLegIndex = null;
    parseError = null;
    mobileCoursePickerOpen = false;
    onClearPreload?.();
    onSyncActivePlan?.(null);
  }

  function applyHydrationOverlay(plan: EditablePlanSharePayload, distKm: number) {
    targetTotalSec = Math.max(600, Math.min(96 * 3600, plan.targetTotalSec));
    fatigueDrift = plan.fatigueDrift;
    flagOffTime = /^\d{2}:\d{2}$/.test(plan.flagOffTime) ? plan.flagOffTime : '';
    customRaceDate = plan.raceDateISO;
    runnerProfileStore.setAltitudeAcclimatization(plan.altitudeAcclimatization);
    nutritionTargets = { ...DEFAULT_NUTRITION_TARGETS, ...plan.nutritionTargets };
    if (plan.waypoints.length > 0) {
      waypoints = plan.waypoints
        .filter((w) => Number.isFinite(w.km) && w.km > 0 && w.km <= distKm + 1.0)
        .map((w) => ({
          ...w,
          km: Number(Math.min(distKm, w.km).toFixed(2)),
        }))
        .sort((a, b) => a.km - b.km);
    }
    segmentOverrides = plan.segmentOverrides
      .filter((s) => s.toKm > s.fromKm && s.fromKm < distKm)
      .map((s) => ({
        ...s,
        fromKm: Math.max(0, s.fromKm),
        toKm: Math.min(distKm, s.toKm),
      }));
  }

  function resetTargetToBaseline() {
    if (sliderReferenceSec === null) return;
    const rounded = Math.round(sliderReferenceSec / 300) * 300;
    targetTotalSec = Math.max(1800, Math.min(72 * 3600, rounded));
  }

  function openExportStudio(tab: ExportTab) {
    if (!result || !result.feasible) return;
    hoveredKm = null;
    exportInitialTab = tab;
    exportModalOpen = true;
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
    xmlOrFile: string | { buffer: ArrayBuffer; fileName: string },
    presets?: {
      flagOff?: string | null;
      flagOffUnset?: boolean;
      targetSec?: number;
      raceContext?: RacePreloadPayload | null;
      uploadName?: string | null;
      hydratePlan?: EditablePlanSharePayload | null;
    },
  ) {
    if (!workerClient) return;
    isParsing = true;
    parseError = null;
    hoveredKm = null;
    selectedLegIndex = null;
    routeWeather = null;
    try {
      const parsed =
        typeof xmlOrFile === 'string'
          ? await workerClient.parseGpx(xmlOrFile)
          : await workerClient.parseWatchFile(xmlOrFile.buffer, xmlOrFile.fileName);
      course = parsed;
      segmentOverrides = [];
      customUploadName = presets?.uploadName ?? null;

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
        officialWaypoints: ctx?.category.officialWaypoints,
        overallCotMinutes: ctx?.category.overallCotMinutes ?? null,
      });

      const resolvedFlagOff =
        presets?.flagOff && /^\d{2}:\d{2}$/.test(presets.flagOff)
          ? presets.flagOff
          : ctx?.category.flagOffTime && /^\d{2}:\d{2}$/.test(ctx.category.flagOffTime)
            ? ctx.category.flagOffTime
            : '';

      flagOffTime = resolvedFlagOff;

      if (presets?.targetSec) {
        targetTotalSec = presets.targetSec;
      } else if (ctx) {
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
      baselineTargetSec = targetTotalSec;

      if (presets?.hydratePlan) {
        applyHydrationOverlay(presets.hydratePlan, parsed.distanceKm);
        pendingPlanHydration = null;
        restoredPlanNotice = `Restored editable plan for ${presets.hydratePlan.planName}`;
      }
    } catch (err) {
      parseError = err instanceof Error ? err.message : 'Unable to parse GPX file.';
    } finally {
      isParsing = false;
    }
  }

  async function applyPreloadedRace(
    payload: RacePreloadPayload,
    hydratePlan: EditablePlanSharePayload | null = null,
    skipSavedResume = false,
  ) {
    activeRaceContext = payload;
    let effectiveHydratePlan = hydratePlan;
    if (!effectiveHydratePlan && !skipSavedResume) {
      const saved = savedPlansStore.findByRaceCategory(payload.race.id, payload.category.id);
      if (saved) {
        effectiveHydratePlan = savedPlanToSharePayload(saved);
      }
    }

    customRaceDate = effectiveHydratePlan?.raceDateISO ?? null;
    customUploadName = null;
    restoredPlanNotice = null;
    const officialFlagOff =
      payload.category.flagOffTime && /^\d{2}:\d{2}$/.test(payload.category.flagOffTime)
        ? payload.category.flagOffTime
        : '';
    flagOffTime = officialFlagOff;

    if (payload.category.gpxUrl) {
      isParsing = true;
      parseError = null;
      try {
        const res = await fetch(resolvePublicAssetUrl(payload.category.gpxUrl));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const xml = await res.text();
        await loadGpxXml(xml, {
          flagOff: officialFlagOff || null,
          targetSec: payload.seededTargetSec,
          raceContext: payload,
          hydratePlan: effectiveHydratePlan,
        });
        return;
      } catch (err) {
        parseError = `Could not load hosted GPX (${err instanceof Error ? err.message : String(err)}). Upload a local .GPX file below.`;
      } finally {
        isParsing = false;
      }
    }

    // No hosted GPX for this race — clear course cleanly and prompt user to upload .GPX
    course = null;
    waypoints = [];
    segmentOverrides = [];
    result = null;
    targetTotalSec = effectiveHydratePlan?.targetTotalSec ?? payload.seededTargetSec;
    if (effectiveHydratePlan) {
      pendingPlanHydration = effectiveHydratePlan;
    }
  }

  let viewingSharedPlan = $state(false);
  let sharedPlanLinkCopied = $state(false);
  let sharedPlanSavedNotice = $state(false);

  async function copyUpdatedSharedPlanLink() {
    if (typeof window === 'undefined' || !course || !result?.feasible) return;
    const payload: EditablePlanSharePayload = {
      v: 1,
      raceId: activeRaceContext?.race.id ?? null,
      categoryId: activeRaceContext?.category.id ?? null,
      planName: courseDisplayTitle,
      raceDateISO: customRaceDate ?? activeRaceContext?.race.startDate ?? null,
      flagOffTime,
      targetTotalSec: Math.round(result.targetTotalSec),
      fatigueDrift,
      altitudeAcclimatization: runnerProfileStore.altitudeAcclimatization,
      nutritionTargets: $state.snapshot(nutritionTargets),
      waypoints: waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: Number(wp.km.toFixed(2)),
        type: wp.type,
        restSec: wp.restSec,
        cotMin: wp.cotMin,
        note: wp.note?.trim() || undefined,
      })),
      segmentOverrides: segmentOverrides.map((ov) => ({
        fromKm: Number(ov.fromKm.toFixed(2)),
        toKm: Number(ov.toKm.toFixed(2)),
        terrainMult: ov.terrainMult,
        lockedPaceSecPerKm: ov.lockedPaceSecPerKm,
      })),
    };
    const path = buildRouteUrl({
      tab: 'studio',
      raceId: activeRaceContext?.race.id ?? null,
      categoryId: activeRaceContext?.category.id ?? null,
    });
    const url = `${window.location.origin}${path}${encodePlanShareHash(payload)}`;
    try {
      await navigator.clipboard.writeText(url);
      sharedPlanLinkCopied = true;
      setTimeout(() => {
        sharedPlanLinkCopied = false;
      }, 2200);
    } catch {
      window.prompt('Copy updated TrailArc plan link:', url);
    }
  }

  function saveSharedPlanToMyPlans() {
    viewingSharedPlan = false;
    sharedPlanSavedNotice = true;
    pwaStore.requestPersistentStorage();
    setTimeout(() => {
      sharedPlanSavedNotice = false;
    }, 2500);
  }

  async function resetActiveRaceToDefaults() {
    if (!activeRaceContext) return;
    const id = `${activeRaceContext.race.id}:${activeRaceContext.category.id}`;
    savedPlansStore.remove(id);
    await applyPreloadedRace(activeRaceContext, null, true);
  }

  async function applyRestoredPlanShare(
    plan: EditablePlanSharePayload,
    cachedGpxPlanId?: string,
    isExternalShare = false,
  ) {
    restoredPlanNotice = null;
    viewingSharedPlan = isExternalShare;
    if (plan.raceId && plan.categoryId) {
      const opt = catalogGpxOptions.find(
        (o) => o.race.id === plan.raceId && o.category.id === plan.categoryId,
      );
      if (opt) {
        const seededTargetSec = seedTargetSecondsForCategory(opt.category, profile);
        await applyPreloadedRace(
          {
            race: opt.race,
            category: opt.category,
            seededTargetSec,
          },
          plan,
          true,
        );
        onConsumeRestoredPlan?.();
        return;
      }
    }

    // Try IndexedDB cache for locally uploaded GPX files
    const lookupId =
      cachedGpxPlanId ??
      buildSavedPlanId({
        raceId: null,
        categoryId: null,
        gpxFileName: null,
        planName: plan.planName,
      });
    const cachedXml = await loadCustomGpxFromCache(lookupId);
    if (cachedXml) {
      activeRaceContext = null;
      customRaceDate = plan.raceDateISO;
      await loadGpxXml(cachedXml, {
        raceContext: null,
        flagOff: /^\d{2}:\d{2}$/.test(plan.flagOffTime) ? plan.flagOffTime : null,
        targetSec: plan.targetTotalSec,
        uploadName: plan.planName,
        hydratePlan: plan,
      });
      onConsumeRestoredPlan?.();
      return;
    }

    // Local / unhosted GPX plan not in cache — hold edits until the user drops their .GPX file
    activeRaceContext = null;
    course = null;
    result = null;
    pendingPlanHydration = plan;
    targetTotalSec = plan.targetTotalSec;
    fatigueDrift = plan.fatigueDrift;
    flagOffTime = /^\d{2}:\d{2}$/.test(plan.flagOffTime) ? plan.flagOffTime : '';
    customRaceDate = plan.raceDateISO;
    runnerProfileStore.setAltitudeAcclimatization(plan.altitudeAcclimatization);
    nutritionTargets = { ...DEFAULT_NUTRITION_TARGETS, ...plan.nutritionTargets };
    onConsumeRestoredPlan?.();
  }

  async function applyResumeSavedPlan(saved: SavedPacePlan) {
    await applyRestoredPlanShare(savedPlanToSharePayload(saved), saved.id);
    onConsumeResumeSavedPlan?.();
  }

  async function handleSelectRouteKey(key: string) {
    if (!key.startsWith('catalog:')) return;
    const opt = catalogGpxOptions.find((o) => o.key === key);
    if (!opt) return;
    pendingPlanHydration = null;
    const seededTargetSec = seedTargetSecondsForCategory(opt.category, profile);
    await applyPreloadedRace({
      race: opt.race,
      category: opt.category,
      seededTargetSec,
    });
  }

  async function handleFile(file: File) {
    const buffer = await file.arrayBuffer();
    const cleanName = stripWatchFileExtension(file.name);

    // Keep race context ONLY when filling in a missing GPX for an active non-GPX calendar race.
    // Otherwise clear previous official race context completely so title, date, timezone, and COT sync cleanly!
    const fillingMissingRaceGpx = Boolean(activeRaceContext && !course);
    if (!fillingMissingRaceGpx) {
      activeRaceContext = null;
      customRaceDate = null;
      onClearPreload?.();
      if (/\.gpx$/i.test(file.name)) {
        const customPlanId = buildSavedPlanId({
          raceId: null,
          categoryId: null,
          gpxFileName: cleanName,
          planName: cleanName,
        });
        void saveCustomGpxToCache(customPlanId, new TextDecoder('utf-8').decode(buffer));
      }
    }

    const officialFlagOff = fillingMissingRaceGpx
      ? activeRaceContext?.category.flagOffTime ?? null
      : null;

    await loadGpxXml(
      { buffer, fileName: file.name },
      {
        raceContext: fillingMissingRaceGpx ? activeRaceContext : null,
        flagOff: officialFlagOff,
        flagOffUnset: !officialFlagOff,
        targetSec: fillingMissingRaceGpx ? activeRaceContext?.seededTargetSec : undefined,
        uploadName: cleanName,
        hydratePlan: pendingPlanHydration,
      },
    );
  }

  async function handleFileInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    await handleFile(file);
    input.value = '';
    mobileCoursePickerOpen = false;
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
    hoveredKm = null;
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
    hoveredKm = null;
    modalMode = 'edit';
    modalAutoEnableCot = focusCot;
    editingWaypoint = { ...found };
    modalOpen = true;
  }

  function openEditFinishCot() {
    if (!course) return;
    hoveredKm = null;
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

  function bulkUpdateWaypointRest(restMinutes: number) {
    const safeMin = Number.isFinite(restMinutes) ? Math.max(0, Math.min(180, restMinutes)) : 0;
    const finishThreshold = course ? Math.max(0, course.distanceKm - 0.15) : Infinity;
    waypoints = waypoints.map((wp) =>
      wp.km >= finishThreshold ? { ...wp, restSec: 0 } : { ...wp, restSec: Math.round(safeMin * 60) },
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
      const res = await fetch('/data/races.json');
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
            const cleanRaceName = race.name.replace(/\s+20\d{2}$/, '');
            opts.push({
              key: `catalog:${race.id}:${category.id}`,
              label: `${race.name} — ${category.label}`,
              shortLabel: `${cleanRaceName} · ${category.label}`,
              race,
              category,
            });
          }
        }
      }
      catalogGpxOptions = opts;
    } catch {
      parseError = 'Unable to load official race GPX catalog. You can still upload any local .GPX file.';
    } finally {
      catalogLoaded = true;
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

    const activeCalibration = runnerProfileStore.personalCalibration;
    const token = ++solveToken;
    const t0 = performance.now();
    workerClient
      .solvePace({
        points: $state.snapshot(activeCourse.points),
        targetTotalSec: activeTarget,
        fatigueDrift: activeDrift,
        altitudeAcclimatization: activeAltitude,
        personalCalibration: activeCalibration ? $state.snapshot(activeCalibration) : null,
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
    const plan = restoredPlanShare;
    if (!workerReady || !plan) return;
    // Wait for catalog lookup if the shared plan targets a hosted race
    if (plan.raceId && plan.categoryId && !catalogLoaded) return;
    const key = JSON.stringify([plan.raceId, plan.categoryId, plan.planName, plan.targetTotalSec, plan.flagOffTime, plan.waypoints.length]);
    if (key === lastAppliedRestoredPlanKey) return;
    lastAppliedRestoredPlanKey = key;
    void applyRestoredPlanShare(plan, undefined, true);
  });

  $effect(() => {
    const saved = resumeSavedPlan;
    if (!workerReady || !saved) return;
    if (saved.raceId && saved.categoryId && !catalogLoaded) return;
    const key = `${saved.id}:${saved.updatedAt}`;
    if (key === lastAppliedResumeKey) return;
    lastAppliedResumeKey = key;
    void applyResumeSavedPlan(saved);
  });

  $effect(() => {
    if (!course || isParsing) return;
    const raceId = activeRaceContext?.race.id ?? null;
    const categoryId = activeRaceContext?.category.id ?? null;
    const planName = courseDisplayTitle;
    const gpxFileName = customUploadName;
    const distKm = course.distanceKm;
    const gainM = course.elevationGainM;
    const raceDateISO = customRaceDate ?? activeRaceContext?.race.startDate ?? null;
    const currentFlagOff = flagOffTime;
    const currentTargetSec = targetTotalSec;
    const currentDrift = fatigueDrift;
    const currentAcclim = runnerProfileStore.altitudeAcclimatization;
    const currentNutrition = $state.snapshot(nutritionTargets);
    const currentWaypoints = $state.snapshot(waypoints);
    const currentOverrides = $state.snapshot(segmentOverrides);
    const isViewingShared = viewingSharedPlan;

    onSyncActivePlan?.({
      raceId,
      categoryId,
      planName,
      startTimeISO,
      targetTotalSec: currentTargetSec,
      fatigueDrift: currentDrift,
      altitudeAcclimatization: currentAcclim,
      nutritionTargets: currentNutrition,
      waypoints: currentWaypoints,
      segmentOverrides: currentOverrides,
    });

    // Copy-on-edit protection: never silently overwrite local saved plans while viewing someone else's #plan= link
    if (isViewingShared) return;

    const timer = setTimeout(() => {
      const id = buildSavedPlanId({
        raceId,
        categoryId,
        gpxFileName,
        planName,
      });
      savedPlansStore.upsert({
        id,
        source: raceId && categoryId ? 'hosted' : 'custom',
        raceId,
        categoryId,
        planName,
        gpxFileName,
        distanceKm: distKm,
        elevationGainM: gainM,
        raceDateISO,
        flagOffTime: currentFlagOff,
        targetTotalSec: Math.round(currentTargetSec),
        fatigueDrift: currentDrift,
        altitudeAcclimatization: currentAcclim,
        nutritionTargets: currentNutrition,
        waypoints: currentWaypoints,
        segmentOverrides: currentOverrides,
        updatedAt: new Date().toISOString(),
      });
      pwaStore.requestPersistentStorage();
    }, 450);

    return () => clearTimeout(timer);
  });

  onMount(() => {
    workerClient = new GpxEngineWorkerClient();
    workerReady = true;
    void loadCatalogGpxOptions();
  });

  onDestroy(() => {
    workerClient?.terminate();
  });
</script>

<!-- Drag-and-drop Single-Page GPX Pace Studio (hidden during @media print so ExportStudioModal prints cleanly) -->
<div
  role="region"
  aria-label="GPX Pace Studio workspace"
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
  class="ta-no-print relative flex flex-col lg:block {course
    ? 'min-h-[100dvh] bg-sheet lg:min-h-0 lg:bg-transparent'
    : 'bg-transparent'}"
>
  {#if isDraggingFile}
    <div
      class="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-sheet/95 p-6"
    >
      <div
        class="bg-topo-contours flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-trail-emerald px-10 py-8 text-center"
      >
        <span class="material-symbols-outlined text-[40px] text-trail-emerald">upload_file</span>
        <div class="font-display text-2xl font-extrabold uppercase text-ink">
          {localeStore.t('Drop your .GPX track anywhere', 'Lepas file .GPX Anda di sini')}
        </div>
        <div class="font-sans text-sm text-ink-muted">
          {localeStore.t(
            'Resamples to 100 m, smooths elevation, and extracts embedded <wpt> aid stations locally',
            'Resampling 100 m, penghalusan elevasi, dan ekstraksi <wpt> water station secara lokal',
          )}
        </div>
      </div>
    </div>
  {/if}

  {#if viewingSharedPlan}
    <div
      role="status"
      class="ta-no-print flex flex-wrap items-center justify-between gap-2 border-b border-summit-orange/50 bg-status-caution-bg px-3.5 py-2.5 text-xs lg:mx-4 lg:mt-4 lg:rounded-md lg:border"
    >
      <div class="flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined shrink-0 text-[16px] text-summit-orange" aria-hidden="true">
          link
        </span>
        <span class="font-sans text-ink">
          <strong class="font-semibold">
            {localeStore.t('Viewing a shared plan', 'Melihat rencana yang dibagikan')}
          </strong>
          —
          {localeStore.t(
            'Your saved plans are untouched. Editing creates a new link to share or save.',
            'Rencana tersimpan Anda tidak diubah. Edit akan membuat tautan baru untuk disimpan atau dibagikan.',
          )}
        </span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onclick={copyUpdatedSharedPlanLink}
          class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-[11px] font-semibold text-ink hover:border-ink transition-colors duration-100"
        >
          {sharedPlanLinkCopied
            ? localeStore.t('Link Copied', 'Tautan Disalin')
            : localeStore.t('Copy Updated Link', 'Salin Tautan Baru')}
        </button>
        <button
          type="button"
          onclick={saveSharedPlanToMyPlans}
          class="rounded-md bg-trail-emerald px-2.5 py-1 font-sans text-[11px] font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          {localeStore.t('Save to My Plans', 'Simpan ke Rencanaku')}
        </button>
      </div>
    </div>
  {:else if sharedPlanSavedNotice}
    <div
      role="status"
      class="ta-no-print flex items-center gap-2 border-b border-trail-emerald/40 bg-status-safe-bg px-3.5 py-2 text-xs font-sans text-trail-emerald lg:mx-4 lg:mt-4 lg:rounded-md lg:border"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">check_circle</span>
      <span class="font-semibold">
        {localeStore.t('Saved to your browser plans.', 'Tersimpan ke rencana browser Anda.')}
      </span>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════════
       MOBILE (< 1024px) SCROLLABLE COURSE HEADER STRIP + COURSE SWITCHER DRAWER
       (Hidden in empty state where the GPX loader card owns course selection)
       ═══════════════════════════════════════════════════════════════════════ -->
  {#if course}
    <section
      class="ta-no-print lg:hidden w-full border-b border-outline-variant bg-sheet px-3.5 py-3 space-y-2.5"
    >
      <div class="min-w-0">
        <h1 class="font-sans text-[19px] font-bold tracking-tight leading-snug text-ink line-clamp-2">
          {courseDisplayTitle}
        </h1>
        <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
          <span>{formatMetric(course.distanceKm, 1, ' km')}</span>
          <span>· {formatElevation(course.elevationGainM, { signed: true })}</span>
          <span>· E-KM {formatMetric(derivedMetrics?.effortKm, 1)}</span>
          <span class={flagOffUnset ? 'text-status-caution font-semibold' : ''}>
            · {flagOffUnset ? 'Flag-off —' : `${flagOffTime} ${startTimeInfo.tzLabel}`}
          </span>
        </div>
      </div>

      <div class="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onclick={() => (mobileCoursePickerOpen = !mobileCoursePickerOpen)}
          aria-label={localeStore.t('Switch race course or upload GPX', 'Ganti rute lomba atau unggah GPX')}
          aria-expanded={mobileCoursePickerOpen}
          class="inline-flex h-9 items-center justify-center gap-1 rounded-md border px-2 font-sans text-[11px] font-semibold transition-colors duration-100 {mobileCoursePickerOpen
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald'
            : 'border-outline-variant bg-sheet text-ink hover:border-ink/40'}"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">swap_horiz</span>
          <span class="truncate">{localeStore.t('GPX', 'GPX')}</span>
        </button>

        <button
          type="button"
          disabled={!result || !result.feasible}
          onclick={() => (raceDayOpen = true)}
          class="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-ink bg-[#060E20] px-2 font-sans text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-45 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px] text-emerald-400" aria-hidden="true">timer</span>
          <span class="truncate">{localeStore.t('Race Day', 'Hari H')}</span>
        </button>

        <button
          type="button"
          disabled={!result || !result.feasible}
          onclick={() => openExportStudio('gpx_crew')}
          class="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-trail-emerald px-2 font-sans text-[11px] font-semibold text-white hover:bg-primary-hover disabled:opacity-45 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">share</span>
          <span>{localeStore.t('Share / Export', 'Bagikan / Ekspor')}</span>
        </button>
      </div>
    </section>

    <!-- Mobile GPX Course Switcher Drawer (Official Race GPX Dropdown + Upload .GPX + Reset) -->
    {#if mobileCoursePickerOpen}
      <div class="lg:hidden border-b border-outline-variant bg-sheet-alt px-3.5 py-3 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="font-sans text-xs font-semibold text-ink-muted">
            {localeStore.t('Official Race GPX', 'GPX Lomba Resmi')}
          </span>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              onclick={clearActiveCourse}
              class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink"
            >
              {localeStore.t('Clear', 'Tutup')}
            </button>
            <label
              class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-medium text-ink hover:border-ink/40 transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[14px]" aria-hidden="true">upload_file</span>
              <span>{localeStore.t('Upload .GPX', 'Unggah .GPX')}</span>
              <input type="file" accept={WATCH_FILE_ACCEPT} onchange={handleFileInput} class="hidden" />
            </label>
          </div>
        </div>

        <select
          aria-label={localeStore.t('Select official race GPX', 'Pilih GPX lomba resmi')}
          value={selectedRouteKey}
          onchange={(e) => {
            void handleSelectRouteKey((e.currentTarget as HTMLSelectElement).value);
            mobileCoursePickerOpen = false;
          }}
          class="w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
        >
          {#if selectedRouteKey === 'custom'}
            <option value="custom" disabled>
              {customUploadName
                ? `${localeStore.t('Uploaded:', 'Diunggah:')} ${customUploadName}`
                : localeStore.t('Choose an official race GPX…', 'Pilih GPX lomba resmi…')}
            </option>
          {/if}
          {#each catalogGpxOptions as opt (opt.key)}
            <option value={opt.key}>{opt.label}</option>
          {/each}
        </select>
      </div>
    {/if}

    <!-- ═══════════════════════════════════════════════════════════════════════
         DESKTOP (lg+) CLEAN SUBHEADER (Course Title + GPX Selector/Upload + Share/Export)
         ═══════════════════════════════════════════════════════════════════════ -->
    <section
      class="ta-no-print hidden lg:flex items-center justify-between gap-4 border-b border-outline-variant bg-sheet px-4 py-3.5"
    >
      <div class="min-w-0">
        <h1
          class="truncate font-sans text-[22px] font-bold tracking-tight text-ink"
          title={courseDisplayTitle}
        >
          {courseDisplayTitle}
        </h1>
        <div class="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
          <span>{formatMetric(course.distanceKm, 1, ' km')}</span>
          <span>{formatElevation(course.elevationGainM, { signed: true })}</span>
          <span>E-KM {formatMetric(derivedMetrics?.effortKm, 1)}</span>
          {#if itraPointsInfo}
            {@const itraColor = itraPointColor(itraPointsInfo.points)}
            <span
              class="inline-flex h-5 items-center gap-1 rounded-sm border border-transparent bg-[#18181B] px-1.5 font-mono text-[10px] font-semibold leading-none text-white dark:border-white/20"
              title={itraPointsInfo.estimated
                ? `Estimated ~${itraPointsInfo.points} ITRA pts${itraCategory ? ` (Cat. ${itraCategory})` : ''} from GPX km-effort`
                : `Official ITRA ${itraPointsInfo.points} pts${itraCategory ? ` (Cat. ${itraCategory})` : ''}`}
            >
              <span class="tracking-tight text-white/90">{itraPointsInfo.estimated ? '~ITRA' : 'ITRA'}</span>
              <span
                class="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-[1.5px] text-[9px] font-bold leading-none"
                style="border-color: {itraColor}; color: {itraColor};"
              >
                {itraPointsInfo.points}
              </span>
            </span>
          {/if}
          {#if course.maxElevationM !== null}
            <span>{localeStore.t('Peak', 'Puncak')} {Math.round(course.maxElevationM).toLocaleString('en-US')}m</span>
          {/if}
          {#if courseShapeLabel}
            <span class="rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 text-[10px] uppercase">
              {courseShapeLabel}
            </span>
          {/if}
          {#if runnerProfileStore.personalCalibration?.enabled}
            <span
              class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 text-[10px] font-semibold uppercase text-trail-emerald"
              title={`Calibrated from ${runnerProfileStore.personalCalibration.sampleCount} trail recording(s): Uphill ×${runnerProfileStore.personalCalibration.uphillScale.toFixed(2)}, Downhill ×${runnerProfileStore.personalCalibration.downhillScale.toFixed(2)}`}
            >
              {localeStore.t('Personal Curve', 'Kurva Personal')}
            </span>
          {/if}
          <span class={flagOffUnset ? 'text-status-caution font-semibold' : ''}>
            {startTimeInfo.dateISO} · {flagOffUnset ? 'Flag-off —' : `${flagOffTime} ${startTimeInfo.tzLabel}`}
          </span>
          {#if solveMs !== null}
            <span>· {solveMs.toFixed(1)} ms</span>
          {/if}
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <select
          aria-label={localeStore.t('Select official race GPX', 'Pilih GPX lomba resmi')}
          value={selectedRouteKey}
          onchange={(e) => void handleSelectRouteKey((e.currentTarget as HTMLSelectElement).value)}
          class="h-8 max-w-[270px] rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink focus:border-trail-emerald focus:outline-none"
        >
          {#if selectedRouteKey === 'custom'}
            <option value="custom" disabled>
              {customUploadName
                ? `${localeStore.t('Uploaded:', 'Diunggah:')} ${customUploadName}`
                : localeStore.t('Official Race GPX…', 'GPX Lomba Resmi…')}
            </option>
          {/if}
          {#each catalogGpxOptions as opt (opt.key)}
            <option value={opt.key}>{opt.label}</option>
          {/each}
        </select>

        <label
          class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink hover:border-ink/40 transition-colors duration-100"
          title={localeStore.t('Upload local .GPX file', 'Unggah file .GPX lokal')}
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">upload_file</span>
          <span>{localeStore.t('Upload .GPX', 'Unggah .GPX')}</span>
          <input type="file" accept={WATCH_FILE_ACCEPT} onchange={handleFileInput} class="hidden" />
        </label>

        <button
          type="button"
          onclick={clearActiveCourse}
          title={localeStore.t('Close current course and return to GPX loader', 'Tutup rute saat ini dan kembali ke pemilih GPX')}
          aria-label={localeStore.t('Close current course', 'Tutup rute saat ini')}
          class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
        </button>

        <button
          type="button"
          disabled={!result || !result.feasible}
          onclick={() => (raceDayOpen = true)}
          title={localeStore.t('Launch Offline Race-Day Companion (OLED dark mode + live GPS)', 'Buka Mode Hari H Offline (tema gelap OLED + GPS langsung)')}
          class="inline-flex h-8 items-center gap-1.5 rounded-md border border-ink bg-[#060E20] px-3 font-sans text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-45 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px] text-emerald-400" aria-hidden="true">timer</span>
          <span>{localeStore.t('Race Day', 'Mode Hari H')}</span>
        </button>

        <button
          type="button"
          disabled={!result || !result.feasible}
          onclick={() => openExportStudio('gpx_crew')}
          class="inline-flex h-8 items-center gap-1.5 rounded-md bg-trail-emerald px-3.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-45 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">share</span>
          <span>{localeStore.t('Share / Export', 'Bagikan / Ekspor')}</span>
        </button>
      </div>
    </section>
  {/if}

  {#if restoredPlanNotice}
    <div
      role="status"
      class="flex flex-wrap items-center justify-between gap-2 border-b border-trail-emerald/40 bg-status-safe-bg px-3 py-2 font-sans text-xs text-trail-emerald lg:mx-4 lg:mt-4 lg:rounded-md lg:border"
    >
      <div class="flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined shrink-0 text-[17px]" aria-hidden="true">history</span>
        <span class="truncate font-medium">
          {restoredPlanNotice} — {localeStore.t('splits, strategy & fueling restored.', 'split, strategi & nutrisi dipulihkan.')}
        </span>
      </div>
      <div class="flex items-center gap-3 shrink-0">
        {#if activeRaceContext}
          <button
            type="button"
            onclick={() => void resetActiveRaceToDefaults()}
            class="underline font-semibold hover:text-ink"
          >
            {localeStore.t('Reset defaults', 'Reset bawaan')}
          </button>
        {/if}
        <button type="button" onclick={() => (restoredPlanNotice = null)} class="underline font-semibold">
          {localeStore.t('Dismiss', 'Tutup')}
        </button>
      </div>
    </div>
  {/if}

  {#if pendingPlanHydration && !course}
    <div
      role="status"
      class="flex items-center justify-between gap-2 border-b border-summit-orange/40 bg-status-caution-bg px-3 py-2.5 font-sans text-xs text-status-caution lg:mx-4 lg:mt-4 lg:rounded-md lg:border"
    >
      <div class="flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">restore</span>
        <span>
          <strong>{localeStore.t('Shared editable plan ready', 'Rencana siap dilanjutkan')} ({pendingPlanHydration.planName}):</strong>
          {localeStore.t(
            `drop or upload your local .GPX file below to apply your saved target (${formatDuration(pendingPlanHydration.targetTotalSec, { compact: true })}), strategy, checkpoints, and fueling.`,
            `unggah file .GPX lokal Anda di bawah untuk menerapkan target (${formatDuration(pendingPlanHydration.targetTotalSec, { compact: true })}), strategi, checkpoint, dan nutrisi.`,
          )}
        </span>
      </div>
      <button type="button" onclick={() => (pendingPlanHydration = null)} class="underline font-semibold shrink-0">
        {localeStore.t('Cancel', 'Batal')}
      </button>
    </div>
  {/if}

  {#if parseError}
    <div
      role="alert"
      class="flex items-center justify-between gap-2 border-b border-danger-red/40 bg-status-danger-bg px-3 py-2.5 font-sans text-xs text-danger-red lg:mx-4 lg:mt-4 lg:rounded-md lg:border"
    >
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px]">error</span>
        <span>{parseError}</span>
      </div>
      <button type="button" onclick={() => (parseError = null)} class="underline font-semibold shrink-0">
        {localeStore.t('Dismiss', 'Tutup')}
      </button>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════════
       INITIAL EMPTY / COURSE LOADER STATE (Or Missing Hosted GPX Upload State)
       ═══════════════════════════════════════════════════════════════════════ -->
  {#if !course && isParsing}
    <div class="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <span class="material-symbols-outlined animate-spin text-[28px] text-trail-emerald" aria-hidden="true">
        progress_activity
      </span>
      <p class="mt-2 font-mono text-xs uppercase tracking-wider text-ink-muted">
        {localeStore.t('Parsing GPX track & aid stations…', 'Memproses rute GPX & water station…')}
      </p>
    </div>
  {:else if !course}
    <div class="flex flex-1 flex-col items-center justify-center px-4 py-10 lg:py-16">
      <div class="w-full max-w-xl rounded-lg border border-outline-variant bg-sheet p-5 sm:p-6">
        <div class="flex items-start gap-3">
          <span
            class="material-symbols-outlined mt-0.5 text-[28px] {activeRaceContext
              ? 'text-summit-orange'
              : 'text-trail-emerald'}"
            aria-hidden="true"
          >
            route
          </span>
          <div class="min-w-0">
            <h2 class="font-display text-2xl font-extrabold uppercase tracking-tight text-ink">
              {#if activeRaceContext}
                {localeStore.t('No Hosted GPX for', 'Belum Ada GPX Resmi untuk')} {activeRaceContext.race.name} ({activeRaceContext.category.label})
              {:else}
                GPX Pace Studio
              {/if}
            </h2>
            <p class="mt-1 font-sans text-xs text-ink-muted">
              {#if activeRaceContext}
                {localeStore.t(
                  'Upload the official organizer .GPX file to generate exact elevation splits, aid-station ETAs, and COT margins.',
                  'Unggah file .GPX resmi dari penyelenggara untuk menghitung split elevasi, ETA water station, dan margin COT.',
                )}
              {:else}
                {localeStore.t(
                  `Drop or upload any trail .GPX file, or pick from ${catalogGpxOptions.length} official race courses to build grade-adjusted splits, fueling plans, and lock-screen pace cards.`,
                  `Seret atau unggah file .GPX trail apa pun, atau pilih dari ${catalogGpxOptions.length} rute lomba resmi untuk menyusun split gradien, rencana nutrisi, dan kartu pace lock-screen.`,
                )}
              {/if}
            </p>
          </div>
        </div>

        {#if activeRaceContext}
          <div class="mt-4 grid grid-cols-3 divide-x divide-grid-line overflow-hidden rounded-md border border-outline-variant bg-sheet-alt text-center">
            <div class="px-2 py-2">
              <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">DIST</div>
              <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
                {formatMetric(activeRaceContext.category.distanceKm, 1, ' km')}
              </div>
            </div>
            <div class="px-2 py-2">
              <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">GAIN</div>
              <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
                {formatElevation(activeRaceContext.category.elevationGainM, { signed: true })}
              </div>
            </div>
            <div class="px-2 py-2">
              <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">COT</div>
              <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
                {activeRaceContext.category.overallCotMinutes
                  ? formatDuration(activeRaceContext.category.overallCotMinutes * 60, { compact: true })
                  : '—'}
              </div>
            </div>
          </div>
        {/if}

        <!-- Drop / Upload Zone -->
        <label
          class="mt-5 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-outline-variant bg-sheet-alt px-4 py-6 text-center hover:border-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[28px] text-trail-emerald" aria-hidden="true">
            upload_file
          </span>
          <span class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
            {activeRaceContext
              ? localeStore.t('Upload Official .GPX File', 'Unggah File .GPX Resmi')
              : localeStore.t('Upload or Drop .GPX File', 'Unggah atau Seret File .GPX')}
          </span>
          <span class="font-mono text-[10px] text-ink-muted">
            {localeStore.t(
              '100% client-side · extracts <wpt> aid stations automatically',
              '100% sisi klien · ekstrak <wpt> water station otomatis',
            )}
          </span>
          <input type="file" accept={WATCH_FILE_ACCEPT} onchange={handleFileInput} class="hidden" />
        </label>

        {#if activeRaceContext?.category.gpxSourceUrl}
          <div class="mt-3 flex items-center justify-between gap-2">
            <a
              href={activeRaceContext.category.gpxSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-3 py-1.5 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">open_in_new</span>
              <span>{localeStore.t('Organizer Source', 'Sumber Penyelenggara')}</span>
            </a>
            <button
              type="button"
              onclick={clearActiveCourse}
              class="font-sans text-xs font-semibold text-ink-muted hover:text-ink"
            >
              {localeStore.t('Clear Race', 'Hapus Lomba')}
            </button>
          </div>
        {/if}

        {#if catalogGpxOptions.length > 0}
          <div class="mt-5 border-t border-grid-line pt-4 space-y-3">
            <div>
              <label
                for="empty-catalog-select"
                class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                {localeStore.t('Or load an Official Race GPX', 'Atau muat GPX Lomba Resmi')} ({catalogGpxOptions.length})
              </label>
              <select
                id="empty-catalog-select"
                value=""
                onchange={(e) => void handleSelectRouteKey((e.currentTarget as HTMLSelectElement).value)}
                class="mt-1.5 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
              >
                <option value="" disabled>{localeStore.t('Select an official race course…', 'Pilih rute lomba resmi…')}</option>
                {#each catalogGpxOptions as opt (opt.key)}
                  <option value={opt.key}>{opt.label}</option>
                {/each}
              </select>
            </div>

            {#if featuredQuickPicks.length > 0}
              <div>
                <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  {localeStore.t('Popular Official Tracks', 'Rute Resmi Populer')}
                </div>
                <div class="mt-1.5 flex flex-wrap gap-1.5">
                  {#each featuredQuickPicks as opt (opt.key)}
                    <button
                      type="button"
                      onclick={() => void handleSelectRouteKey(opt.key)}
                      class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-mono text-[11px] font-medium text-ink hover:border-trail-emerald hover:bg-status-safe-bg hover:text-trail-emerald transition-colors duration-100"
                    >
                      {opt.shortLabel}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <!-- ═══════════════════════════════════════════════════════════════════════
         MAIN WORKSPACE (Single-Page Vertical Flow on Mobile · 2-Col Split on Desktop)
         ═══════════════════════════════════════════════════════════════════════ -->
    <div class="flex-1 lg:grid lg:grid-cols-[1.65fr_1fr] lg:items-start lg:gap-4 lg:p-4">
      <!-- LEFT COLUMN (Desktop) / TOP HERO FLOW (Mobile): Map + KPI + Chart + Single Target Bar -->
      <div class="min-w-0 lg:space-y-4">
        <RouteMap
          points={course?.points ?? []}
          {waypoints}
          paceResult={result}
          {isDark}
          {hoveredKm}
          selectedCheckpoint={selectedCheckpointForMap}
          isVisible={true}
          onHoverKm={(km) => (hoveredKm = km)}
          onClearSelectedCheckpoint={() => (selectedLegIndex = null)}
          onAddWaypointAtKm={openAddWaypointAtKm}
          onEditWaypoint={openEditWaypoint}
        />

        <!-- Mobile-Only 4-Column KPI Strip -->
        <div
          class="lg:hidden grid w-full grid-cols-4 divide-x divide-grid-line border-b border-outline-variant bg-sheet"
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
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">FINISH</div>
            <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-trail-emerald">
              {formatClockTime(startTimeISO, result?.projectedTotalSec)}
            </div>
          </div>
        </div>

        <ElevationPaceChart
          points={course?.points ?? []}
          {waypoints}
          topClimbs={course?.topClimbs ?? []}
          paceResult={result}
          {startTimeISO}
          {isDark}
          hoveredKm={hoveredKm ?? selectedCheckpointForMap?.km ?? null}
          isVisible={true}
          suppressTooltip={modalOpen || exportModalOpen || mobileCoursePickerOpen || globalModalOpen}
          onHoverKm={(km) => (hoveredKm = km)}
          onAddWaypointAtKm={openAddWaypointAtKm}
          onEditWaypoint={openEditWaypoint}
        />

        {#if course?.activityStats}
          {@const act = course.activityStats}
          <section
            aria-label={localeStore.t('Recorded activity telemetry', 'Telemetri aktivitas terekam')}
            class="ta-no-print w-full border-b border-outline-variant bg-sheet-alt px-3.5 py-2.5 lg:rounded-[2px] lg:border lg:px-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="rounded-[2px] border border-trail-emerald bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
                  {localeStore.t('RECORDED', 'TEREKAM')} {course.sourceFormat ? course.sourceFormat.toUpperCase() : 'GPS'}
                </span>
                <span class="font-sans text-[11px] font-medium text-ink-muted">
                  {localeStore.t('Actual watch activity telemetry', 'Telemetri aktual dari jam GPS')}
                </span>
              </div>
              <button
                type="button"
                onclick={() => {
                  const clamped = Math.max(
                    sliderBounds.minSec,
                    Math.min(sliderBounds.maxSec, Math.round(act.elapsedSec / 60) * 60),
                  );
                  targetTotalSec = clamped;
                }}
                class="rounded-[2px] border border-outline-variant bg-sheet px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
              >
                {localeStore.t('Match Elapsed', 'Samakan Waktu')}
              </button>
            </div>
            <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
              <div class="rounded-[2px] border border-grid-line bg-sheet px-2.5 py-1.5">
                <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                  {localeStore.t('Moving / Elapsed', 'Gerak / Total')}
                </div>
                <div class="text-xs font-semibold text-ink">
                  {formatDuration(act.movingSec, { compact: true })} / {formatDuration(act.elapsedSec, { compact: true })}
                </div>
                <div class="text-[10px] text-ink-muted">
                  {localeStore.t('Stop', 'Berhenti')} {formatDuration(act.stoppedSec, { compact: true })}
                </div>
              </div>
              <div class="rounded-[2px] border border-grid-line bg-sheet px-2.5 py-1.5">
                <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                  {localeStore.t('Actual GAP', 'GAP Aktual')}
                </div>
                <div class="text-xs font-semibold text-trail-emerald">
                  {formatPace(act.actualGapSecPerKm)}
                </div>
                <div class="text-[10px] text-ink-muted">
                  {localeStore.t('Mov', 'Gerak')} {formatPace(act.avgMovingPaceSecPerKm)}
                </div>
              </div>
              <div class="rounded-[2px] border border-grid-line bg-sheet px-2.5 py-1.5">
                <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                  {localeStore.t('Climb VAM (≥8%)', 'VAM Tanjak (≥8%)')}
                </div>
                <div class="text-xs font-semibold text-ink">
                  {act.climbingVamMPerHr !== null ? `${Math.round(act.climbingVamMPerHr)} m/hr` : '—'}
                </div>
                <div class="text-[10px] text-ink-muted">
                  {act.climbingDistKm > 0 ? `${act.climbingDistKm.toFixed(1)} km` : '—'}
                </div>
              </div>
              <div class="rounded-[2px] border border-grid-line bg-sheet px-2.5 py-1.5">
                <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                  {localeStore.t('Descent (≤-8%)', 'Turun (≤-8%)')}
                </div>
                <div class="text-xs font-semibold text-ink">
                  {act.descentMPerHr !== null ? `${Math.round(act.descentMPerHr)} m/hr` : '—'}
                </div>
                <div class="text-[10px] text-ink-muted">
                  {act.descentDistKm > 0 ? `${act.descentDistKm.toFixed(1)} km` : '—'}
                </div>
              </div>
            </div>
          </section>
        {/if}

        <!-- SINGLE UNIFIED TARGET FINISH CONTROL BAR (Readiness-Annotated Slider + Reset + 10K Benchmark) -->
        <section
          aria-label={localeStore.t('Target finish time control', 'Kontrol target waktu finis')}
          class="w-full border-b border-outline-variant bg-sheet px-3.5 py-3.5 lg:rounded-lg lg:border lg:px-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                TARGET
              </span>
              <span class="font-mono text-xl font-semibold tabular-nums text-ink">
                {formatDuration(targetTotalSec, { compact: true })}
              </span>
              <span
                class="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tabular-nums {readinessStamp.classes}"
              >
                {readinessStamp.full}
              </span>
            </div>

            <div class="flex items-center gap-1.5">
              {#if canResetTarget}
                <button
                  type="button"
                  onclick={resetTargetToBaseline}
                  title={localeStore.t(
                    `Reset target to ${profilePredictedSec !== null ? 'your predicted baseline' : 'initial seeded estimate'} (${formatDuration(sliderReferenceSec, { compact: true })})`,
                    `Reset target ke ${profilePredictedSec !== null ? 'prediksi awal Anda' : 'estimasi bawaan'} (${formatDuration(sliderReferenceSec, { compact: true })})`,
                  )}
                  class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[13px]" aria-hidden="true">restart_alt</span>
                  <span>Reset</span>
                </button>
              {/if}

              {#if profile}
                <button
                  type="button"
                  onclick={seedTargetFromProfile}
                  title={localeStore.t(
                    `Seed realistic target from your ITRA PI ${profile.itraIndex}`,
                    `Atur target realistis dari ITRA PI ${profile.itraIndex} Anda`,
                  )}
                  class="inline-flex items-center gap-1 rounded-md border border-trail-emerald/40 bg-status-safe-bg px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald hover:bg-trail-emerald hover:text-white transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[13px]" aria-hidden="true">auto_fix_high</span>
                  <span>{localeStore.t('Seed PI', 'Isi PI')} {profile.itraIndex}</span>
                </button>
              {/if}

              <button
                type="button"
                onclick={() => (exactGoalOpen = !exactGoalOpen)}
                aria-expanded={exactGoalOpen}
                class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink hover:border-ink/40 transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[13px]" aria-hidden="true">
                  {exactGoalOpen ? 'close' : 'edit'}
                </span>
                <span>{exactGoalOpen ? localeStore.t('Done', 'Selesai') : 'HH:MM'}</span>
              </button>
            </div>
          </div>

          {#if exactGoalOpen}
            <div class="mt-2.5 flex items-center justify-end gap-1.5 rounded-md border border-grid-line bg-sheet px-3 py-2">
              <span class="mr-auto font-sans text-xs font-medium text-ink-muted">
                {localeStore.t('Exact Target', 'Target Spesifik')}
              </span>
              <input
                type="number"
                min="0"
                max="96"
                value={targetHours}
                onchange={(e) =>
                  updateExactGoal(Number((e.currentTarget as HTMLInputElement).value), targetMins)}
                aria-label="Goal hours"
                class="w-14 rounded-md border border-outline-variant bg-sheet-alt px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
              />
              <span class="font-mono text-xs text-ink-muted">{localeStore.t('h', 'j')}</span>
              <input
                type="number"
                min="0"
                max="59"
                value={targetMins}
                onchange={(e) =>
                  updateExactGoal(targetHours, Number((e.currentTarget as HTMLInputElement).value))}
                aria-label="Goal minutes"
                class="w-14 rounded-md border border-outline-variant bg-sheet-alt px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
              />
              <span class="font-mono text-xs text-ink-muted">m</span>
            </div>
          {/if}

          <div class="mt-2.5">
            <input
              type="range"
              min={minSliderSec}
              max={maxSliderSec}
              step={300}
              value={Math.max(minSliderSec, Math.min(maxSliderSec, targetTotalSec))}
              oninput={(e) => (targetTotalSec = Number((e.currentTarget as HTMLInputElement).value))}
              aria-label="Target finish time slider"
              class="ta-slider w-full"
            />

            <!-- Readiness-Annotated Effort Zone Bar (Fast Stretch / Baseline Tick / Over-COT Risk) -->
            <div
              class="relative mt-1 h-1.5 w-full overflow-hidden rounded-[1px] bg-trail-emerald/20"
              aria-hidden="true"
            >
              {#if sliderZoneGeometry.stretchEndPct !== null && sliderZoneGeometry.stretchEndPct > 0}
                <div
                  class="absolute inset-y-0 left-0"
                  style={`width: ${sliderZoneGeometry.stretchEndPct}%; background: repeating-linear-gradient(135deg, rgba(249,115,22,0.45) 0 3px, rgba(249,115,22,0.16) 3px 6px);`}
                  title={localeStore.t('Fast stretch zone (>12% faster than predicted baseline)', 'Zona target agresif (>12% lebih cepat dari prediksi)')}
                ></div>
              {/if}
              {#if sliderZoneGeometry.cotStartPct !== null && sliderZoneGeometry.cotStartPct < 100}
                <div
                  class="absolute inset-y-0 right-0"
                  style={`left: ${sliderZoneGeometry.cotStartPct}%; background: repeating-linear-gradient(135deg, rgba(220,38,38,0.55) 0 3px, rgba(220,38,38,0.18) 3px 6px);`}
                  title={localeStore.t('Exceeds overall Cut-Off Time (COT)', 'Melewati batas waktu (COT) total')}
                ></div>
              {/if}
              {#if sliderZoneGeometry.refPct !== null}
                <div
                  class="absolute inset-y-0 w-0.5 bg-ink dark:bg-white"
                  style={`left: ${sliderZoneGeometry.refPct}%;`}
                  title={`${localeStore.t('Baseline reference:', 'Referensi awal:')} ${formatDuration(sliderReferenceSec, { compact: true })}`}
                ></div>
              {/if}
            </div>

            <div class="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-ink-muted">
              <span>{localeStore.t('Faster / Stretch', 'Lebih Cepat')}</span>
              {#if sliderReferenceSec !== null}
                <span>
                  {profilePredictedSec !== null ? localeStore.t('Predicted', 'Prediksi') : localeStore.t('Seeded', 'Awal')} {formatDuration(sliderReferenceSec, { compact: true })}
                </span>
              {/if}
              <span>{localeStore.t('Conservative', 'Konservatif')}{overallCotMinutes ? ` · COT ${formatDuration(overallCotMinutes * 60, { compact: true })}` : ''}</span>
            </div>
          </div>

          <div class="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-dashed border-ink/20 pt-2 font-mono text-[11px] tabular-nums text-ink-muted">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span title={localeStore.t('Flat-equivalent Effort Pace (Grade-Adjusted Pace)', 'Pace Setara Datar (Grade-Adjusted Pace)')}>
                EFFORT <strong class="text-ink">{formatPace(result?.baseFlatPaceSecPerKm)}</strong>
              </span>
              <span title={localeStore.t('Overall average pace including climbs, descents & aid-station rests', 'Pace rata-rata keseluruhan termasuk tanjakan, turunan & istirahat')}>
                {localeStore.t('AVG', 'RATA')} <strong class="text-ink">{formatPace(result?.avgOverallPaceSecPerKm)}</strong>
              </span>
              {#if finishRange}
                <span title={localeStore.t('Realistic race-day spread (-8% A-day to +14% ultra fatigue)', 'Rentang realistis hari lomba (-8% kondisi prima hingga +14% kelelahan)')}>
                  {localeStore.t('RANGE', 'RENTANG')} <strong class="text-ink">{formatDuration(finishRange.fastSec, { compact: true })}–{formatDuration(finishRange.slowSec, { compact: true })}</strong>
                </span>
              {/if}
              {#if equivalent10kSec !== null}
                <span title={localeStore.t('Approximate flat 10K road fitness equivalent for this target time', 'Estimasi setara kebugaran lari jalan raya 10K untuk target waktu ini')}>
                  ≈ 10K <strong class="text-ink">{formatDuration(equivalent10kSec)}</strong>
                </span>
              {/if}
            </div>

            {#if result && result.feasible && result.highAltitudePct > 0}
              <span
                class="rounded-sm border border-summit-orange/50 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-summit-orange"
                title={localeStore.t('Route share above 1,500m and hypoxic pace cost (Bassett 1999)', 'Porsi rute di atas 1.500m dan penalti pace ketinggian (Bassett 1999)')}
              >
                &gt;1,500m: {Math.round(result.highAltitudePct)}%{result.altitudePenaltySec >= 60
                  ? ` · +${formatDuration(result.altitudePenaltySec, { compact: true })} ALT`
                  : runnerProfileStore.altitudeAcclimatization === 'off'
                    ? ' · OFF'
                    : ''}
              </span>
            {/if}
          </div>
        </section>
      </div>

      <!-- RIGHT COLUMN (Desktop always open) / ACCORDION #1 (Mobile OPEN by default): CHECKPOINT ROADBOOK -->
      <div class="min-w-0 border-b border-outline-variant bg-sheet lg:border-b-0 lg:bg-transparent">
        <button
          type="button"
          onclick={() => (splitsOpen = !splitsOpen)}
          aria-expanded={splitsOpen}
          class="lg:hidden flex w-full items-center justify-between gap-2 bg-sheet-alt px-3.5 py-3 text-left transition-colors duration-100 hover:bg-sheet {splitsOpen
            ? 'border-b border-outline-variant'
            : ''}"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
              format_list_numbered
            </span>
            <span class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Checkpoint Roadbook', 'Jadwal Checkpoint')}
            </span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            {#if result && result.feasible}
              <span class="font-mono text-[11px] font-semibold tabular-nums text-ink-muted">
                {result.legs.length} {localeStore.t(result.legs.length === 1 ? 'leg' : 'legs', 'etape')}
              </span>
            {/if}
            <span
              class="material-symbols-outlined text-[20px] text-ink transition-transform duration-150 {splitsOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            >
              expand_more
            </span>
          </div>
        </button>

        <div class="{splitsOpen ? 'block' : 'hidden'} lg:block">
          <SplitsTable
            {result}
            points={course?.points ?? []}
            legWeather={routeWeather?.legSlots ?? []}
            {startTimeISO}
            {isParsing}
            {summitLegIndex}
            {selectedLegIndex}
            onSelectLeg={(legIndex) => {
              selectedLegIndex = selectedLegIndex === legIndex ? null : legIndex;
            }}
            onUpdateRest={updateWaypointRest}
            onBulkUpdateRest={bulkUpdateWaypointRest}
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
    </div>

    <!-- ═══════════════════════════════════════════════════════════════════════
         PRIORITIZED COLLAPSIBLE ACCORDIONS (Single Page on Mobile & Desktop)
         Order: 2. Terrain & Climbs -> 3. Race Strategy -> 4. Nutrition & Drop-Bag -> 5. Route Weather -> 6. Course Segments & Overrides
         ═══════════════════════════════════════════════════════════════════════ -->
    <div class="w-full lg:px-4 lg:pb-8 lg:space-y-3">
      <!-- Accordion #2: TERRAIN & TOP CLIMBS (Grade Distribution + T1-T5) -->
      <section class="overflow-hidden border-b border-outline-variant bg-sheet lg:rounded-lg lg:border">
        <button
          type="button"
          onclick={() => (terrainOpen = !terrainOpen)}
          aria-expanded={terrainOpen}
          class="flex w-full items-center justify-between gap-2 bg-sheet-alt px-3.5 py-3 text-left transition-colors duration-100 hover:bg-sheet lg:px-4 {terrainOpen
            ? 'border-b border-outline-variant'
            : ''}"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-summit-orange" aria-hidden="true">
              stacked_bar_chart
            </span>
            <span class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Terrain & Top Climbs', 'Medan & Tanjakan Utama')}
            </span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-[11px] tabular-nums text-ink-muted">
              {#if itraPointsInfo}{itraPointsInfo.estimated ? `~${itraPointsInfo.points}` : `${itraPointsInfo.points}`} ITRA · {/if}{(course?.topClimbs ?? []).length} {localeStore.t('climbs', 'tanjakan')}{course?.maxElevationM !== null && course?.maxElevationM !== undefined
                ? ` · ${localeStore.t('Peak', 'Puncak')} ${Math.round(course.maxElevationM).toLocaleString('en-US')}m`
                : ''}
            </span>
            <span
              class="material-symbols-outlined text-[20px] text-ink transition-transform duration-150 {terrainOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            >
              expand_more
            </span>
          </div>
        </button>

        {#if terrainOpen}
          <TerrainClimbCard
            embedded={true}
            gradeDistribution={course?.gradeDistribution ?? []}
            topClimbs={course?.topClimbs ?? []}
            minElevationM={course?.minElevationM ?? null}
            maxElevationM={course?.maxElevationM ?? null}
            itraPoints={itraPointsInfo?.points ?? null}
            itraPointsEstimated={itraPointsInfo?.estimated ?? false}
            {itraCategory}
            courseShape={course?.courseShape ?? null}
            onHoverKm={(km) => (hoveredKm = km)}
            onSelectClimb={(climb) => (hoveredKm = (climb.fromKm + climb.toKm) / 2)}
          />
        {/if}
      </section>

      <!-- Accordion #3: RACE STRATEGY & PACING -->
      <section class="overflow-hidden border-b border-outline-variant bg-sheet lg:rounded-lg lg:border">
        <button
          type="button"
          onclick={() => (strategyOpen = !strategyOpen)}
          aria-expanded={strategyOpen}
          class="flex w-full items-center justify-between gap-2 bg-sheet-alt px-3.5 py-3 text-left transition-colors duration-100 hover:bg-sheet lg:px-4 {strategyOpen
            ? 'border-b border-outline-variant'
            : ''}"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-ink" aria-hidden="true">
              tune
            </span>
            <span class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Race Strategy & Pacing', 'Strategi Lomba & Pacing')}
            </span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-[11px] tabular-nums {flagOffUnset ? 'font-semibold text-status-caution' : 'text-ink-muted'}">
              {flagOffUnset ? localeStore.t('Flag-off — (SET START)', 'Flag-off — (ATUR MULAI)') : `${flagOffTime} ${startTimeInfo.tzLabel}`} · {fatigueDrift > 0 ? `+${Math.round(fatigueDrift * 100)}%` : `${Math.round(fatigueDrift * 100)}%`}
            </span>
            <span
              class="material-symbols-outlined text-[20px] text-ink transition-transform duration-150 {strategyOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            >
              expand_more
            </span>
          </div>
        </button>

        {#if strategyOpen}
          <PaceStrategyPanel
            embedded={true}
            {targetTotalSec}
            overallCotMin={finishWaypoint?.cotMin ?? overallCotMinutes}
            {fatigueDrift}
            altitudeAcclimatization={runnerProfileStore.altitudeAcclimatization}
            {flagOffTime}
            {flagOffUnset}
            raceDateISO={startTimeInfo.dateISO}
            tzLabel={startTimeInfo.tzLabel}
            {startTimeISO}
            {result}
            onUpdateOverallCotMin={updateOverallCotMin}
            onUpdateFatigueDrift={(drift) => (fatigueDrift = drift)}
            onUpdateAltitudeAcclimatization={(mode) => runnerProfileStore.setAltitudeAcclimatization(mode)}
            onUpdateFlagOffTime={(hhmm) => {
              flagOffTime = hhmm;
            }}
            onUpdateRaceDate={(isoDate) => (customRaceDate = isoDate || null)}
          />
        {/if}
      </section>

      <!-- Accordion #4: NUTRITION & DROP-BAG -->
      <section class="overflow-hidden border-b border-outline-variant bg-sheet lg:rounded-lg lg:border">
        <button
          type="button"
          onclick={() => (nutritionOpen = !nutritionOpen)}
          aria-expanded={nutritionOpen}
          class="flex w-full items-center justify-between gap-2 bg-sheet-alt px-3.5 py-3 text-left transition-colors duration-100 hover:bg-sheet lg:px-4 {nutritionOpen
            ? 'border-b border-outline-variant'
            : ''}"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
              water_drop
            </span>
            <span class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Nutrition & Drop-Bag', 'Nutrisi & Drop-Bag')}
            </span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-[11px] tabular-nums text-ink-muted">
              {nutritionSummary.totalGels}g{nutritionSummary.totalSolidServings > 0
                ? `+${nutritionSummary.totalSolidServings}s`
                : ''} · {(nutritionSummary.totalFluidsMl / 1000).toFixed(1)}L · {nutritionSummary.totalSaltCaps} Na{dropBagNotesCount > 0
                ? ` · ${dropBagNotesCount} ${localeStore.t('notes', 'catatan')}`
                : ''}
            </span>
            <span
              class="material-symbols-outlined text-[20px] text-ink transition-transform duration-150 {nutritionOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            >
              expand_more
            </span>
          </div>
        </button>

        {#if nutritionOpen}
          <NutritionGearCard
            embedded={true}
            legs={result?.legs ?? []}
            {waypoints}
            {nutritionTargets}
            {startTimeISO}
            totalDurationSec={result?.projectedTotalSec ?? targetTotalSec}
            {routeWeather}
            onUpdateTargets={(next) => (nutritionTargets = next)}
            onEditWaypoint={(id) => openEditWaypoint(id, false)}
          />
        {/if}
      </section>

      <!-- Accordion #5: ROUTE WEATHER (OPEN-METEO) -->
      <section class="overflow-hidden border-b border-outline-variant bg-sheet lg:rounded-lg lg:border">
        <button
          type="button"
          onclick={() => (weatherOpen = !weatherOpen)}
          aria-expanded={weatherOpen}
          class="flex w-full items-center justify-between gap-2 bg-sheet-alt px-3.5 py-3 text-left transition-colors duration-100 hover:bg-sheet lg:px-4 {weatherOpen
            ? 'border-b border-outline-variant'
            : ''}"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
              partly_cloudy_day
            </span>
            <span class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Route Weather', 'Cuaca Rute')}
            </span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-[11px] tabular-nums text-ink-muted">
              {#if routeWeather?.status === 'ok' && routeWeather.slots.length > 0}
                {localeStore.t('Loaded', 'Dimuat')} · {routeWeather.forecastDate}
              {:else}
                Open-Meteo · {startTimeInfo.dateISO}
              {/if}
            </span>
            <span
              class="material-symbols-outlined text-[20px] text-ink transition-transform duration-150 {weatherOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            >
              expand_more
            </span>
          </div>
        </button>

        {#if weatherOpen}
          <RouteWeatherCard
            embedded={true}
            points={course?.points ?? []}
            legs={result?.legs ?? []}
            {startTimeISO}
            onWeatherChange={(w) => (routeWeather = w)}
          />
        {/if}
      </section>

      <!-- Accordion #5: COURSE SEGMENTS & PER-SEGMENT OVERRIDES -->
      <section class="overflow-hidden border-b border-outline-variant bg-sheet lg:rounded-lg lg:border">
        <button
          type="button"
          onclick={() => (segmentsOpen = !segmentsOpen)}
          aria-expanded={segmentsOpen}
          class="flex w-full items-center justify-between gap-2 bg-sheet-alt px-3.5 py-3 text-left transition-colors duration-100 hover:bg-sheet lg:px-4 {segmentsOpen
            ? 'border-b border-outline-variant'
            : ''}"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-summit-orange" aria-hidden="true">
              terrain
            </span>
            <span class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Course Segments', 'Segmen Rute')}
            </span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-[11px] tabular-nums text-ink-muted">
              {segmentCounts.climbs} {localeStore.t('climbs', 'tanjakan')} · {segmentCounts.descents} {localeStore.t('desc', 'turunan')}{segmentOverrides.length > 0
                ? ` · ${segmentOverrides.length} ovr`
                : ''}
            </span>
            <span
              class="material-symbols-outlined text-[20px] text-ink transition-transform duration-150 {segmentsOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            >
              expand_more
            </span>
          </div>
        </button>

        {#if segmentsOpen}
          <CourseSegmentsGrid
            embedded={true}
            segments={course?.segments ?? []}
            maxKm={maxCourseKm}
            {segmentOverrides}
            onHoverKm={(km) => (hoveredKm = km)}
            onAddOverride={addSegmentOverride}
            onRemoveOverride={removeSegmentOverride}
          />
        {/if}
      </section>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════════
       MOBILE (< 1024px) END-OF-PAGE SHARE / EXPORT CTA (In-flow above global bottom nav)
       ═══════════════════════════════════════════════════════════════════════ -->
  {#if course}
    <div class="ta-no-print lg:hidden px-3.5 py-4 bg-sheet">
      <button
        type="button"
        disabled={!result || !result.feasible}
        onclick={() => openExportStudio('gpx_crew')}
        class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-45 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[17px]" aria-hidden="true">share</span>
        <span>{localeStore.t('Share / Export Race Pack', 'Bagikan / Ekspor Paket Lomba')}</span>
      </button>
    </div>
  {/if}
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
    : `${startTimeInfo.dateISO} · ${flagOffUnset ? 'Flag-Off —' : `Flag-Off ${flagOffTime} ${startTimeInfo.tzLabel}`}`}
  tzLabel={startTimeInfo.tzLabel}
  raceId={activeRaceContext?.race.id ?? null}
  categoryId={activeRaceContext?.category.id ?? null}
  raceDateISO={startTimeInfo.dateISO}
  {flagOffTime}
  {flagOffUnset}
  {fatigueDrift}
  altitudeAcclimatization={runnerProfileStore.altitudeAcclimatization}
  {segmentOverrides}
  {startTimeISO}
  {course}
  {waypoints}
  {result}
  {nutritionTargets}
  onClose={() => (exportModalOpen = false)}
/>

{#if raceDayOpen && course && result && result.feasible}
  <RaceDayCompanion
    courseKey={activeRaceContext
      ? `${activeRaceContext.race.id}:${activeRaceContext.category.id}`
      : courseDisplayTitle}
    courseTitle={courseDisplayTitle}
    points={course.points}
    {waypoints}
    paceResult={result}
    nutritionPlan={nutritionSummary}
    {nutritionTargets}
    {startTimeISO}
    raceId={activeRaceContext?.race.id ?? null}
    categoryId={activeRaceContext?.category.id ?? null}
    onClose={() => (raceDayOpen = false)}
  />
{/if}
