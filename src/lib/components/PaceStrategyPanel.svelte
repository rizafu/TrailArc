<script lang="ts">
  import type { AltitudeAcclimatization, PaceStrategyResult } from '../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatPace,
  } from '../engine/index.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  interface Props {
    targetTotalSec: number;
    overallCotMin: number | null;
    fatigueDrift: number;
    altitudeAcclimatization: AltitudeAcclimatization;
    flagOffTime: string;
    flagOffUnset?: boolean;
    raceDateISO: string;
    tzLabel: string;
    startTimeISO: string;
    result: PaceStrategyResult | null;
    embedded?: boolean;
    onUpdateOverallCotMin: (cotMin: number | null) => void;
    onUpdateFatigueDrift: (drift: number) => void;
    onUpdateAltitudeAcclimatization: (mode: AltitudeAcclimatization) => void;
    onUpdateFlagOffTime: (hhmm: string) => void;
    onUpdateRaceDate?: (isoDate: string) => void;
  }

  let {
    targetTotalSec,
    overallCotMin,
    fatigueDrift,
    altitudeAcclimatization,
    flagOffTime,
    flagOffUnset = false,
    raceDateISO,
    tzLabel,
    startTimeISO,
    result,
    embedded = false,
    onUpdateOverallCotMin,
    onUpdateFatigueDrift,
    onUpdateAltitudeAcclimatization,
    onUpdateFlagOffTime,
    onUpdateRaceDate,
  }: Props = $props();

  const ALTITUDE_MODES: Array<{ value: AltitudeAcclimatization; label: string; title: string }> = [
    { value: 'lowland', label: 'LOWLAND', title: '100% Bassett (1999) hypoxic slowdown >1,500m' },
    { value: 'acclimatized', label: 'ACCLIM', title: '50% slowdown (2+ weeks acclimatized)' },
    { value: 'off', label: 'OFF', title: 'Grade-only pacing (no altitude adjustment)' },
  ];
</script>

<aside>
  <div
    class="space-y-4 bg-sheet p-4 {embedded
      ? ''
      : 'border-b border-outline-variant lg:rounded-lg lg:border'}"
  >
    <!-- Race Date, Flag-Off & Overall COT -->
    <div class="space-y-2.5 border-b border-grid-line pb-4">
      <div class="grid grid-cols-2 gap-2">
        <label class="rounded-md border border-grid-line bg-sheet-alt px-2.5 py-2">
          <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {localeStore.t('Race Date', 'Tanggal Lomba')}
          </span>
          <input
            type="date"
            value={raceDateISO}
            oninput={(e) => onUpdateRaceDate?.((e.currentTarget as HTMLInputElement).value)}
            class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
          />
        </label>

        <label
          class="rounded-md border px-2.5 py-2 {flagOffUnset
            ? 'border-summit-orange bg-status-caution-bg/50'
            : 'border-grid-line bg-sheet-alt'}"
        >
          <span class="flex items-center justify-between gap-1 font-sans text-[10px] font-semibold uppercase tracking-wider {flagOffUnset ? 'text-status-caution' : 'text-ink-muted'}">
            <span>Flag-Off ({tzLabel})</span>
            {#if flagOffUnset}
              <span
                class="rounded-sm border border-summit-orange/50 bg-sheet px-1 py-0.25 font-mono text-[8.5px] font-bold text-summit-orange"
                title={localeStore.t('Official flag-off time not in catalog yet — set your wave start time', 'Waktu flag-off resmi belum tersedia di katalog — atur jam mulai Anda')}
              >
                {localeStore.t('SET START', 'ATUR MULAI')}
              </span>
            {/if}
          </span>
          <input
            type="time"
            value={flagOffTime}
            oninput={(e) => onUpdateFlagOffTime((e.currentTarget as HTMLInputElement).value)}
            class="mt-1 w-full rounded-md border bg-sheet px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none {flagOffUnset
              ? 'border-summit-orange'
              : 'border-outline-variant'}"
          />
        </label>
      </div>

      <!-- Overall Race COT (Finish Cut-Off) -->
      <div class="rounded-md border border-grid-line bg-sheet-alt px-3 py-2">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="font-sans text-xs font-semibold text-ink-muted">{localeStore.t('Overall COT', 'COT Total')}</span>
            {#if overallCotMin !== null}
              <span class="ml-1.5 font-mono text-[11px] tabular-nums text-ink-muted">
                ({formatClockTime(startTimeISO, overallCotMin * 60)})
              </span>
            {/if}
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              min="0"
              max="96"
              placeholder="—"
              value={overallCotMin !== null ? Math.floor(overallCotMin / 60) : ''}
              onchange={(e) => {
                const raw = (e.currentTarget as HTMLInputElement).value;
                if (raw === '') {
                  onUpdateOverallCotMin(null);
                  return;
                }
                const h = Math.max(0, Math.min(96, Math.floor(Number(raw) || 0)));
                const m = overallCotMin !== null ? Math.round(overallCotMin % 60) : 0;
                onUpdateOverallCotMin(h * 60 + m > 0 ? h * 60 + m : null);
              }}
              aria-label="Overall COT hours"
              class="w-14 rounded-md border border-outline-variant bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
            />
            <span class="font-mono text-xs text-ink-muted">{localeStore.t('h', 'j')}</span>
            <input
              type="number"
              min="0"
              max="59"
              placeholder="00"
              value={overallCotMin !== null ? Math.round(overallCotMin % 60) : ''}
              onchange={(e) => {
                const m = Math.max(
                  0,
                  Math.min(59, Math.floor(Number((e.currentTarget as HTMLInputElement).value) || 0)),
                );
                const h =
                  overallCotMin !== null
                    ? Math.floor(overallCotMin / 60)
                    : Math.ceil(targetTotalSec / 3600);
                onUpdateOverallCotMin(h * 60 + m > 0 ? h * 60 + m : null);
              }}
              aria-label="Overall COT minutes"
              class="w-14 rounded-md border border-outline-variant bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
            />
            <span class="font-mono text-xs text-ink-muted">m</span>
            {#if overallCotMin !== null}
              <button
                type="button"
                onclick={() => onUpdateOverallCotMin(null)}
                aria-label={localeStore.t('Clear overall COT', 'Hapus COT total')}
                title={localeStore.t('Clear overall COT', 'Hapus COT total')}
                class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-danger-red hover:text-danger-red transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
              </button>
            {/if}
          </div>
        </div>
      </div>
    </div>

    <!-- Fatigue Drift / Split Strategy -->
    <div class="border-b border-grid-line pb-4">
      <div class="flex items-baseline justify-between">
        <label
          for="fatigue-slider"
          class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
        >
          {localeStore.t('Fatigue Drift (Split Strategy)', 'Faktor Kelelahan (Strategi Split)')}
        </label>
        <span class="font-mono text-xs font-semibold tabular-nums text-ink">
          {fatigueDrift > 0
            ? `+${Math.round(fatigueDrift * 100)}%`
            : `${Math.round(fatigueDrift * 100)}%`}
        </span>
      </div>

      <input
        id="fatigue-slider"
        type="range"
        min={-0.15}
        max={0.35}
        step={0.01}
        value={fatigueDrift}
        oninput={(e) => onUpdateFatigueDrift(Number((e.currentTarget as HTMLInputElement).value))}
        class="ta-slider mt-2 w-full"
      />

      <div class="mt-2.5 grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1">
        {#each [
          { label: 'NEG −5%', val: -0.05 },
          { label: localeStore.t('EVEN 0%', 'RATA 0%'), val: 0 },
          { label: 'ULTRA +10%', val: 0.1 },
        ] as preset (preset.val)}
          <button
            type="button"
            onclick={() => onUpdateFatigueDrift(preset.val)}
            class="rounded px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {Math.abs(fatigueDrift - preset.val) < 0.005
              ? 'bg-trail-emerald text-white'
              : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
          >
            {preset.label}
          </button>
        {/each}
      </div>
    </div>

    <!-- Altitude Hypoxia Model (> 1,500 m, Bassett 1999) -->
    <div class="border-b border-grid-line pb-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Altitude (>1,500 m)', 'Ketinggian (>1.500 m)')}
        </span>
        {#if result && result.feasible && result.highAltitudePct > 0}
          <span
            class="inline-flex items-center gap-1 rounded-sm border border-summit-orange/40 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-summit-orange"
            title={localeStore.t('Portion of route above 1,500m and hypoxic split shift (Bassett 1999)', 'Porsi rute di atas 1.500m dan penalti ketinggian (Bassett 1999)')}
          >
            &gt;1,500m: {Math.round(result.highAltitudePct)}%
            {#if result.altitudePenaltySec >= 60}
              · +{formatDuration(result.altitudePenaltySec, { compact: true })} ALT
            {:else if altitudeAcclimatization === 'off'}
              · OFF
            {/if}
          </span>
        {/if}
      </div>

      <div
        class="mt-2 grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
        role="radiogroup"
        aria-label={localeStore.t('Altitude slowdown mode', 'Mode pelambatan ketinggian')}
      >
        {#each ALTITUDE_MODES as mode (mode.value)}
          <button
            type="button"
            role="radio"
            aria-checked={altitudeAcclimatization === mode.value}
            title={mode.title}
            onclick={() => onUpdateAltitudeAcclimatization(mode.value)}
            class="rounded px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {altitudeAcclimatization === mode.value
              ? 'bg-trail-emerald text-white'
              : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
          >
            {mode.value === 'lowland'
              ? localeStore.t('LOWLAND', 'RENDAH')
              : mode.value === 'acclimatized'
                ? localeStore.t('ACCLIM', 'AKLIM')
                : localeStore.t('OFF', 'MATI')}
          </button>
        {/each}
      </div>
    </div>

    <!-- Derived Split Summary Wells (unified hairline strip) -->
    <div class="grid grid-cols-2 divide-x divide-y divide-grid-line overflow-hidden rounded-md border border-outline-variant bg-sheet-alt sm:grid-cols-4 sm:divide-y-0">
      <div class="p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Moving Time', 'Waktu Gerak')}
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatDuration(result?.totalMovingSec, { compact: true })}
        </div>
      </div>
      <div class="p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Finish Clock', 'Jam Finis')}
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatClockTime(startTimeISO, result?.projectedTotalSec)}
        </div>
      </div>
      <div class="p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Total Rest', 'Total Istirahat')}
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatDuration(result?.totalRestSec, { compact: true })}
        </div>
      </div>
      <div class="p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Avg Overall', 'Rata-Rata Pace')}
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatPace(result?.avgOverallPaceSecPerKm)}
        </div>
      </div>
    </div>

    <!-- Infeasibility / Missed COT Alert -->
    {#if result && !result.feasible}
      <div
        role="alert"
        class="rounded-md border border-danger-red/40 bg-status-danger-bg px-3 py-2.5 font-sans text-xs text-danger-red"
      >
        <div class="font-semibold uppercase tracking-wider">{localeStore.t('Infeasible Strategy', 'Strategi Tidak Memungkinkan')}</div>
        <div class="mt-0.5">{result.warnings[0]}</div>
      </div>
    {:else if result && result.worstCotStatus === 'missed'}
      <div
        role="alert"
        class="rounded-md border border-danger-red/40 bg-status-danger-bg px-3 py-2.5 font-sans text-xs text-danger-red"
      >
        <div class="font-semibold uppercase tracking-wider">
          {localeStore.t('Missed Cut-Off', 'Melewati Batas COT')} ({formatCotMargin(result.worstCotMarginSec)})
        </div>
        <div class="mt-0.5">
          {localeStore.t(
            'Lower Target Finish Time, trim aid-station rest, or adjust fatigue drift to clear all COTs.',
            'Percepat target waktu finis, kurangi waktu istirahat di CP, atau sesuaikan faktor kelelahan agar lolos semua COT.',
          )}
        </div>
      </div>
    {:else if result && result.worstCotStatus === 'tight'}
      <div
        class="rounded-md border border-summit-orange/40 bg-status-caution-bg px-3 py-2.5 font-sans text-xs text-status-caution"
      >
        <div class="font-semibold uppercase tracking-wider">
          {localeStore.t('Tight COT Margin', 'Margin COT Ketat')} ({formatCotMargin(result.worstCotMarginSec)})
        </div>
        <div class="mt-0.5">
          {localeStore.t(
            'Buffer is under 20 minutes at your tightest checkpoint.',
            'Sisa margin di bawah 20 menit pada checkpoint paling ketat Anda.',
          )}
        </div>
      </div>
    {/if}
  </div>
</aside>
