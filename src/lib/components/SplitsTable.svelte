<script lang="ts">
  import type {
    CotStatus,
    PaceStrategyResult,
    ResampledPoint,
  } from '../types/domain.ts';
  import {
    computeFixedIntervalSplits,
    computeLegDaylightTransitions,
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatGrade,
    formatMetric,
    formatPace,
    interpolatePointAtKm,
    type LegWeatherBadge,
  } from '../engine/index.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  interface Props {
    result: PaceStrategyResult | null;
    points?: ResampledPoint[];
    legWeather?: LegWeatherBadge[];
    startTimeISO: string;
    isParsing: boolean;
    summitLegIndex?: number | null;
    selectedLegIndex?: number | null;
    onSelectLeg?: (legIndex: number, km: number) => void;
    onUpdateRest: (waypointId: string, restMinutes: number) => void;
    onBulkUpdateRest?: (restMinutes: number) => void;
    onAddCheckpoint: () => void;
    onEditCheckpoint: (waypointId: string, focusCot?: boolean) => void;
    onEditFinishCot: () => void;
    onHoverKm: (km: number | null) => void;
    onExportLockScreen?: () => void;
    onPrintRoadbook?: () => void;
  }

  let {
    result,
    points = [],
    legWeather = [],
    startTimeISO,
    isParsing,
    summitLegIndex = null,
    selectedLegIndex = null,
    onSelectLeg,
    onUpdateRest,
    onBulkUpdateRest,
    onAddCheckpoint,
    onEditCheckpoint,
    onEditFinishCot,
    onHoverKm,
    onExportLockScreen,
    onPrintRoadbook,
  }: Props = $props();

  let splitMode = $state<'checkpoints' | '5km'>('checkpoints');
  let bulkRestOpen = $state(false);

  const daylightByLeg = $derived.by(() => {
    if (!result?.feasible) return new Map<number, ('sunrise' | 'sunset')[]>();
    return computeLegDaylightTransitions(startTimeISO, result.legs);
  });

  const weatherByLeg = $derived.by(() => {
    const map = new Map<number, LegWeatherBadge>();
    for (const item of legWeather) {
      map.set(item.legIndex, item);
    }
    return map;
  });

  const fixed5kSplits = $derived.by(() => {
    if (!result?.feasible || result.intervals.length === 0) return [];
    return computeFixedIntervalSplits(result.intervals, points, 5);
  });

  const max5kSplitSec = $derived.by(() => {
    if (fixed5kSplits.length === 0) return 1;
    return Math.max(1, ...fixed5kSplits.map((s) => s.splitSec));
  });

  const hasEditableRestWaypoints = $derived.by(() => {
    if (!result?.feasible) return false;
    return result.legs.some(
      (leg, idx) => Boolean(leg.waypointId) && idx < result.legs.length - 1,
    );
  });

  function cotTextClass(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'text-trail-emerald';
      case 'tight':
        return 'text-summit-orange';
      case 'missed':
        return 'text-danger-red';
      default:
        return 'text-ink-muted';
    }
  }

  function shortCpName(name: string): string {
    return name.replace(/\s*\(KM\s*[\d.]+\)/i, '').trim();
  }

  function elevationAtKm(km: number): number | null {
    if (points.length === 0) return null;
    const sample = interpolatePointAtKm(points, km);
    return sample?.ele !== null && sample?.ele !== undefined && Number.isFinite(sample.ele)
      ? Math.round(sample.ele)
      : null;
  }

  function splitBarColor(grade: number): string {
    if (grade >= 0.12) return '#DC2626';
    if (grade >= 0.04) return '#F97316';
    if (grade <= -0.1) return '#0284C7';
    if (grade <= -0.04) return '#38BDF8';
    return '#94A3B8';
  }
</script>

<section
  class="flex w-full flex-col bg-sheet lg:h-full lg:max-h-[790px] lg:overflow-hidden lg:rounded-lg lg:border lg:border-outline-variant"
>
  <!-- Desktop Roadbook Header (mobile uses parent accordion + compact mode strip) -->
  <div
    class="hidden lg:flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-3.5 py-2.5 shrink-0"
  >
    <div class="flex items-center gap-2 min-w-0">
      <h2 class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('CHECKPOINT ROADBOOK', 'JADWAL CHECKPOINT')}
      </h2>
      {#if result && result.feasible}
        <span class="font-mono text-[11px] tabular-nums text-ink-muted">
          {splitMode === 'checkpoints'
            ? `${result.legs.length} ${localeStore.t(result.legs.length === 1 ? 'leg' : 'legs', 'etape')}`
            : `${fixed5kSplits.length} ${localeStore.t('splits', 'split')}`}
        </span>
      {/if}
    </div>

    <div class="flex items-center gap-1.5 shrink-0">
      <div
        class="inline-flex divide-x divide-outline-variant overflow-hidden rounded-md border border-outline-variant bg-sheet"
        role="tablist"
        aria-label={localeStore.t('Splits view mode', 'Mode tampilan split')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={splitMode === 'checkpoints'}
          onclick={() => (splitMode = 'checkpoints')}
          class="px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {splitMode === 'checkpoints'
            ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'text-ink-muted hover:text-ink'}"
        >
          CPs
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={splitMode === '5km'}
          onclick={() => (splitMode = '5km')}
          class="px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {splitMode === '5km'
            ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'text-ink-muted hover:text-ink'}"
        >
          5 km
        </button>
      </div>

      {#if splitMode === 'checkpoints'}
        <button
          type="button"
          onclick={onAddCheckpoint}
          class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:border-trail-emerald hover:bg-trail-emerald hover:text-white transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[14px]" aria-hidden="true">add</span>
          <span>{localeStore.t('Add CP', 'Tambah CP')}</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- Sub-toolbar: Mobile CPs|5km toggle + Bulk Rest Shortcut -->
  {#if result && result.feasible}
    <div
      class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet px-2.5 py-1.5 lg:px-3 shrink-0"
    >
      <!-- Mobile-only CPs | 5 km switcher -->
      <div
        class="lg:hidden inline-flex divide-x divide-outline-variant overflow-hidden rounded-md border border-outline-variant bg-sheet"
        role="tablist"
        aria-label={localeStore.t('Splits view mode', 'Mode tampilan split')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={splitMode === 'checkpoints'}
          onclick={() => (splitMode = 'checkpoints')}
          class="px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider {splitMode === 'checkpoints'
            ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'text-ink-muted'}"
        >
          CPs ({result.legs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={splitMode === '5km'}
          onclick={() => (splitMode = '5km')}
          class="px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider {splitMode === '5km'
            ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'text-ink-muted'}"
        >
          {localeStore.t('Every 5 km', 'Tiap 5 km')}
        </button>
      </div>

      {#if splitMode === 'checkpoints'}
        <div class="flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-ink-muted">
          <span>{localeStore.t('TOTAL REST', 'TOTAL ISTIRAHAT')} <strong class="text-ink">{formatDuration(result.totalRestSec, { compact: true })}</strong></span>
        </div>

        {#if onBulkUpdateRest && hasEditableRestWaypoints}
          <div class="flex items-center gap-1">
            {#if bulkRestOpen}
              {#each [0, 3, 5, 10] as mins (mins)}
                <button
                  type="button"
                  onclick={() => {
                    onBulkUpdateRest(mins);
                    bulkRestOpen = false;
                  }}
                  class="rounded-md border border-outline-variant bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink hover:border-trail-emerald hover:bg-trail-emerald hover:text-white transition-colors duration-100"
                  title={mins === 0 ? localeStore.t('Reset all checkpoint rests to 0 min', 'Reset semua istirahat CP ke 0 mnt') : localeStore.t(`Set all checkpoints to ${mins} min rest`, `Atur semua CP istirahat ${mins} mnt`)}
                >
                  {mins === 0 ? '0m' : `${mins}m`}
                </button>
              {/each}
              <button
                type="button"
                onclick={() => (bulkRestOpen = false)}
                aria-label={localeStore.t('Close bulk rest menu', 'Tutup menu istirahat massal')}
                class="rounded-md px-1 text-ink-muted hover:text-ink"
              >
                <span class="material-symbols-outlined text-[13px]" aria-hidden="true">close</span>
              </button>
            {:else}
              <button
                type="button"
                onclick={() => (bulkRestOpen = true)}
                class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
                title={localeStore.t('Apply same rest time to all checkpoints or reset all to 0', 'Terapkan waktu istirahat yang sama ke semua CP')}
              >
                <span class="material-symbols-outlined text-[12px]" aria-hidden="true">timer</span>
                <span>{localeStore.t('All Rest', 'Semua Istirahat')}</span>
              </button>
            {/if}
          </div>
        {/if}
      {:else}
        <div class="font-mono text-[10px] tabular-nums text-ink-muted">
          {localeStore.t('Moving splits every 5 km · color-coded by net grade', 'Split gerak tiap 5 km · warna berdasarkan gradien')}
        </div>
      {/if}
    </div>
  {/if}

  {#if splitMode === 'checkpoints'}
    <!-- Sticky 5-Column Header: CP | KM | ETA | REST | COT MARGIN -->
    <div
      class="sticky top-14 z-10 grid grid-cols-[minmax(0,1fr)_40px_44px_38px_56px] sm:grid-cols-[minmax(0,1fr)_48px_52px_46px_74px] items-center gap-1.5 border-b border-outline-variant bg-sheet-alt px-2.5 py-2 font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:static lg:px-3"
    >
      <div>CP</div>
      <div class="text-right">KM</div>
      <div class="text-right">ETA</div>
      <div class="text-right">{localeStore.t('REST', 'IST')}</div>
      <div class="text-right">
        <span class="lg:hidden">COT</span>
        <span class="hidden lg:inline">{localeStore.t('COT MARGIN', 'MARGIN COT')}</span>
      </div>
    </div>

    <!-- Scrollable Dashed Checkpoint Rows -->
    <div class="flex-1 lg:overflow-y-auto">
      {#if result && result.feasible}
        <div class="divide-y divide-dashed divide-ink/20">
          {#each result.legs as leg (leg.index)}
            {@const isFinishRow = leg.index === result.legs.length - 1}
            {@const isSummit = summitLegIndex !== null && leg.index === summitLegIndex}
            {@const isSelected = selectedLegIndex !== null && leg.index === selectedLegIndex}
            {@const daylightEvents = daylightByLeg.get(leg.index) ?? []}
            {@const legWx = weatherByLeg.get(leg.index) ?? null}
            {@const cpEle = elevationAtKm(leg.toKm)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              onclick={() => onSelectLeg?.(leg.index, leg.toKm)}
              onmouseenter={() => onHoverKm(leg.toKm)}
              onmouseleave={() => onHoverKm(null)}
              class="grid grid-cols-[minmax(0,1fr)_40px_44px_38px_56px] sm:grid-cols-[minmax(0,1fr)_48px_52px_46px_74px] items-center gap-1.5 px-2.5 py-2.5 lg:px-3 transition-colors duration-100 cursor-pointer {isSummit
                ? 'border-l-[3px] border-l-summit-orange bg-summit-orange/5 pl-[7px] lg:pl-[9px]'
                : isSelected
                  ? 'bg-sheet-alt'
                  : 'hover:bg-sheet-alt/70'}"
            >
              <!-- CP Name + compact sub-telemetry + daylight/weather cues -->
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span
                    class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[9px] font-semibold text-white {isFinishRow
                      ? 'bg-ink dark:bg-white dark:text-slate-950'
                      : isSummit
                        ? 'bg-summit-orange'
                        : 'bg-summit-orange/85'}"
                  >
                    {isFinishRow ? 'F' : leg.index + 1}
                  </span>
                  <button
                    type="button"
                    onclick={(e) => {
                      e.stopPropagation();
                      if (leg.waypointId) onEditCheckpoint(leg.waypointId, false);
                      else onEditFinishCot();
                    }}
                    class="truncate text-left font-sans text-xs font-semibold text-ink hover:text-trail-emerald"
                    title={`${leg.toName} · ${localeStore.t('Click to edit', 'Klik untuk edit')}`}
                  >
                    {shortCpName(leg.toName)}
                  </button>

                  {#each daylightEvents as ev, eIdx (`${ev}-${eIdx}`)}
                    <span
                      title={ev === 'sunrise'
                        ? localeStore.t('Sunrise on this leg (~05:45) — stow headlamp', 'Matahari terbit di etape ini (~05:45) — simpan headlamp')
                        : localeStore.t('Sunset on this leg (~18:15) — headlamp required', 'Matahari terbenam di etape ini (~18:15) — siapkan headlamp')}
                      class="inline-flex shrink-0 items-center gap-0.5 rounded-[2px] border px-1 py-0.5 font-mono text-[9px] font-semibold uppercase leading-none {ev === 'sunrise'
                        ? 'border-summit-orange/50 bg-status-caution-bg text-summit-orange'
                        : 'border-indigo-400/50 bg-indigo-950/15 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300'}"
                    >
                      <span class="material-symbols-outlined text-[11px]" aria-hidden="true">
                        {ev === 'sunrise' ? 'wb_twilight' : 'bedtime'}
                      </span>
                    </span>
                  {/each}

                  {#if legWx && legWx.temperatureC !== null}
                    <span
                      title={`${legWx.condition} · ${legWx.temperatureC}°C${legWx.precipitationProbPct !== null ? ` · ${localeStore.t('Rain', 'Hujan')} ${legWx.precipitationProbPct}%` : ''}`}
                      class="hidden sm:inline-flex shrink-0 items-center gap-0.5 rounded-[2px] border border-ink/20 bg-sheet-alt px-1 py-0.5 font-mono text-[9px] tabular-nums text-ink-muted leading-none"
                    >
                      <span class="material-symbols-outlined text-[11px] text-trail-emerald" aria-hidden="true">
                        {legWx.icon}
                      </span>
                      <span>{Math.round(legWx.temperatureC)}°</span>
                    </span>
                  {/if}
                </div>

                <div class="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 font-mono text-[10px] tabular-nums text-ink-muted pl-5 min-w-0">
                  <span>+{formatMetric(leg.distKm, 1)}k</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDuration(leg.movingSec, { compact: true })}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatElevation(leg.gainM, { signed: true, unit: false })}/{leg.lossM > 0 ? `−${Math.round(leg.lossM)}` : '0'}m
                  </span>
                  <span aria-hidden="true">·</span>
                  <span class="font-semibold text-ink">{formatPace(leg.avgPaceSecPerKm, false)}/k</span>
                  {#if cpEle !== null}
                    <span aria-hidden="true">·</span>
                    <span>{cpEle.toLocaleString('en-US')}m</span>
                  {/if}
                  {#if isSummit}
                    <span class="shrink-0 font-semibold uppercase text-summit-orange">· {localeStore.t('PEAK', 'PUNCAK')}</span>
                  {/if}
                </div>
              </div>

              <!-- KM -->
              <div class="text-right font-mono text-[11px] sm:text-xs font-medium tabular-nums text-ink">
                {formatMetric(leg.toKm, 1)}
              </div>

              <!-- ETA -->
              <div class="text-right font-mono text-[11px] sm:text-xs font-semibold tabular-nums text-ink">
                {formatClockTime(startTimeISO, leg.arrivalSec)}
              </div>

              <!-- REST -->
              <div class="text-right font-mono text-[11px] sm:text-xs tabular-nums text-ink-muted">
                {#if leg.waypointId && !isFinishRow}
                  <input
                    type="number"
                    inputmode="numeric"
                    min="0"
                    max="180"
                    step="1"
                    value={Math.round(leg.restSec / 60)}
                    onclick={(e) => e.stopPropagation()}
                    oninput={(e) =>
                      onUpdateRest(
                        leg.waypointId!,
                        Number((e.currentTarget as HTMLInputElement).value),
                      )}
                    aria-label={`Rest minutes at ${leg.toName}`}
                    class="w-9 sm:w-11 rounded-md border border-outline-variant bg-sheet px-1 py-0.5 text-center font-mono text-[11px] sm:text-xs tabular-nums text-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:border-trail-emerald focus:outline-none"
                  />
                {:else}
                  <span>—</span>
                {/if}
              </div>

              <!-- COT MARGIN -->
              <div class="text-right">
                {#if leg.cotStatus !== 'none' && leg.cotSec !== null}
                  <button
                    type="button"
                    onclick={(e) => {
                      e.stopPropagation();
                      if (leg.waypointId) onEditCheckpoint(leg.waypointId, true);
                      else onEditFinishCot();
                    }}
                    title={`Cut-off ${formatClockTime(startTimeISO, leg.cotSec)} · ${localeStore.t('Click to edit', 'Klik untuk edit')}`}
                    class="font-mono text-[11px] sm:text-xs font-semibold tabular-nums hover:underline {cotTextClass(leg.cotStatus)}"
                  >
                    {formatCotMargin(leg.cotMarginSec)}
                  </button>
                {:else}
                  <button
                    type="button"
                    onclick={(e) => {
                      e.stopPropagation();
                      if (leg.waypointId) onEditCheckpoint(leg.waypointId, true);
                      else onEditFinishCot();
                    }}
                    class="rounded-md border border-dashed border-outline-variant px-1.5 py-0.5 font-mono text-[10px] text-ink-muted hover:border-ink/40 hover:text-ink"
                  >
                    +COT
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>

        <!-- Mobile-only inline + Add Checkpoint strip at bottom of split sheet -->
        <div class="lg:hidden border-t border-dashed border-grid-line px-2.5 py-2.5">
          <button
            type="button"
            onclick={onAddCheckpoint}
            class="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-outline-variant py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted hover:border-ink/40 hover:text-ink"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">add_location_alt</span>
            <span>{localeStore.t('Add Checkpoint', 'Tambah Checkpoint')}</span>
          </button>
        </div>
      {:else}
        <div class="px-4 py-10 text-center font-sans text-xs text-ink-muted">
          {#if isParsing}
            {localeStore.t('Preprocessing GPX track in Web Worker…', 'Memproses rute GPX di Web Worker…')}
          {:else if result && !result.feasible}
            {result.warnings[0] ?? localeStore.t('Target finish time is not feasible with current rest stops.', 'Target waktu finis tidak memungkinkan dengan durasi istirahat saat ini.')}
          {:else}
            {localeStore.t('Select an official race course or upload a .gpx file to compute pace splits.', 'Pilih rute lomba resmi atau unggah file .gpx untuk menghitung split pace.')}
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <!-- Fixed 5 km Horizontal Split Bars View -->
    <div
      class="sticky top-14 z-10 grid grid-cols-[44px_minmax(0,1fr)_42px_54px_56px] items-center gap-2 border-b border-outline-variant bg-sheet-alt px-2.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted lg:static lg:px-3"
    >
      <div>KM</div>
      <div>{localeStore.t('GRADE / EFFORT', 'GRADIEN / EFFORT')}</div>
      <div class="text-right">GRD</div>
      <div class="text-right">SPLIT</div>
      <div class="text-right">{localeStore.t('ELAPSED', 'DURASI')}</div>
    </div>

    <div class="flex-1 lg:overflow-y-auto">
      {#if result && result.feasible && fixed5kSplits.length > 0}
        <div class="divide-y divide-dashed divide-grid-line">
          {#each fixed5kSplits as split (split.index)}
            {@const barPct = Math.max(8, Math.round((split.splitSec / max5kSplitSec) * 100))}
            <div
              role="group"
              onmouseenter={() => onHoverKm((split.fromKm + split.toKm) / 2)}
              onmouseleave={() => onHoverKm(null)}
              class="grid grid-cols-[44px_minmax(0,1fr)_42px_54px_56px] items-center gap-2 px-2.5 py-2 hover:bg-sheet-alt/70 lg:px-3 transition-colors duration-100"
            >
              <div class="font-mono text-xs font-semibold tabular-nums text-ink">
                {split.toKm % 1 === 0 ? split.toKm.toFixed(0) : split.toKm.toFixed(1)}
              </div>

              <div class="min-w-0">
                <div class="h-2.5 w-full overflow-hidden rounded-sm bg-sheet-alt border border-grid-line">
                  <div
                    class="h-full rounded-[1px]"
                    style={`width: ${barPct}%; background-color: ${splitBarColor(split.avgGrade)};`}
                    title={`KM ${split.fromKm}–${split.toKm}: +${split.gainM}m / -${split.lossM}m · ${formatPace(split.avgPaceSecPerKm)}`}
                  ></div>
                </div>
                <div class="mt-0.5 flex items-center justify-between font-mono text-[9px] tabular-nums text-ink-muted">
                  <span>+{split.gainM}/−{split.lossM}m</span>
                  <span>{formatPace(split.avgPaceSecPerKm, false)}/k</span>
                </div>
              </div>

              <div class="text-right font-mono text-[11px] tabular-nums text-ink-muted">
                {formatGrade(split.avgGrade, 0)}
              </div>

              <div class="text-right font-mono text-xs font-semibold tabular-nums text-ink">
                {formatDuration(split.splitSec, { compact: true })}
              </div>

              <div class="text-right font-mono text-[11px] tabular-nums text-ink-muted">
                {formatDuration(split.cumElapsedSec, { compact: true })}
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="px-4 py-10 text-center font-sans text-xs text-ink-muted">
          {localeStore.t('Load a GPX route to view 5 km splits.', 'Muat rute GPX untuk melihat split tiap 5 km.')}
        </div>
      {/if}
    </div>
  {/if}

  <!-- Desktop Bottom Export Footer Bar -->
  <div
    class="hidden lg:grid shrink-0 grid-cols-2 gap-2 border-t border-grid-line bg-sheet-alt p-3"
  >
    <button
      type="button"
      disabled={!result || !result.feasible}
      onclick={() => onExportLockScreen?.()}
      class="inline-flex items-center justify-center gap-1.5 rounded-md bg-ink px-2.5 py-2 font-sans text-[11px] font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald disabled:opacity-45 dark:bg-white dark:text-slate-950 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">smartphone</span>
      <span>{localeStore.t('EXPORT LOCK-SCREEN PNG', 'EKSPOR LOCK-SCREEN PNG')}</span>
    </button>

    <button
      type="button"
      disabled={!result || !result.feasible}
      onclick={() => onPrintRoadbook?.()}
      class="inline-flex items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:border-ink/40 disabled:opacity-45 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">print</span>
      <span>{localeStore.t('PRINT ROADBOOK', 'CETAK ROADBOOK')}</span>
    </button>
  </div>
</section>
