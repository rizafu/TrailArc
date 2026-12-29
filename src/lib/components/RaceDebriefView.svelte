<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as echarts from 'echarts/core';
  import { LineChart } from 'echarts/charts';
  import {
    GridComponent,
    MarkLineComponent,
    TooltipComponent,
    VisualMapPiecewiseComponent,
  } from 'echarts/components';
  import { CanvasRenderer } from 'echarts/renderers';
  import type { PreprocessedCourse, RawTrackPoint, SavedPacePlan } from '../types/domain.ts';
  import {
    evaluateRaceDebrief,
    extractDebriefPlanFromJson,
    formatDuration,
    formatMetric,
    formatPace,
    savedPlanToDebriefInput,
    WATCH_FILE_ACCEPT,
    type DebriefPlanInput,
    type DebriefResult,
  } from '../engine/index.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { savedPlansStore } from '../stores/savedPlans.svelte.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  echarts.use([
    LineChart,
    GridComponent,
    TooltipComponent,
    MarkLineComponent,
    VisualMapPiecewiseComponent,
    CanvasRenderer,
  ]);

  interface Props {
    isDark: boolean;
    initialPlanId?: string | null;
    onSyncDebriefRoute?: (planId: string | null) => void;
    onOpenStudio?: () => void;
    onResumeSavedPlan?: (plan: SavedPacePlan) => void;
  }

  let {
    isDark,
    initialPlanId = null,
    onSyncDebriefRoute,
    onOpenStudio,
    onResumeSavedPlan,
  }: Props = $props();

  let selectedPlanId = $state('');
  let importedPlan = $state<DebriefPlanInput | null>(null);
  let planError = $state<string | null>(null);

  let actualFileName = $state<string | null>(null);
  let actualCourse = $state<PreprocessedCourse | null>(null);
  let actualRawPoints = $state<RawTrackPoint[]>([]);
  let isParsingRecording = $state(false);
  let recordingError = $state<string | null>(null);

  let workerClient: GpxEngineWorkerClient | null = null;
  let chartEl = $state<HTMLDivElement | null>(null);
  let chart: echarts.ECharts | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const savedPlans = $derived(savedPlansStore.plans);

  const activePlan = $derived.by<DebriefPlanInput | null>(() => {
    if (importedPlan) return importedPlan;
    if (!selectedPlanId) return null;
    const found = savedPlans.find((p) => p.id === selectedPlanId);
    return found ? savedPlanToDebriefInput(found) : null;
  });

  const selectedSavedPlanObj = $derived(
    !importedPlan && selectedPlanId
      ? savedPlans.find((p) => p.id === selectedPlanId) ?? null
      : null,
  );

  const debriefEval = $derived.by<{ result: DebriefResult | null; error: string | null }>(() => {
    if (!activePlan || !actualCourse || actualRawPoints.length === 0) {
      return { result: null, error: null };
    }
    try {
      return {
        result: evaluateRaceDebrief(activePlan, actualCourse, actualRawPoints),
        error: null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to evaluate race debrief.',
      };
    }
  });

  const debrief = $derived(debriefEval.result);

  function formatSignedDelta(sec: number | null): string {
    if (sec === null || !Number.isFinite(sec)) return '—';
    const abs = Math.abs(sec);
    if (abs < 30) return '0m';
    const sign = sec > 0 ? '+' : '−';
    return `${sign}${formatDuration(abs, { compact: true })}`;
  }

  function deltaColorClass(sec: number | null): string {
    if (sec === null || !Number.isFinite(sec)) return 'text-ink-muted';
    if (sec <= 120) return 'text-trail-emerald';
    if (sec <= 900) return 'text-status-caution';
    return 'text-status-danger';
  }

  function handleSelectSavedPlan(id: string) {
    importedPlan = null;
    planError = null;
    selectedPlanId = id;
    onSyncDebriefRoute?.(id || null);
  }

  async function handleImportPlanJson(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    planError = null;
    try {
      const text = await file.text();
      const parsedJson: unknown = JSON.parse(text);
      importedPlan = extractDebriefPlanFromJson(parsedJson);
      selectedPlanId = '';
      onSyncDebriefRoute?.(null);
    } catch (err) {
      planError =
        err instanceof Error ? err.message : 'Unable to read .trailarc.json plan file.';
    }
  }

  async function handleUploadRecording(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !workerClient) return;
    recordingError = null;
    isParsingRecording = true;
    try {
      const buffer = await file.arrayBuffer();
      const bundle = await workerClient.parseWatchFileWithRaw(buffer, file.name);
      if (!bundle.course.activityStats) {
        actualCourse = null;
        actualRawPoints = [];
        actualFileName = null;
        recordingError = localeStore.t(
          'This file has no recorded timestamps. Upload an actual race recording (.fit, .tcx, or timestamped .gpx) from Garmin, COROS, Suunto, or Strava.',
          'File ini tidak memiliki timestamp rekaman. Unggah file rekaman lomba asli (.fit, .tcx, atau .gpx ber-timestamp) dari Garmin, COROS, Suunto, atau Strava.',
        );
        return;
      }
      actualCourse = bundle.course;
      actualRawPoints = bundle.rawTrackPoints;
      actualFileName = file.name;
    } catch (err) {
      actualCourse = null;
      actualRawPoints = [];
      actualFileName = null;
      recordingError =
        err instanceof Error ? err.message : 'Unable to parse watch recording file.';
    } finally {
      isParsingRecording = false;
    }
  }

  function clearDebrief() {
    selectedPlanId = '';
    importedPlan = null;
    planError = null;
    actualFileName = null;
    actualCourse = null;
    actualRawPoints = [];
    recordingError = null;
    onSyncDebriefRoute?.(null);
  }

  function buildDeltaChartOption(res: DebriefResult): echarts.EChartsCoreOption {
    const dark = isDark;
    const textMuted = dark ? '#94A3B8' : '#475569';
    const gridLine = dark ? '#263244' : '#E2E8F0';
    const maxKm = Math.max(1, Math.ceil(res.plannedResult.totalDistKm));

    return {
      animation: false,
      grid: { left: 52, right: 20, top: 24, bottom: 30 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#0F172A',
        borderColor: '#334155',
        borderWidth: 1,
        textStyle: { color: '#F8FAFC', fontFamily: '"IBM Plex Mono", monospace', fontSize: 11 },
        formatter: (params: unknown) => {
          const arr = Array.isArray(params) ? params : [params];
          const first = arr[0] as { data?: [number, number] } | undefined;
          const pt = first?.data;
          if (!pt) return '';
          const km = pt[0];
          const min = pt[1];
          const label =
            Math.abs(min) < 0.5
              ? 'On plan (0m)'
              : min < 0
                ? `Ahead by ${Math.abs(min).toFixed(1)} min`
                : `Behind by +${min.toFixed(1)} min`;
          return `KM ${km.toFixed(1)}<br/><strong>${label}</strong>`;
        },
      },
      visualMap: {
        show: false,
        dimension: 1,
        pieces: [
          { lte: 0, color: '#15803D' },
          { gt: 0, lte: 15, color: '#F97316' },
          { gt: 15, color: '#DC2626' },
        ],
      },
      xAxis: {
        type: 'value',
        min: 0,
        max: maxKm,
        axisLabel: {
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 10,
          formatter: (val: number) => `${val}k`,
        },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 10,
          formatter: (val: number) => `${val > 0 ? '+' : ''}${val}m`,
        },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      series: [
        {
          name: 'Cumulative Delta (min)',
          type: 'line',
          symbol: 'circle',
          symbolSize: 6,
          smooth: 0.15,
          lineStyle: { width: 2.5 },
          areaStyle: { opacity: 0.14 },
          data: res.deltaSeries,
          markLine: {
            silent: true,
            symbol: 'none',
            data: [
              {
                yAxis: 0,
                lineStyle: { color: textMuted, type: 'dashed', width: 1 },
                label: {
                  show: true,
                  position: 'insideEndTop',
                  formatter: 'ON PLAN (0m)',
                  fontFamily: '"IBM Plex Mono", monospace',
                  fontSize: 9,
                  color: textMuted,
                },
              },
            ],
          },
        },
      ],
    };
  }

  $effect(() => {
    const res = debrief;
    void isDark;
    if (!chartEl || !res) {
      resizeObserver?.disconnect();
      resizeObserver = null;
      chart?.dispose();
      chart = null;
      return;
    }
    if (!chart) {
      chart = echarts.init(chartEl);
      resizeObserver = new ResizeObserver(() => chart?.resize());
      resizeObserver.observe(chartEl);
    }
    chart.setOption(buildDeltaChartOption(res), { notMerge: true });
  });

  // Only pre-select a saved plan if explicitly requested via /debrief?plan=<id>
  $effect(() => {
    if (initialPlanId && !importedPlan && savedPlans.some((p) => p.id === initialPlanId)) {
      selectedPlanId = initialPlanId;
    }
  });

  onMount(() => {
    workerClient = new GpxEngineWorkerClient();
  });

  onDestroy(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    chart?.dispose();
    chart = null;
    workerClient?.terminate();
    workerClient = null;
  });
</script>

<div class="space-y-4">
  <!-- Header -->
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="font-sans text-2xl sm:text-[28px] font-bold tracking-tight text-ink">
        {localeStore.t('Post-Race Debrief', 'Bedah Hasil Lomba')}
      </h1>
      <p class="mt-0.5 font-sans text-xs sm:text-sm text-ink-muted">
        {localeStore.t(
          'Audit your actual watch recording (.fit, .tcx, .gpx) against your TrailArc pace plan — 100% on-device.',
          'Audit rekaman jam GPS asli (.fit, .tcx, .gpx) terhadap rencana pace TrailArc Anda — 100% di perangkat.',
        )}
      </p>
    </div>

    <div class="flex items-center gap-2">
      {#if activePlan || actualCourse}
        <button
          type="button"
          onclick={clearDebrief}
          class="inline-flex h-8 items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span>{localeStore.t('Clear', 'Reset')}</span>
        </button>
      {/if}
      {#if selectedSavedPlanObj && onResumeSavedPlan}
        <button
          type="button"
          onclick={() => onResumeSavedPlan(selectedSavedPlanObj)}
          class="inline-flex h-8 items-center gap-1.5 rounded-md bg-trail-emerald px-3 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">tune</span>
          <span>{localeStore.t('Open Plan in Studio', 'Buka Rencana di Studio')}</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- 2-Slot Intake Row (Plan + Actual Recording) -->
  <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
    <!-- Slot 1: Planned Strategy -->
    <div class="rounded-md border border-outline-variant border-l-[3px] border-l-trail-emerald bg-sheet p-3.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="font-mono text-[11px] font-semibold uppercase tracking-wider text-trail-emerald">
          {localeStore.t('1. Planned Strategy', '1. Rencana Pace')}
        </span>
        <label
          class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-outline-variant bg-sheet-alt px-2 font-sans text-[11px] font-medium text-ink hover:border-ink/40"
        >
          <span class="material-symbols-outlined text-[14px]" aria-hidden="true">upload_file</span>
          <span>.trailarc.json</span>
          <input
            type="file"
            accept=".json,.trailarc.json,application/json"
            onchange={handleImportPlanJson}
            class="hidden"
          />
        </label>
      </div>

      <select
        aria-label={localeStore.t('Select saved pace plan', 'Pilih rencana pace tersimpan')}
        value={importedPlan ? '__imported__' : selectedPlanId}
        onchange={(e) => handleSelectSavedPlan((e.currentTarget as HTMLSelectElement).value)}
        class="w-full rounded-md border border-outline-variant bg-sheet-alt px-2.5 py-1.5 font-sans text-xs font-medium text-ink focus:border-trail-emerald focus:outline-none"
      >
        <option value="">
          {savedPlans.length > 0
            ? localeStore.t('Select a saved plan…', 'Pilih rencana tersimpan…')
            : localeStore.t('No saved plans yet — import .trailarc.json…', 'Belum ada rencana tersimpan — impor .trailarc.json…')}
        </option>
        {#if importedPlan}
          <option value="__imported__">
            {importedPlan.planName} ({localeStore.t('Imported JSON', 'JSON Diimpor')})
          </option>
        {/if}
        {#each savedPlans as plan (plan.id)}
          <option value={plan.id}>
            {plan.planName} · Target {formatDuration(plan.targetTotalSec, { compact: true })}
          </option>
        {/each}
      </select>

      {#if activePlan}
        <p class="truncate font-mono text-[11px] tabular-nums text-ink-muted">
          Target {formatDuration(activePlan.targetTotalSec, { compact: true })} · {activePlan.waypoints.length} CP · Drift {Math.round(activePlan.fatigueDrift * 100)}%
        </p>
      {:else if savedPlans.length === 0 && onOpenStudio}
        <p class="font-sans text-[11px] text-ink-muted">
          {localeStore.t('Save a race plan in', 'Simpan rencana lomba di')}
          <button
            type="button"
            onclick={onOpenStudio}
            class="font-semibold text-trail-emerald hover:underline"
          >
            GPX Pace Studio
          </button>
          {localeStore.t('or import a .trailarc.json backup.', 'atau impor cadangan .trailarc.json.')}
        </p>
      {/if}

      {#if planError}
        <p class="font-sans text-[11px] font-medium text-status-danger">{planError}</p>
      {/if}
    </div>

    <!-- Slot 2: Actual Watch Recording -->
    <div class="rounded-md border border-outline-variant border-l-[3px] border-l-summit-orange bg-sheet p-3.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="font-mono text-[11px] font-semibold uppercase tracking-wider text-summit-orange">
          {localeStore.t('2. Actual Race Recording', '2. Rekaman Jam GPS Asli')}
        </span>
        <span class="font-mono text-[10px] uppercase text-ink-muted">
          .FIT · .TCX · .GPX · .GZ · .ZIP
        </span>
      </div>

      <label
        class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-dashed border-outline-variant bg-sheet-alt px-3 py-1.5 font-sans text-xs font-medium text-ink hover:border-summit-orange transition-colors duration-100"
      >
        <span class="flex items-center gap-1.5 truncate">
          <span class="material-symbols-outlined text-[16px] text-summit-orange" aria-hidden="true">
            watch
          </span>
          {#if isParsingRecording}
            <span>{localeStore.t('Parsing watch recording…', 'Memproses rekaman jam…')}</span>
          {:else if actualFileName}
            <span class="truncate font-semibold">{actualFileName}</span>
          {:else}
            <span class="text-ink-muted">
              {localeStore.t('Upload Garmin / COROS / Suunto / Strava file…', 'Unggah file Garmin / COROS / Suunto / Strava…')}
            </span>
          {/if}
        </span>
        <span class="shrink-0 rounded bg-sheet px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink border border-outline-variant">
          {actualFileName ? localeStore.t('Change', 'Ganti') : localeStore.t('Browse', 'Pilih')}
        </span>
        <input
          type="file"
          accept={WATCH_FILE_ACCEPT}
          onchange={handleUploadRecording}
          class="hidden"
        />
      </label>

      {#if actualCourse?.activityStats}
        <p class="truncate font-mono text-[11px] tabular-nums text-ink-muted">
          {formatMetric(actualCourse.activityStats.distanceKm, 1, ' km')} ·
          {localeStore.t('Elapsed', 'Total')} {formatDuration(actualCourse.activityStats.elapsedSec, { compact: true })} ·
          {localeStore.t('Moving', 'Gerak')} {formatDuration(actualCourse.activityStats.movingSec, { compact: true })}
        </p>
      {/if}

      {#if recordingError}
        <p class="font-sans text-[11px] font-medium text-status-danger">{recordingError}</p>
      {/if}
    </div>
  </div>

  {#if debriefEval.error}
    <div class="rounded-md border border-status-danger/40 bg-status-danger-bg px-4 py-3 font-sans text-xs text-status-danger">
      {debriefEval.error}
    </div>
  {/if}

  {#if !debrief}
    <!-- Explicit Empty State (Never assumes or fabricates data) -->
    <section class="rounded-md border border-dashed border-outline-variant bg-sheet px-5 py-10 text-center">
      <div class="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant bg-sheet-alt text-trail-emerald">
        <span class="material-symbols-outlined text-[22px]" aria-hidden="true">analytics</span>
      </div>
      <h2 class="mt-3 font-sans text-sm font-semibold text-ink">
        {localeStore.t(
          'Load both a saved plan and a watch recording to run your debrief',
          'Muat rencana tersimpan dan rekaman jam GPS untuk memulai bedah hasil',
        )}
      </h2>
      <p class="mx-auto mt-1 max-w-lg font-sans text-xs text-ink-muted">
        {localeStore.t(
          'TrailArc matches your actual GPS timestamps against every planned checkpoint to audit aid-station overages, second-half climbing VAM decay, and pacing takeaways — 100% client-side.',
          'TrailArc mencocokkan timestamp GPS asli Anda terhadap setiap checkpoint rencana untuk mengaudit durasi istirahat WS, penurunan VAM tanjakan paruh akhir, dan evaluasi pace — 100% lokal di browser.',
        )}
      </p>

      <div class="mx-auto mt-5 flex max-w-md flex-col gap-2 sm:flex-row sm:justify-center font-mono text-[11px]">
        <div
          class="inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 {activePlan
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
            : 'border-outline-variant bg-sheet-alt text-ink-muted'}"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
            {activePlan ? 'check_circle' : 'radio_button_unchecked'}
          </span>
          <span>{localeStore.t('1. Planned Strategy', '1. Rencana Pace')}</span>
        </div>

        <div
          class="inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 {actualCourse?.activityStats
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
            : 'border-outline-variant bg-sheet-alt text-ink-muted'}"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
            {actualCourse?.activityStats ? 'check_circle' : 'radio_button_unchecked'}
          </span>
          <span>{localeStore.t('2. Watch Recording', '2. Rekaman Jam GPS')}</span>
        </div>
      </div>
    </section>
  {:else}
    <!-- 4-Card Executive Summary -->
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4 font-mono tabular-nums">
      <div class="rounded-md border border-outline-variant bg-sheet p-3.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Finish Delta', 'Selisih Finis')}
        </div>
        <div class="mt-1 text-xl font-bold {deltaColorClass(debrief.finishDeltaSec)}">
          {formatSignedDelta(debrief.finishDeltaSec)}
        </div>
        <div class="mt-0.5 text-[11px] text-ink-muted">
          {formatDuration(debrief.actualElapsedSec, { compact: true })} vs {formatDuration(debrief.plannedTotalSec, { compact: true })}
        </div>
      </div>

      <div class="rounded-md border border-outline-variant bg-sheet p-3.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Aid-Station Rest', 'Istirahat WS')}
        </div>
        <div class="mt-1 text-xl font-bold {deltaColorClass(debrief.restDeltaSec)}">
          {formatSignedDelta(debrief.restDeltaSec)}
        </div>
        <div class="mt-0.5 text-[11px] text-ink-muted">
          {formatDuration(debrief.actualTotalStoppedSec, { compact: true })} vs {formatDuration(debrief.plannedTotalRestSec, { compact: true })}
        </div>
      </div>

      <div class="rounded-md border border-outline-variant bg-sheet p-3.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Climbing VAM Fade', 'Penurunan VAM')}
        </div>
        <div class="mt-1 text-xl font-bold text-ink">
          {#if debrief.fade.vamDecayPct !== null}
            {debrief.fade.vamDecayPct > 0 ? '−' : '+'}{Math.abs(Math.round(debrief.fade.vamDecayPct))}%
          {:else}
            —
          {/if}
        </div>
        <div class="mt-0.5 text-[11px] text-ink-muted">
          {#if debrief.fade.firstHalfVamMPerHr && debrief.fade.secondHalfVamMPerHr}
            {Math.round(debrief.fade.firstHalfVamMPerHr)} → {Math.round(debrief.fade.secondHalfVamMPerHr)} m/hr
          {:else}
            {localeStore.t('Insufficient ≥8% climbs', 'Tanjakan ≥8% minim')}
          {/if}
        </div>
      </div>

      <div class="rounded-md border border-outline-variant bg-sheet p-3.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Actual GAP vs Plan', 'GAP Aktual vs Rencana')}
        </div>
        <div class="mt-1 text-xl font-bold text-ink">
          {formatPace(debrief.actualGapSecPerKm)}
        </div>
        <div class="mt-0.5 text-[11px] text-ink-muted">
          {localeStore.t('Plan base', 'Basis rencana')} {formatPace(debrief.plannedBasePaceSecPerKm)}
        </div>
      </div>
    </div>

    <!-- Cumulative Ahead / Behind Chart -->
    <section class="rounded-md border border-outline-variant bg-sheet p-3.5 sm:p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
            {localeStore.t('Cumulative Ahead / Behind Plan', 'Akumulasi Lebih Cepat / Lambat dari Rencana')}
          </h2>
          <p class="font-sans text-[11px] text-ink-muted">
            {localeStore.t(
              'Below 0m (green) = ahead of planned ETA · Above 0m (orange/red) = behind plan',
              'Di bawah 0m (hijau) = lebih cepat dari ETA · Di atas 0m (oranye/merah) = tertinggal dari rencana',
            )}
          </p>
        </div>
        {#if debrief.fade.recommendedFatigueDrift !== null}
          <span class="rounded border border-outline-variant bg-sheet-alt px-2 py-1 font-mono text-[10px] font-semibold text-ink">
            {localeStore.t('Suggested Drift:', 'Saran Drift:')} +{Math.round(debrief.fade.recommendedFatigueDrift * 100)}%
          </span>
        {/if}
      </div>
      <div bind:this={chartEl} class="mt-3 h-[230px] sm:h-[260px] w-full"></div>
    </section>

    <!-- Deterministic Rule-Based Insights -->
    {#if debrief.insights.length > 0}
      <section class="rounded-md border border-outline-variant bg-sheet p-3.5 sm:p-4 space-y-2.5">
        <h2 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
          {localeStore.t('Key Takeaways (Rule-Based Audit)', 'Temuan Utama (Audit Berbasis Data)')}
        </h2>
        <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {#each debrief.insights as ins (ins.id)}
            <div
              class="rounded-md border p-3 {ins.severity === 'positive'
                ? 'border-trail-emerald/40 bg-status-safe-bg'
                : ins.severity === 'risk'
                  ? 'border-status-danger/40 bg-status-danger-bg'
                  : 'border-summit-orange/40 bg-status-caution-bg'}"
            >
              <div class="flex items-start gap-2">
                <span
                  class="material-symbols-outlined mt-0.5 text-[16px] shrink-0 {ins.severity === 'positive'
                    ? 'text-trail-emerald'
                    : ins.severity === 'risk'
                      ? 'text-status-danger'
                      : 'text-summit-orange'}"
                  aria-hidden="true"
                >
                  {ins.severity === 'positive'
                    ? 'check_circle'
                    : ins.severity === 'risk'
                      ? 'warning'
                      : 'info'}
                </span>
                <div class="min-w-0">
                  <div class="font-sans text-xs font-semibold text-ink">
                    {localeStore.t(ins.titleEn, ins.titleId)}
                  </div>
                  <p class="mt-0.5 font-sans text-[11px] leading-relaxed text-ink-muted">
                    {localeStore.t(ins.detailEn, ins.detailId)}
                  </p>
                </div>
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <!-- Per-Leg Plan vs Actual Table -->
    <section class="overflow-hidden rounded-md border border-outline-variant bg-sheet">
      <div class="border-b border-outline-variant bg-sheet-alt px-4 py-2.5">
        <h2 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
          {localeStore.t('Per-Checkpoint Plan vs. Actual Splits', 'Split Rencana vs. Aktual per Checkpoint')}
        </h2>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-left">
          <thead>
            <tr class="border-b border-outline-variant bg-sheet-alt font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <th class="px-3.5 py-2">{localeStore.t('Checkpoint', 'Checkpoint')}</th>
              <th class="px-3 py-2 text-right">KM</th>
              <th class="px-3 py-2 text-right">{localeStore.t('Plan ETA', 'ETA Rencana')}</th>
              <th class="px-3 py-2 text-right">{localeStore.t('Actual', 'Aktual')}</th>
              <th class="px-3 py-2 text-right">{localeStore.t('Delta', 'Selisih')}</th>
              <th class="px-3 py-2 text-right">{localeStore.t('Plan Rest', 'Ist. Rencana')}</th>
              <th class="px-3 py-2 text-right">{localeStore.t('Actual Stop', 'Stop Aktual')}</th>
              <th class="px-3 py-2 text-right">{localeStore.t('Actual GAP', 'GAP Aktual')}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-grid-line font-mono text-xs tabular-nums">
            {#each debrief.legs as leg (leg.index)}
              <tr class="hover:bg-sheet-alt/60">
                <td class="px-3.5 py-2 font-sans font-medium text-ink">{leg.name}</td>
                <td class="px-3 py-2 text-right text-ink-muted">{leg.toKm.toFixed(1)}</td>
                <td class="px-3 py-2 text-right text-ink-muted">
                  {formatDuration(leg.plannedArrivalSec, { compact: true })}
                </td>
                <td class="px-3 py-2 text-right font-semibold text-ink">
                  {leg.actualArrivalSec !== null
                    ? formatDuration(leg.actualArrivalSec, { compact: true })
                    : '—'}
                </td>
                <td class="px-3 py-2 text-right font-semibold {deltaColorClass(leg.deltaArrivalSec)}">
                  {formatSignedDelta(leg.deltaArrivalSec)}
                </td>
                <td class="px-3 py-2 text-right text-ink-muted">
                  {leg.plannedRestSec > 0
                    ? formatDuration(leg.plannedRestSec, { compact: true })
                    : '—'}
                </td>
                <td
                  class="px-3 py-2 text-right {leg.deltaRestSec >= 120
                    ? 'text-status-caution font-semibold'
                    : 'text-ink'}"
                >
                  {leg.actualStoppedSec >= 30
                    ? formatDuration(leg.actualStoppedSec, { compact: true })
                    : '—'}
                </td>
                <td class="px-3 py-2 text-right text-ink">
                  {formatPace(leg.actualGapSecPerKm)}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</div>
