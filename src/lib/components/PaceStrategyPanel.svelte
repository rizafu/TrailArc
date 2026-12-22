<script lang="ts">
  import type { AltitudeAcclimatization, PaceStrategyResult } from '../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatPace,
  } from '../engine/index.ts';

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
      : 'border-b border-ink lg:rounded-[2px] lg:border'}"
  >
    <!-- Race Date, Flag-Off & Overall COT -->
    <div class="space-y-2.5 border-b border-dashed border-ink/25 pb-4">
      <div class="grid grid-cols-2 gap-2">
        <label class="rounded-[2px] border border-grid-line bg-sheet-alt px-2.5 py-2">
          <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Race Date
          </span>
          <input
            type="date"
            value={raceDateISO}
            oninput={(e) => onUpdateRaceDate?.((e.currentTarget as HTMLInputElement).value)}
            class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
          />
        </label>

        <label
          class="rounded-[2px] border px-2.5 py-2 {flagOffUnset
            ? 'border-summit-orange bg-status-caution-bg/50'
            : 'border-grid-line bg-sheet-alt'}"
        >
          <span class="flex items-center justify-between gap-1 font-sans text-[10px] font-semibold uppercase tracking-wider {flagOffUnset ? 'text-status-caution' : 'text-ink-muted'}">
            <span>Flag-Off ({tzLabel})</span>
            {#if flagOffUnset}
              <span
                class="rounded-[2px] border border-summit-orange/60 bg-sheet px-1 py-0.25 font-mono text-[8.5px] font-bold text-summit-orange"
                title="Official flag-off time not in catalog yet — set your wave start time"
              >
                SET START
              </span>
            {/if}
          </span>
          <input
            type="time"
            value={flagOffTime}
            oninput={(e) => onUpdateFlagOffTime((e.currentTarget as HTMLInputElement).value)}
            class="mt-1 w-full rounded-[2px] border bg-sheet px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none {flagOffUnset
              ? 'border-summit-orange'
              : 'border-ink/40'}"
          />
        </label>
      </div>

      <!-- Overall Race COT (Finish Cut-Off) -->
      <div class="rounded-[2px] border border-grid-line bg-sheet-alt px-3 py-2">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="font-sans text-xs font-semibold text-ink-muted">Overall COT</span>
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
              class="w-14 rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
            />
            <span class="font-mono text-xs text-ink-muted">h</span>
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
              class="w-14 rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
            />
            <span class="font-mono text-xs text-ink-muted">m</span>
            {#if overallCotMin !== null}
              <button
                type="button"
                onclick={() => onUpdateOverallCotMin(null)}
                aria-label="Clear overall COT"
                title="Clear overall COT"
                class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-ink/30 bg-sheet text-ink-muted hover:border-danger-red hover:text-danger-red transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
              </button>
            {/if}
          </div>
        </div>
      </div>
    </div>

    <!-- Fatigue Drift / Split Strategy -->
    <div class="border-b border-dashed border-ink/25 pb-4">
      <div class="flex items-baseline justify-between">
        <label
          for="fatigue-slider"
          class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
        >
          Fatigue Drift (Split Strategy)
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

      <div class="mt-2.5 grid grid-cols-3 divide-x divide-ink/35 rounded-[2px] border border-ink bg-sheet-alt">
        {#each [
          { label: 'NEG −5%', val: -0.05 },
          { label: 'EVEN 0%', val: 0 },
          { label: 'ULTRA +10%', val: 0.1 },
        ] as preset (preset.label)}
          <button
            type="button"
            onclick={() => onUpdateFatigueDrift(preset.val)}
            class="px-2 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {Math.abs(fatigueDrift - preset.val) < 0.005
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink-muted hover:text-ink'}"
          >
            {preset.label}
          </button>
        {/each}
      </div>
    </div>

    <!-- Altitude Hypoxia Model (> 1,500 m, Bassett 1999) -->
    <div class="border-b border-dashed border-ink/25 pb-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Altitude (&gt;1,500 m)
        </span>
        {#if result && result.feasible && result.highAltitudePct > 0}
          <span
            class="inline-flex items-center gap-1 rounded-[2px] border border-summit-orange/50 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-summit-orange"
            title="Portion of route above 1,500m and hypoxic split shift (Bassett 1999)"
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
        class="mt-2 grid grid-cols-3 divide-x divide-ink/35 rounded-[2px] border border-ink bg-sheet-alt"
        role="radiogroup"
        aria-label="Altitude slowdown mode"
      >
        {#each ALTITUDE_MODES as mode (mode.value)}
          <button
            type="button"
            role="radio"
            aria-checked={altitudeAcclimatization === mode.value}
            title={mode.title}
            onclick={() => onUpdateAltitudeAcclimatization(mode.value)}
            class="px-2 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {altitudeAcclimatization === mode.value
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink-muted hover:text-ink'}"
          >
            {mode.label}
          </button>
        {/each}
      </div>
    </div>

    <!-- Derived Split Summary Wells -->
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Moving Time
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatDuration(result?.totalMovingSec, { compact: true })}
        </div>
      </div>
      <div class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Finish Clock
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatClockTime(startTimeISO, result?.projectedTotalSec)}
        </div>
      </div>
      <div class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Total Rest
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatDuration(result?.totalRestSec, { compact: true })}
        </div>
      </div>
      <div class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Avg Overall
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
        class="rounded-[2px] border border-danger-red bg-status-danger-bg px-3 py-2.5 font-sans text-xs text-danger-red"
      >
        <div class="font-semibold uppercase tracking-wider">Infeasible Strategy</div>
        <div class="mt-0.5">{result.warnings[0]}</div>
      </div>
    {:else if result && result.worstCotStatus === 'missed'}
      <div
        role="alert"
        class="rounded-[2px] border border-danger-red bg-status-danger-bg px-3 py-2.5 font-sans text-xs text-danger-red"
      >
        <div class="font-semibold uppercase tracking-wider">
          Missed Cut-Off ({formatCotMargin(result.worstCotMarginSec)})
        </div>
        <div class="mt-0.5">
          Lower Target Finish Time, trim aid-station rest, or adjust fatigue drift to clear all COTs.
        </div>
      </div>
    {:else if result && result.worstCotStatus === 'tight'}
      <div
        class="rounded-[2px] border border-summit-orange bg-status-caution-bg px-3 py-2.5 font-sans text-xs text-status-caution"
      >
        <div class="font-semibold uppercase tracking-wider">
          Tight COT Margin ({formatCotMargin(result.worstCotMarginSec)})
        </div>
        <div class="mt-0.5">
          Buffer is under 20 minutes at your tightest checkpoint.
        </div>
      </div>
    {/if}
  </div>
</aside>
