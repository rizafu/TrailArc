<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as echarts from 'echarts/core';
  import { LineChart } from 'echarts/charts';
  import {
    GridComponent,
    LegendComponent,
    MarkLineComponent,
    TooltipComponent,
  } from 'echarts/components';
  import { CanvasRenderer } from 'echarts/renderers';
  import type { Race, RaceCategory } from '../types/domain.ts';
  import {
    buildCatalogCompareItem,
    buildGpxCompareItem,
    buildOverlaySeries,
    formatDuration,
    formatElevation,
    formatMetric,
    seedTargetSecondsForCategory,
    WATCH_FILE_ACCEPT,
    type RacePreloadPayload,
    type RouteCompareItem,
    type RunnerReadinessProfile,
  } from '../engine/index.ts';
  import type { GpxProfileMap } from './calendar/sparkline.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, CanvasRenderer]);

  interface Props {
    isDark: boolean;
    initialAKey?: string | null;
    initialBKey?: string | null;
    profile?: RunnerReadinessProfile | null;
    onSyncCompareRoute?: (aKey: string | null, bKey: string | null) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
  }

  let {
    isDark,
    initialAKey = null,
    initialBKey = null,
    profile = null,
    onSyncCompareRoute,
    onPlanRace,
  }: Props = $props();

  interface CatalogOption {
    key: string;
    label: string;
    race: Race;
    category: RaceCategory;
  }

  let races = $state<Race[]>([]);
  let gpxProfiles = $state<GpxProfileMap>({});
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);

  let selectedAKey = $state<string>('');
  let selectedBKey = $state<string>('');
  let customGpxA = $state<RouteCompareItem | null>(null);
  let customGpxB = $state<RouteCompareItem | null>(null);
  let uploadError = $state<string | null>(null);
  let xMode = $state<'km' | 'pct'>('pct');
  let linkCopied = $state(false);

  let chartEl = $state<HTMLDivElement | null>(null);
  let chart: echarts.ECharts | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let workerClient: GpxEngineWorkerClient | null = null;

  const catalogOptions = $derived.by<CatalogOption[]>(() => {
    const out: CatalogOption[] = [];
    const sorted = [...races].sort(
      (a, b) => a.name.localeCompare(b.name) || a.startDate.localeCompare(b.startDate),
    );
    for (const race of sorted) {
      for (const category of race.categories) {
        out.push({
          key: `${race.id}:${category.id}`,
          label: `${race.name} — ${category.label}${category.gpxUrl ? ' (GPX)' : ''}`,
          race,
          category,
        });
      }
    }
    return out;
  });

  const optionByKey = $derived.by(() => {
    const map = new Map<string, CatalogOption>();
    for (const opt of catalogOptions) {
      map.set(opt.key, opt);
    }
    return map;
  });

  const itemA = $derived.by<RouteCompareItem | null>(() => {
    if (customGpxA) return customGpxA;
    const opt = optionByKey.get(selectedAKey);
    if (!opt) return null;
    const prof = opt.category.gpxUrl ? gpxProfiles[opt.category.gpxUrl] ?? null : null;
    return buildCatalogCompareItem(opt.race, opt.category, prof);
  });

  const itemB = $derived.by<RouteCompareItem | null>(() => {
    if (customGpxB) return customGpxB;
    const opt = optionByKey.get(selectedBKey);
    if (!opt) return null;
    const prof = opt.category.gpxUrl ? gpxProfiles[opt.category.gpxUrl] ?? null : null;
    return buildCatalogCompareItem(opt.race, opt.category, prof);
  });

  function formatDelta(
    a: number | null,
    b: number | null,
    unit: string,
    decimals = 0,
  ): string {
    if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return '—';
    const diff = b - a;
    if (Math.abs(diff) < 0.05) return '0';
    const sign = diff > 0 ? '+' : '−';
    const formatted =
      decimals > 0
        ? Math.abs(diff).toFixed(decimals)
        : Math.round(Math.abs(diff)).toLocaleString('en-US');
    return `${sign}${formatted}${unit}`;
  }

  function syncUrl() {
    const a = customGpxA ? null : selectedAKey || null;
    const b = customGpxB ? null : selectedBKey || null;
    onSyncCompareRoute?.(a, b);
  }

  function handleSelectA(key: string) {
    customGpxA = null;
    selectedAKey = key;
    syncUrl();
  }

  function handleSelectB(key: string) {
    customGpxB = null;
    selectedBKey = key;
    syncUrl();
  }

  function swapCourses() {
    const prevKeyA = selectedAKey;
    const prevGpxA = customGpxA;
    selectedAKey = selectedBKey;
    customGpxA = customGpxB;
    selectedBKey = prevKeyA;
    customGpxB = prevGpxA;
    syncUrl();
  }

  async function handleUploadGpx(slot: 'a' | 'b', event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !workerClient) return;
    uploadError = null;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await workerClient.parseWatchFile(buffer, file.name);
      const item = buildGpxCompareItem(parsed, file.name);
      if (slot === 'a') {
        customGpxA = item;
      } else {
        customGpxB = item;
      }
      syncUrl();
    } catch (err) {
      uploadError = err instanceof Error ? err.message : 'Unable to parse uploaded route file.';
    }
  }

  async function copyCompareLink() {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      linkCopied = true;
      setTimeout(() => {
        linkCopied = false;
      }, 2000);
    } catch {
      window.prompt('Copy comparison link:', window.location.href);
    }
  }

  function openInStudio(item: RouteCompareItem | null) {
    if (!item || item.source !== 'catalog' || !item.raceId || !item.categoryId) return;
    const opt = optionByKey.get(`${item.raceId}:${item.categoryId}`);
    if (!opt) return;
    onPlanRace({
      race: opt.race,
      category: opt.category,
      seededTargetSec: seedTargetSecondsForCategory(opt.category, profile),
    });
  }

  function buildChartOption(): echarts.EChartsCoreOption {
    const dark = isDark;
    const textMuted = dark ? '#94A3B8' : '#475569';
    const gridLine = dark ? '#263244' : '#E2E8F0';
    const seriesA = buildOverlaySeries(itemA, xMode);
    const seriesB = buildOverlaySeries(itemB, xMode);

    const maxPeak = Math.max(itemA?.peakElevationM ?? 0, itemB?.peakElevationM ?? 0);
    const markLines =
      maxPeak > 1500
        ? [
            {
              yAxis: 1500,
              lineStyle: { color: '#F97316', type: 'dashed' as const, width: 1, opacity: 0.45 },
              label: {
                show: true,
                position: 'insideEndTop' as const,
                formatter: '1,500m HYPOXIA',
                fontFamily: '"IBM Plex Mono", monospace',
                fontSize: 9,
                color: '#F97316',
              },
            },
          ]
        : [];

    return {
      animation: false,
      grid: { left: 50, right: 18, top: 34, bottom: 30 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#0F172A',
        borderColor: '#334155',
        borderWidth: 1,
        textStyle: { color: '#F8FAFC', fontFamily: '"IBM Plex Mono", monospace', fontSize: 11 },
      },
      legend: {
        top: 2,
        left: 50,
        textStyle: { color: textMuted, fontFamily: '"IBM Plex Sans", sans-serif', fontSize: 11 },
      },
      xAxis: {
        type: 'value',
        name: xMode === 'pct' ? '%' : 'km',
        nameTextStyle: { color: textMuted, fontFamily: '"IBM Plex Mono", monospace', fontSize: 10 },
        min: 0,
        max:
          xMode === 'pct'
            ? 100
            : Math.max(10, Math.ceil(Math.max(itemA?.distanceKm ?? 0, itemB?.distanceKm ?? 0))),
        axisLabel: {
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 10,
          formatter: (val: number) => (xMode === 'pct' ? `${val}%` : `${val}k`),
        },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 10,
          formatter: (val: number) => `${val}m`,
        },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      series: [
        {
          name: itemA?.title ?? 'Course A',
          type: 'line',
          showSymbol: false,
          smooth: 0.15,
          lineStyle: { color: '#15803D', width: 2.2 },
          areaStyle: { color: 'rgba(21, 128, 61, 0.14)' },
          data: seriesA,
          markLine: { silent: true, symbol: 'none', data: markLines },
        },
        {
          name: itemB?.title ?? 'Course B',
          type: 'line',
          showSymbol: false,
          smooth: 0.15,
          lineStyle: { color: '#F97316', width: 2.2 },
          areaStyle: { color: 'rgba(249, 115, 22, 0.10)' },
          data: seriesB,
        },
      ],
    };
  }

  $effect(() => {
    void itemA;
    void itemB;
    void xMode;
    void isDark;
    if (!chartEl) {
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
    chart.setOption(buildChartOption(), { notMerge: true });
  });

  // Sync incoming route keys (e.g. from RaceDetailDrawer "Compare" button or browser Back/Forward)
  $effect(() => {
    if (catalogOptions.length === 0) return;
    if (initialAKey && optionByKey.has(initialAKey) && !customGpxA) {
      selectedAKey = initialAKey;
    }
    if (initialBKey && optionByKey.has(initialBKey) && !customGpxB) {
      selectedBKey = initialBKey;
    }
  });

  const presetMatchups = $derived.by(() => {
    const gpxOpts = catalogOptions.filter((o) => Boolean(o.category.gpxUrl));
    const findOpt = (raceSub: string, catSub: string) =>
      gpxOpts.find(
        (o) =>
          o.race.id.toLowerCase().includes(raceSub) &&
          o.category.label.toLowerCase().includes(catSub),
      );

    const candidates: Array<{ label: string; a: CatalogOption | undefined; b: CatalogOption | undefined }> = [
      {
        label: 'Rinjani 60K vs BTS100 70K',
        a: findOpt('rinjani', '60'),
        b: findOpt('bts100', '70'),
      },
      {
        label: 'Rinjani 162K vs BTS100 170K',
        a: findOpt('rinjani', '162'),
        b: findOpt('bts100', '170'),
      },
      {
        label: 'BTS100 100K vs Dieng / Merbabu',
        a: findOpt('bts100', '100'),
        b: findOpt('dieng', '100') ?? findOpt('merbabu', '50') ?? gpxOpts.find((o) => !o.race.id.includes('bts100') && !o.race.id.includes('rinjani')),
      },
    ];

    const out: Array<{ label: string; aKey: string; bKey: string }> = [];
    for (const c of candidates) {
      if (c.a && c.b && c.a.key !== c.b.key) {
        out.push({
          label: `${c.a.race.name.split(' ')[0]} ${c.a.category.label} vs ${c.b.race.name.split(' ')[0]} ${c.b.category.label}`,
          aKey: c.a.key,
          bKey: c.b.key,
        });
      }
    }
    return out;
  });

  function applyPreset(aKey: string, bKey: string) {
    customGpxA = null;
    customGpxB = null;
    selectedAKey = aKey;
    selectedBKey = bKey;
    syncUrl();
  }

  function clearComparison() {
    customGpxA = null;
    customGpxB = null;
    selectedAKey = '';
    selectedBKey = '';
    uploadError = null;
    syncUrl();
  }

  onMount(async () => {
    workerClient = new GpxEngineWorkerClient();
    isLoading = true;
    loadError = null;
    try {
      const [racesRes, profilesRes] = await Promise.all([
        fetch('/data/races.json'),
        fetch('/data/gpx-profiles.json').catch(() => null),
      ]);
      if (!racesRes.ok) throw new Error(`HTTP ${racesRes.status}`);
      races = (await racesRes.json()) as Race[];
      if (profilesRes && profilesRes.ok) {
        gpxProfiles = (await profilesRes.json()) as GpxProfileMap;
      }

      if (initialAKey && optionByKey.has(initialAKey)) {
        selectedAKey = initialAKey;
      }
      if (initialBKey && optionByKey.has(initialBKey)) {
        selectedBKey = initialBKey;
      }
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Unable to load race directory.';
    } finally {
      isLoading = false;
    }
  });

  onDestroy(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    chart?.dispose();
    chart = null;
    workerClient?.terminate();
    workerClient = null;
  });

  const metricRows = $derived.by(() => {
    const a = itemA;
    const b = itemB;
    return [
      {
        label: localeStore.t('Distance', 'Jarak'),
        valA: formatMetric(a?.distanceKm, 1, ' km'),
        valB: formatMetric(b?.distanceKm, 1, ' km'),
        delta: formatDelta(a?.distanceKm ?? null, b?.distanceKm ?? null, ' km', 1),
      },
      {
        label: localeStore.t('Elevation Gain (+D)', 'Elevasi Naik (+D)'),
        valA: formatElevation(a?.elevationGainM, { signed: true }),
        valB: formatElevation(b?.elevationGainM, { signed: true }),
        delta: formatDelta(a?.elevationGainM ?? null, b?.elevationGainM ?? null, ' m', 0),
      },
      {
        label: 'Effort-KM',
        valA: formatMetric(a?.effortKm, 1),
        valB: formatMetric(b?.effortKm, 1),
        delta: formatDelta(a?.effortKm ?? null, b?.effortKm ?? null, '', 1),
      },
      {
        label: localeStore.t('Climb Density', 'Kepadatan Tanjakan'),
        valA: formatMetric(a?.verticalDensity, 0, ' m/km'),
        valB: formatMetric(b?.verticalDensity, 0, ' m/km'),
        delta: formatDelta(a?.verticalDensity ?? null, b?.verticalDensity ?? null, ' m/km', 0),
      },
      {
        label: localeStore.t('Summit Peak', 'Puncak Tertinggi'),
        valA: a?.peakElevationM ? `${a.peakElevationM.toLocaleString('en-US')} m` : '—',
        valB: b?.peakElevationM ? `${b.peakElevationM.toLocaleString('en-US')} m` : '—',
        delta: formatDelta(a?.peakElevationM ?? null, b?.peakElevationM ?? null, ' m', 0),
      },
      {
        label: localeStore.t('Above 1,500m (Hypoxia)', 'Di atas 1.500m (Hipoksia)'),
        valA: a?.highAltitudePct !== null && a?.highAltitudePct !== undefined ? `${a.highAltitudePct}%` : '—',
        valB: b?.highAltitudePct !== null && b?.highAltitudePct !== undefined ? `${b.highAltitudePct}%` : '—',
        delta: formatDelta(a?.highAltitudePct ?? null, b?.highAltitudePct ?? null, '%', 0),
      },
      {
        label: localeStore.t('Overall COT', 'Batas Waktu (COT)'),
        valA: a?.overallCotMinutes ? formatDuration(a.overallCotMinutes * 60, { compact: true }) : '—',
        valB: b?.overallCotMinutes ? formatDuration(b.overallCotMinutes * 60, { compact: true }) : '—',
        delta:
          a?.overallCotMinutes && b?.overallCotMinutes
            ? formatDelta(a.overallCotMinutes / 60, b.overallCotMinutes / 60, ' h', 1)
            : '—',
      },
      {
        label: localeStore.t('COT Tightness', 'Ketatnya COT'),
        valA: formatMetric(a?.effortPerHr, 2, ' e-km/h'),
        valB: formatMetric(b?.effortPerHr, 2, ' e-km/h'),
        delta: formatDelta(a?.effortPerHr ?? null, b?.effortPerHr ?? null, ' e-km/h', 2),
      },
      {
        label: localeStore.t('ITRA Category / Pts', 'Kategori / Poin ITRA'),
        valA: a?.itraCategory ? `${a.itraCategory} · ${a.itraPoints ?? '—'} pts` : '—',
        valB: b?.itraCategory ? `${b.itraCategory} · ${b.itraPoints ?? '—'} pts` : '—',
        delta: formatDelta(a?.itraPoints ?? null, b?.itraPoints ?? null, ' pts', 0),
      },
    ];
  });
</script>

<div class="space-y-4">
  <!-- Header -->
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="font-sans text-2xl sm:text-[28px] font-bold tracking-tight text-ink">
        {localeStore.t('Compare Races & GPX Routes', 'Bandingkan Lomba & Rute GPX')}
      </h1>
      <p class="mt-0.5 font-sans text-xs sm:text-sm text-ink-muted">
        {localeStore.t(
          'Overlay two elevation profiles and compare Effort-KM, climb density, peak altitude, and COT tightness side-by-side.',
          'Tumpangkan dua profil elevasi dan bandingkan Effort-KM, kepadatan tanjakan, puncak, dan ketatnya COT berdampingan.',
        )}
      </p>
    </div>

    <div class="flex items-center gap-2">
      {#if itemA || itemB}
        <button
          type="button"
          onclick={clearComparison}
          class="inline-flex h-8 items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span>{localeStore.t('Clear', 'Reset')}</span>
        </button>
      {/if}

      <button
        type="button"
        onclick={swapCourses}
        disabled={!itemA && !itemB}
        class="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink hover:border-ink/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">swap_horiz</span>
        <span>{localeStore.t('Swap A/B', 'Tukar A/B')}</span>
      </button>

      <button
        type="button"
        onclick={copyCompareLink}
        disabled={!itemA && !itemB}
        class="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
          {linkCopied ? 'check' : 'link'}
        </span>
        <span>{linkCopied ? localeStore.t('Copied', 'Disalin') : localeStore.t('Copy Link', 'Salin Tautan')}</span>
      </button>
    </div>
  </div>

  {#if loadError}
    <div class="rounded-md border border-danger-red/40 bg-status-danger-bg px-4 py-3 text-sm text-danger-red">
      {loadError}
    </div>
  {:else if isLoading}
    <div class="rounded-md border border-outline-variant bg-sheet p-6 text-center font-mono text-xs text-ink-muted">
      {localeStore.t('Loading race catalog…', 'Memuat katalog lomba…')}
    </div>
  {:else}
    {#if uploadError}
      <div class="rounded-md border border-danger-red/40 bg-status-danger-bg px-3.5 py-2 text-xs text-danger-red">
        {uploadError}
      </div>
    {/if}

    <!-- Two Course Pickers (A = Emerald, B = Summit Orange) -->
    <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
      <!-- Slot A -->
      <div class="rounded-md border border-outline-variant border-l-[3px] border-l-trail-emerald bg-sheet p-3.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[11px] font-semibold uppercase tracking-wider text-trail-emerald">
            {localeStore.t('Course A', 'Rute A')}
          </span>
          <div class="flex items-center gap-1.5">
            <label
              class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-outline-variant bg-sheet-alt px-2 font-sans text-[11px] font-medium text-ink hover:border-ink/40"
            >
              <span class="material-symbols-outlined text-[14px]" aria-hidden="true">upload_file</span>
              <span>.GPX/.FIT</span>
              <input
                type="file"
                accept={WATCH_FILE_ACCEPT}
                onchange={(e) => handleUploadGpx('a', e)}
                class="hidden"
              />
            </label>
            {#if itemA?.source === 'catalog'}
              <button
                type="button"
                onclick={() => openInStudio(itemA)}
                class="inline-flex h-7 items-center gap-1 rounded-md bg-trail-emerald px-2 font-sans text-[11px] font-semibold text-white hover:bg-primary-hover"
              >
                <span class="material-symbols-outlined text-[13px]" aria-hidden="true">route</span>
                <span>Studio</span>
              </button>
            {/if}
          </div>
        </div>

        <select
          aria-label="Select Course A"
          value={customGpxA ? '__custom__' : selectedAKey}
          onchange={(e) => handleSelectA((e.currentTarget as HTMLSelectElement).value)}
          class="w-full rounded-md border border-outline-variant bg-sheet-alt px-2.5 py-1.5 font-sans text-xs font-medium text-ink focus:border-trail-emerald focus:outline-none"
        >
          <option value="">{localeStore.t('Select Course A…', 'Pilih Rute A…')}</option>
          {#if customGpxA}
            <option value="__custom__">{customGpxA.title} ({localeStore.t('Uploaded', 'Diunggah')})</option>
          {/if}
          {#each catalogOptions as opt (opt.key)}
            <option value={opt.key}>{opt.label}</option>
          {/each}
        </select>

        {#if itemA}
          <p class="truncate font-mono text-[11px] text-ink-muted">{itemA.subtitle}</p>
        {/if}
      </div>

      <!-- Slot B -->
      <div class="rounded-md border border-outline-variant border-l-[3px] border-l-summit-orange bg-sheet p-3.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[11px] font-semibold uppercase tracking-wider text-summit-orange">
            {localeStore.t('Course B', 'Rute B')}
          </span>
          <div class="flex items-center gap-1.5">
            <label
              class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-outline-variant bg-sheet-alt px-2 font-sans text-[11px] font-medium text-ink hover:border-ink/40"
            >
              <span class="material-symbols-outlined text-[14px]" aria-hidden="true">upload_file</span>
              <span>.GPX/.FIT</span>
              <input
                type="file"
                accept={WATCH_FILE_ACCEPT}
                onchange={(e) => handleUploadGpx('b', e)}
                class="hidden"
              />
            </label>
            {#if itemB?.source === 'catalog'}
              <button
                type="button"
                onclick={() => openInStudio(itemB)}
                class="inline-flex h-7 items-center gap-1 rounded-md bg-ink px-2 font-sans text-[11px] font-semibold text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950"
              >
                <span class="material-symbols-outlined text-[13px]" aria-hidden="true">route</span>
                <span>Studio</span>
              </button>
            {/if}
          </div>
        </div>

        <select
          aria-label="Select Course B"
          value={customGpxB ? '__custom__' : selectedBKey}
          onchange={(e) => handleSelectB((e.currentTarget as HTMLSelectElement).value)}
          class="w-full rounded-md border border-outline-variant bg-sheet-alt px-2.5 py-1.5 font-sans text-xs font-medium text-ink focus:border-summit-orange focus:outline-none"
        >
          <option value="">{localeStore.t('Select Course B…', 'Pilih Rute B…')}</option>
          {#if customGpxB}
            <option value="__custom__">{customGpxB.title} ({localeStore.t('Uploaded', 'Diunggah')})</option>
          {/if}
          {#each catalogOptions as opt (opt.key)}
            <option value={opt.key}>{opt.label}</option>
          {/each}
        </select>

        {#if itemB}
          <p class="truncate font-mono text-[11px] text-ink-muted">{itemB.subtitle}</p>
        {/if}
      </div>
    </div>

    {#if !itemA && !itemB}
      <!-- Clean Empty State with 1-Tap Preset Matchups -->
      <section class="rounded-md border border-dashed border-outline-variant bg-sheet px-5 py-10 text-center">
        <div class="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant bg-sheet-alt text-trail-emerald">
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">compare_arrows</span>
        </div>
        <h2 class="mt-3 font-sans text-sm font-semibold text-ink">
          {localeStore.t('Pick two races or upload GPX / FIT / TCX files', 'Pilih dua lomba atau unggah file GPX / FIT / TCX')}
        </h2>
        <p class="mx-auto mt-1 max-w-md font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Choose Course A and Course B above to overlay their elevation curves, 1,500m hypoxia exposure, Effort-KM, climb density, and COT tightness.',
            'Pilih Rute A dan Rute B di atas untuk menumpangkan kurva elevasi, paparan hipoksia >1.500m, Effort-KM, kepadatan tanjakan, dan ketatnya COT.',
          )}
        </p>

        {#if presetMatchups.length > 0}
          <div class="mt-5">
            <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              {localeStore.t('Quick Popular Matchups', 'Contoh Perbandingan Cepat')}
            </div>
            <div class="mt-2 flex flex-wrap items-center justify-center gap-2">
              {#each presetMatchups as preset (preset.label)}
                <button
                  type="button"
                  onclick={() => applyPreset(preset.aKey, preset.bKey)}
                  class="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-sheet-alt px-3 py-1.5 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[14px] text-trail-emerald" aria-hidden="true">bolt</span>
                  <span>{preset.label}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </section>
    {:else}
      <!-- Overlaid Elevation Profile Card -->
      <section class="rounded-md border border-outline-variant bg-sheet p-3.5 sm:p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Overlaid Elevation Profiles', 'Tumpukan Profil Elevasi')}
            </h2>
            <p class="font-sans text-[11px] text-ink-muted">
              {localeStore.t(
                'Compare climb shape by normalized progress (%) or absolute distance (km)',
                'Bandingkan bentuk tanjakan berdasarkan progres (%) atau jarak absolut (km)',
              )}
            </p>
          </div>

          <div
            class="inline-grid grid-cols-2 rounded-md border border-outline-variant bg-sheet-alt p-0.5"
            role="group"
            aria-label="X-axis mode"
          >
            <button
              type="button"
              onclick={() => (xMode = 'pct')}
              class="rounded px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors duration-100 {xMode === 'pct'
                ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                : 'text-ink-muted hover:text-ink'}"
            >
              0–100%
            </button>
            <button
              type="button"
              onclick={() => (xMode = 'km')}
              class="rounded px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors duration-100 {xMode === 'km'
                ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                : 'text-ink-muted hover:text-ink'}"
            >
              KM
            </button>
          </div>
        </div>

        <div bind:this={chartEl} class="mt-3 h-[260px] sm:h-[300px] w-full"></div>
      </section>

      <!-- Head-to-Head Telemetry Matrix -->
      <section class="overflow-hidden rounded-md border border-outline-variant bg-sheet">
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-left">
            <thead>
              <tr class="border-b border-outline-variant bg-sheet-alt font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <th class="px-4 py-2.5">{localeStore.t('Metric', 'Metrik')}</th>
                <th class="px-4 py-2.5 text-right text-trail-emerald">{itemA?.title ?? 'Course A'}</th>
                <th class="px-4 py-2.5 text-right text-summit-orange">{itemB?.title ?? 'Course B'}</th>
                <th class="px-4 py-2.5 text-right">{localeStore.t('Delta (B − A)', 'Selisih (B − A)')}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-grid-line font-mono text-xs tabular-nums">
              {#each metricRows as row (row.label)}
                <tr class="hover:bg-sheet-alt/60">
                  <td class="px-4 py-2.5 font-sans font-medium text-ink">{row.label}</td>
                  <td class="px-4 py-2.5 text-right font-semibold text-ink">{row.valA}</td>
                  <td class="px-4 py-2.5 text-right font-semibold text-ink">{row.valB}</td>
                  <td class="px-4 py-2.5 text-right text-ink-muted">{row.delta}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}
  {/if}
</div>
