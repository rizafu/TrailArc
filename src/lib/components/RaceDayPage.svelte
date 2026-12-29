<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    NutritionTargets,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    Race,
    SavedPacePlan,
  } from '../types/domain.ts';
  import {
    clearActiveRaceDaySession,
    computeNutritionPlan,
    DEFAULT_NUTRITION_TARGETS,
    formatDuration,
    formatElevation,
    formatMetric,
    RACE_DAY_ACTIVE_EVENT,
    readActiveRaceDaySession,
    seedTargetSecondsForCategory,
    type RaceDayActiveSession,
    type RaceNutritionSummary,
  } from '../engine/index.ts';
  import { resolvePublicAssetUrl } from '../router.ts';
  import { loadCustomGpxFromCache } from '../stores/gpxCache.ts';
  import { localeStore } from '../stores/locale.svelte.ts';
  import { runnerProfileStore } from '../stores/runnerProfile.svelte.ts';
  import { savedPlansStore } from '../stores/savedPlans.svelte.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import RaceDayCompanion from './RaceDayCompanion.svelte';

  interface Props {
    initialPlanId?: string | null;
    onOpenStudio: () => void;
    onOpenCalendar: () => void;
    onOpenStudioRace?: (raceId: string, categoryId: string | null) => void;
    onClearPlanParam?: () => void;
  }

  let {
    initialPlanId = null,
    onOpenStudio,
    onOpenCalendar,
    onOpenStudioRace,
    onClearPlanParam,
  }: Props = $props();

  interface LoadedRaceDayBundle {
    courseKey: string;
    courseTitle: string;
    course: PreprocessedCourse;
    waypoints: PlanWaypoint[];
    paceResult: PaceStrategyResult;
    nutritionPlan: RaceNutritionSummary;
    nutritionTargets: NutritionTargets;
    startTimeISO: string | null;
    planId: string | null;
    raceId: string | null;
    categoryId: string | null;
  }

  let catalog = $state<Race[]>([]);
  let activeSession = $state<RaceDayActiveSession | null>(null);
  let nowMs = $state(Date.now());
  let loadingPlanId = $state<string | null>(null);
  let errorMsg = $state<string | null>(null);
  let launchedBundle = $state<LoadedRaceDayBundle | null>(null);
  let autoLaunchedId: string | null = null;

  const workerClient = new GpxEngineWorkerClient();
  const savedPlans = $derived(savedPlansStore.plans);

  function formatHms(totalSec: number): string {
    const safe = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function refreshActiveSession() {
    activeSession = readActiveRaceDaySession();
  }

  async function ensureCatalog(): Promise<Race[]> {
    if (catalog.length > 0) return catalog;
    const res = await fetch('/data/races.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Race[];
    catalog = Array.isArray(data) ? data : [];
    return catalog;
  }

  function buildStartIso(dateISO: string | null, flagOffTime: string): string | null {
    if (!flagOffTime) return null;
    const datePart = dateISO || new Date().toISOString().slice(0, 10);
    return `${datePart}T${flagOffTime}:00`;
  }

  async function launchSavedPlan(plan: SavedPacePlan) {
    loadingPlanId = plan.id;
    errorMsg = null;
    try {
      let xmlString: string | null = null;
      let courseKey = plan.raceId && plan.categoryId ? `${plan.raceId}:${plan.categoryId}` : plan.planName;

      if (plan.source === 'hosted' && plan.raceId && plan.categoryId) {
        const races = await ensureCatalog();
        const race = races.find((r) => r.id === plan.raceId);
        const cat = race?.categories.find((c) => c.id === plan.categoryId);
        if (!cat?.gpxUrl) {
          throw new Error(
            localeStore.t(
              'Official GPX track is not available for this race category.',
              'File GPX resmi tidak tersedia untuk kategori lomba ini.',
            ),
          );
        }
        const gpxRes = await fetch(resolvePublicAssetUrl(cat.gpxUrl));
        if (!gpxRes.ok) throw new Error(`GPX HTTP ${gpxRes.status}`);
        xmlString = await gpxRes.text();
      } else {
        xmlString = await loadCustomGpxFromCache(plan.id);
        if (!xmlString) {
          throw new Error(
            localeStore.t(
              'Cached custom GPX was cleared by the browser. Open this plan in Pace Studio to re-attach the GPX.',
              'Cache GPX kustom sudah terhapus oleh browser. Buka rencana ini di Pace Studio untuk melampirkan ulang GPX.',
            ),
          );
        }
      }

      const course = await workerClient.parseGpx(xmlString);
      const personalCalibration = runnerProfileStore.personalCalibration?.enabled
        ? $state.snapshot(runnerProfileStore.personalCalibration)
        : null;

      const paceResult = await workerClient.solvePace({
        points: course.points,
        targetTotalSec: plan.targetTotalSec,
        fatigueDrift: plan.fatigueDrift,
        altitudeAcclimatization: plan.altitudeAcclimatization,
        personalCalibration,
        waypoints: $state.snapshot(plan.waypoints),
        segmentOverrides: $state.snapshot(plan.segmentOverrides),
      });

      if (!paceResult.feasible) {
        throw new Error(
          localeStore.t(
            'Could not compute feasible splits for this plan. Check COT/target time in Pace Studio.',
            'Gagal menghitung split yang valid untuk rencana ini. Periksa target waktu/COT di Pace Studio.',
          ),
        );
      }

      const targets = plan.nutritionTargets ?? DEFAULT_NUTRITION_TARGETS;
      const nutritionPlan = computeNutritionPlan(paceResult.legs, targets);

      launchedBundle = {
        courseKey,
        courseTitle: plan.planName,
        course,
        waypoints: plan.waypoints,
        paceResult,
        nutritionPlan,
        nutritionTargets: targets,
        startTimeISO: buildStartIso(plan.raceDateISO, plan.flagOffTime),
        planId: plan.id,
        raceId: plan.raceId,
        categoryId: plan.categoryId,
      };
    } catch (err) {
      errorMsg =
        err instanceof Error
          ? err.message
          : localeStore.t('Failed to launch Race-Day Mode.', 'Gagal membuka Mode Hari H.');
    } finally {
      loadingPlanId = null;
    }
  }

  async function resumeActiveRace(session: RaceDayActiveSession) {
    // 1. Prefer matching Saved Plan by planId or raceId:categoryId
    const matchedPlan =
      (session.planId ? savedPlans.find((p) => p.id === session.planId) : undefined) ??
      (session.raceId && session.categoryId
        ? savedPlans.find((p) => p.raceId === session.raceId && p.categoryId === session.categoryId)
        : undefined);
    if (matchedPlan) {
      await launchSavedPlan(matchedPlan);
      return;
    }

    // 2. Fall back to catalog raceId/categoryId if started directly from Pace Studio
    if (session.raceId && session.categoryId) {
      loadingPlanId = session.courseKey;
      errorMsg = null;
      try {
        const races = await ensureCatalog();
        const race = races.find((r) => r.id === session.raceId);
        const cat = race?.categories.find((c) => c.id === session.categoryId);
        if (!race || !cat?.gpxUrl) {
          onOpenStudioRace?.(session.raceId, session.categoryId);
          return;
        }
        const gpxRes = await fetch(resolvePublicAssetUrl(cat.gpxUrl));
        if (!gpxRes.ok) throw new Error(`GPX HTTP ${gpxRes.status}`);
        const xmlString = await gpxRes.text();
        const course = await workerClient.parseGpx(xmlString);
        const seededTargetSec =
          seedTargetSecondsForCategory(cat, runnerProfileStore.profile) ??
          Math.max(3600, Math.round(course.distanceKm * 600));
        const personalCalibration = runnerProfileStore.personalCalibration?.enabled
          ? $state.snapshot(runnerProfileStore.personalCalibration)
          : null;
        const paceResult = await workerClient.solvePace({
          points: course.points,
          targetTotalSec: seededTargetSec,
          fatigueDrift: 0.1,
          altitudeAcclimatization: runnerProfileStore.altitudeAcclimatization,
          personalCalibration,
          waypoints: [],
          segmentOverrides: [],
        });
        const nutritionPlan = computeNutritionPlan(paceResult.legs, DEFAULT_NUTRITION_TARGETS);
        launchedBundle = {
          courseKey: session.courseKey,
          courseTitle: session.courseTitle,
          course,
          waypoints: [],
          paceResult,
          nutritionPlan,
          nutritionTargets: DEFAULT_NUTRITION_TARGETS,
          startTimeISO: buildStartIso(race.startDate, '00:00'),
          planId: null,
          raceId: race.id,
          categoryId: cat.id,
        };
      } catch (err) {
        errorMsg =
          err instanceof Error
            ? err.message
            : localeStore.t('Failed to resume active race.', 'Gagal melanjutkan lomba aktif.');
      } finally {
        loadingPlanId = null;
      }
      return;
    }

    // 3. Custom unsaved course: send user back to Pace Studio
    onOpenStudio();
  }

  $effect(() => {
    const pid = initialPlanId;
    if (!pid || pid === autoLaunchedId || launchedBundle) return;
    const plan = savedPlans.find((p) => p.id === pid);
    if (plan) {
      autoLaunchedId = pid;
      void launchSavedPlan(plan);
    }
  });

  onMount(() => {
    refreshActiveSession();
    void ensureCatalog().catch(() => undefined);

    const tick = setInterval(() => {
      if (activeSession) nowMs = Date.now();
    }, 1000);

    const onSync = () => refreshActiveSession();
    window.addEventListener(RACE_DAY_ACTIVE_EVENT, onSync);
    window.addEventListener('storage', onSync);

    return () => {
      clearInterval(tick);
      window.removeEventListener(RACE_DAY_ACTIVE_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  });

  onDestroy(() => {
    workerClient.terminate();
  });
</script>

{#if launchedBundle}
  <RaceDayCompanion
    courseKey={launchedBundle.courseKey}
    courseTitle={launchedBundle.courseTitle}
    points={launchedBundle.course.points}
    waypoints={launchedBundle.waypoints}
    paceResult={launchedBundle.paceResult}
    nutritionPlan={launchedBundle.nutritionPlan}
    nutritionTargets={launchedBundle.nutritionTargets}
    startTimeISO={launchedBundle.startTimeISO}
    planId={launchedBundle.planId}
    raceId={launchedBundle.raceId}
    categoryId={launchedBundle.categoryId}
    onClose={() => {
      launchedBundle = null;
      refreshActiveSession();
      onClearPlanParam?.();
    }}
  />
{:else}
  <section class="mx-auto max-w-4xl px-4 py-6 sm:px-6 space-y-5">
    <!-- Header -->
    <div class="flex flex-wrap items-start justify-between gap-3 border-b border-outline-variant pb-4">
      <div>
        <div class="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">timer</span>
          <span>{localeStore.t('OFFLINE RACE-DAY COMPANION', 'MODE HARI H OFFLINE')}</span>
        </div>
        <h1 class="mt-1 font-display text-3xl font-bold uppercase tracking-tight text-ink">
          {localeStore.t('Race-Day Launcher', 'Peluncur Mode Hari H')}
        </h1>
        <p class="mt-1 max-w-2xl font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Launch any saved GPX pace plan directly into always-dark OLED Race-Day Mode with live elapsed clock, big-thumb CP check-ins, fueling cadence, offline topo map cache, and GPS radar.',
            'Buka rencana pace GPX tersimpan langsung ke Mode Hari H OLED gelap dengan timer lomba, check-in CP cepat, jadwal nutrisi, cache peta topo offline, dan radar GPS.',
          )}
        </p>
      </div>
    </div>

    {#if errorMsg}
      <div
        role="alert"
        class="rounded-md border border-status-danger/50 bg-status-danger-bg px-3.5 py-2.5 font-sans text-xs text-status-danger"
      >
        {errorMsg}
      </div>
    {/if}

    <!-- Pinned Active Running Race Card (if minimized) -->
    {#if activeSession}
      {@const runningElapsed = Math.max(0, Math.floor((nowMs - activeSession.startedAtMs) / 1000))}
      <div class="rounded-lg border border-emerald-500/60 bg-[#060E20] p-4 text-white">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true"></span>
              <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                {localeStore.t('ACTIVE RACE RUNNING', 'LOMBA SEDANG BERJALAN')}
              </span>
            </div>
            <h2 class="mt-1 truncate font-sans text-base font-bold text-white">
              {activeSession.courseTitle}
            </h2>
            <div class="mt-0.5 font-display text-3xl font-bold tabular-nums text-emerald-300">
              {formatHms(runningElapsed)}
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingPlanId !== null}
              onclick={() => activeSession && void resumeActiveRace(activeSession)}
              class="inline-flex h-10 items-center gap-1.5 rounded-md bg-emerald-600 px-4 font-sans text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">play_arrow</span>
              <span>
                {loadingPlanId === activeSession.courseKey
                  ? localeStore.t('Loading…', 'Memuat…')
                  : localeStore.t('Resume Active Race', 'Lanjutkan Lomba')}
              </span>
            </button>

            <button
              type="button"
              onclick={() => {
                if (!activeSession) return;
                try {
                  localStorage.removeItem(`trailarc-raceday-session:${activeSession.courseKey}`);
                } catch {
                  // ignore
                }
                clearActiveRaceDaySession(activeSession.courseKey);
                refreshActiveSession();
              }}
              class="inline-flex h-10 items-center gap-1 rounded-md border border-red-500/60 bg-red-950/60 px-3 font-mono text-[11px] font-semibold text-red-200 hover:bg-red-900/60"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">stop_circle</span>
              <span>{localeStore.t('Stop', 'Hentikan')}</span>
            </button>
          </div>
        </div>
      </div>
    {/if}

    <!-- Saved GPX Plans List or Explicit Empty State -->
    {#if savedPlans.length === 0}
      <div class="rounded-lg border border-outline-variant bg-sheet p-6 text-center space-y-3">
        <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-outline-variant bg-surface-container text-trail-emerald">
          <span class="material-symbols-outlined text-[24px]" aria-hidden="true">route</span>
        </div>
        <h2 class="font-display text-2xl font-bold uppercase tracking-tight text-ink">
          {localeStore.t('No Saved Plans Ready Yet', 'Belum Ada Rencana Tersimpan')}
        </h2>
        <p class="mx-auto max-w-md font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Open a race from the Calendar or upload a GPX in Pace Studio, set your target time & checkpoints, and save it. Your saved plans will appear here for 1-tap offline Race-Day launch.',
            'Buka lomba dari Kalender atau unggah GPX di Pace Studio, atur target waktu & checkpoint, lalu simpan. Rencana tersimpan akan muncul di sini untuk peluncuran Mode Hari H 1-ketuk secara offline.',
          )}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onclick={onOpenStudio}
            class="inline-flex h-9 items-center gap-1.5 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">tune</span>
            <span>{localeStore.t('Open Pace Studio', 'Buka Pace Studio')}</span>
          </button>
          <button
            type="button"
            onclick={onOpenCalendar}
            class="inline-flex h-9 items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-4 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">calendar_month</span>
            <span>{localeStore.t('Browse Races', 'Jelajahi Lomba')}</span>
          </button>
        </div>
      </div>
    {:else}
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <h2 class="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            {localeStore.t('SAVED GPX PLANS', 'RENCANA GPX TERSIMPAN')} ({savedPlans.length})
          </h2>
          <span class="font-mono text-[10px] text-ink-muted">
            {localeStore.t('1-tap offline launch', 'Peluncuran offline 1-ketuk')}
          </span>
        </div>

        <div class="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-sheet">
          {#each savedPlans as plan (plan.id)}
            <div class="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="truncate font-sans text-sm font-bold text-ink">{plan.planName}</h3>
                  <span class="rounded border border-outline-variant bg-surface-container px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink-muted">
                    {plan.source === 'hosted' ? 'Catalog' : 'Custom GPX'}
                  </span>
                </div>
                <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                  <span>Target {formatDuration(plan.targetTotalSec, { compact: true })}</span>
                  {#if plan.distanceKm !== null}
                    <span>{formatMetric(plan.distanceKm, 1, ' km')}</span>
                  {/if}
                  {#if plan.elevationGainM !== null}
                    <span>{formatElevation(plan.elevationGainM, { signed: true })}</span>
                  {/if}
                  <span>{plan.waypoints.length} CPs</span>
                </div>
              </div>

              <button
                type="button"
                disabled={loadingPlanId !== null}
                onclick={() => void launchSavedPlan(plan)}
                class="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#060E20] px-3.5 font-mono text-xs font-bold text-emerald-300 border border-emerald-500/50 hover:bg-slate-900 disabled:opacity-50"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">timer</span>
                <span>
                  {loadingPlanId === plan.id
                    ? localeStore.t('Loading GPX…', 'Memuat GPX…')
                    : localeStore.t('Launch Race Day', 'Buka Mode Hari H')}
                </span>
              </button>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </section>
{/if}
