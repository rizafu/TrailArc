<script lang="ts">
  import type {
    AltitudeAcclimatization,
    PaceStrategyResult,
    SegmentOverride,
  } from '../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatMetric,
    formatPace,
  } from '../engine/index.ts';

  interface Props {
    maxKm: number;
    targetTotalSec: number;
    overallCotMin: number | null;
    fatigueDrift: number;
    altitudeAcclimatization: AltitudeAcclimatization;
    flagOffTime: string;
    startTimeISO: string;
    segmentOverrides: SegmentOverride[];
    draftOverrideSpan: { fromKm: number; toKm: number } | null;
    result: PaceStrategyResult | null;
    onUpdateTargetSec: (sec: number) => void;
    onUpdateOverallCotMin: (cotMin: number | null) => void;
    onUpdateFatigueDrift: (drift: number) => void;
    onUpdateAltitudeAcclimatization: (mode: AltitudeAcclimatization) => void;
    onUpdateFlagOffTime: (hhmm: string) => void;
    onAddOverride: (override: SegmentOverride) => void;
    onRemoveOverride: (index: number) => void;
    onClearDraftOverride: () => void;
  }

  let {
    maxKm,
    targetTotalSec,
    overallCotMin,
    fatigueDrift,
    altitudeAcclimatization,
    flagOffTime,
    startTimeISO,
    segmentOverrides,
    draftOverrideSpan,
    result,
    onUpdateTargetSec,
    onUpdateOverallCotMin,
    onUpdateFatigueDrift,
    onUpdateAltitudeAcclimatization,
    onUpdateFlagOffTime,
    onAddOverride,
    onRemoveOverride,
    onClearDraftOverride,
  }: Props = $props();

  const ALTITUDE_MODES: Array<{ value: AltitudeAcclimatization; label: string; title: string }> = [
    { value: 'lowland', label: 'Lowland', title: '100% Bassett (1999) hypoxic slowdown >1,500m' },
    { value: 'acclimatized', label: 'Acclim', title: '50% slowdown (2+ weeks acclimatized)' },
    { value: 'off', label: 'Off', title: 'Grade-only pacing (no altitude adjustment)' },
  ];

  const TERRAIN_PRESETS = [
    { value: 1.0, label: 'Road / Gravel', tag: '×1.00' },
    { value: 1.15, label: 'Runnable Singletrack', tag: '×1.15' },
    { value: 1.3, label: 'Technical Rock / Mud', tag: '×1.30' },
    { value: 1.4, label: 'Extreme Scree / Scramble', tag: '×1.40' },
  ];

  // Dynamic slider bounds scaled sensibly to course distance
  const minSliderSec = $derived(Math.max(1800, Math.floor((maxKm * 210) / 300) * 300));
  const maxSliderSec = $derived(Math.max(minSliderSec + 3600, Math.ceil((maxKm * 1500) / 300) * 300));

  const targetHours = $derived(Math.floor(targetTotalSec / 3600));
  const targetMins = $derived(Math.floor((targetTotalSec % 3600) / 60));

  let showOverrideForm = $state(false);
  let ovFromKm = $state(0);
  let ovToKm = $state(5);
  let ovTerrainMult = $state(1.3);
  let ovLockPace = $state(false);
  let ovLockMin = $state(11);
  let ovLockSec = $state(0);

  // Open and pre-fill override form when user clicks "Override" on an auto-detected segment
  $effect(() => {
    if (!draftOverrideSpan) return;
    ovFromKm = Number(draftOverrideSpan.fromKm.toFixed(1));
    ovToKm = Number(draftOverrideSpan.toKm.toFixed(1));
    ovTerrainMult = 1.3;
    ovLockPace = false;
    showOverrideForm = true;
    onClearDraftOverride();
  });

  function updateHoursMinutes(hours: number, mins: number) {
    const safeH = Number.isFinite(hours) ? Math.max(0, Math.min(72, Math.floor(hours))) : 0;
    const safeM = Number.isFinite(mins) ? Math.max(0, Math.min(59, Math.floor(mins))) : 0;
    const nextSec = Math.max(600, safeH * 3600 + safeM * 60);
    onUpdateTargetSec(nextSec);
  }

  function submitOverride(e: Event) {
    e.preventDefault();
    const lo = Math.max(0, Math.min(maxKm, Math.min(ovFromKm, ovToKm)));
    const hi = Math.max(0, Math.min(maxKm, Math.max(ovFromKm, ovToKm)));
    if (hi - lo < 0.05) return;

    const lockedPaceSecPerKm = ovLockPace
      ? Math.max(120, Math.round((Number(ovLockMin) || 0) * 60 + (Number(ovLockSec) || 0)))
      : null;

    onAddOverride({
      fromKm: Number(lo.toFixed(2)),
      toKm: Number(hi.toFixed(2)),
      terrainMult: ovTerrainMult,
      lockedPaceSecPerKm,
    });
    showOverrideForm = false;
  }

  function terrainLabel(mult: number): string {
    if (mult <= 1.02) return 'Road/Gravel';
    if (mult <= 1.2) return 'Singletrack';
    if (mult <= 1.34) return 'Technical';
    return 'Extreme Scree';
  }
</script>

<aside class="space-y-4">
  <div class="space-y-4 rounded-[2px] border border-ink bg-sheet p-4 sm:p-5">
    <!-- Target Finish Time & Flag-Off -->
    <div class="border-b border-dashed border-ink/25 pb-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <div class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Strategy &amp; Target Finish
          </div>
          <div class="mt-0.5 font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-ink">
            {formatDuration(targetTotalSec)}
          </div>
        </div>

        <div class="text-right">
          <label for="flag-off-input" class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Flag-Off
          </label>
          <input
            id="flag-off-input"
            type="time"
            value={flagOffTime}
            oninput={(e) => onUpdateFlagOffTime((e.currentTarget as HTMLInputElement).value)}
            class="mt-1 rounded-[2px] border border-ink bg-sheet px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
          />
        </div>
      </div>

      <input
        type="range"
        min={minSliderSec}
        max={maxSliderSec}
        step={300}
        value={Math.max(minSliderSec, Math.min(maxSliderSec, targetTotalSec))}
        oninput={(e) => onUpdateTargetSec(Number((e.currentTarget as HTMLInputElement).value))}
        aria-label="Target finish time slider"
        class="ta-slider mt-3 w-full"
      />

      <div class="mt-1.5 flex items-center justify-between telemetry text-body-sm text-on-surface-variant">
        <span>{formatDuration(minSliderSec, { compact: true })}</span>
        <span>Base flat: <strong class="text-primary">{formatPace(result?.baseFlatPaceSecPerKm)}</strong></span>
        <span>{formatDuration(maxSliderSec, { compact: true })}</span>
      </div>

      <!-- Exact HH:MM direct input -->
      <div class="mt-3 flex items-center justify-between gap-2 rounded bg-surface-container-low dark:bg-surface-container px-3 py-2">
        <span class="text-label-md text-on-surface-variant">Exact Goal</span>
        <div class="flex items-center gap-1.5">
          <input
            type="number"
            min="0"
            max="96"
            value={targetHours}
            onchange={(e) =>
              updateHoursMinutes(Number((e.currentTarget as HTMLInputElement).value), targetMins)}
            aria-label="Goal hours"
            class="w-14 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
          />
          <span class="text-body-sm text-on-surface-variant">h</span>
          <input
            type="number"
            min="0"
            max="59"
            value={targetMins}
            onchange={(e) =>
              updateHoursMinutes(targetHours, Number((e.currentTarget as HTMLInputElement).value))}
            aria-label="Goal minutes"
            class="w-14 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
          />
          <span class="text-body-sm text-on-surface-variant">m</span>
        </div>
      </div>

      <!-- Overall Race COT (Finish Cut-Off) -->
      <div class="mt-2 rounded bg-surface-container-low dark:bg-surface-container px-3 py-2">
        <div class="flex items-center justify-between gap-2">
          <div>
            <span class="text-label-md text-on-surface-variant">Overall COT</span>
            {#if overallCotMin !== null}
              <span class="ml-1.5 telemetry text-body-sm text-on-surface-variant">
                ({formatClockTime(startTimeISO, overallCotMin * 60)})
              </span>
            {/if}
          </div>
          <div class="flex items-center gap-1.5">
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
              class="w-14 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
            />
            <span class="text-body-sm text-on-surface-variant">h</span>
            <input
              type="number"
              min="0"
              max="59"
              placeholder="00"
              value={overallCotMin !== null ? Math.round(overallCotMin % 60) : ''}
              onchange={(e) => {
                const m = Math.max(0, Math.min(59, Math.floor(Number((e.currentTarget as HTMLInputElement).value) || 0)));
                const h = overallCotMin !== null ? Math.floor(overallCotMin / 60) : Math.ceil(targetTotalSec / 3600);
                onUpdateOverallCotMin(h * 60 + m > 0 ? h * 60 + m : null);
              }}
              aria-label="Overall COT minutes"
              class="w-14 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
            />
            <span class="text-body-sm text-on-surface-variant">m</span>
            {#if overallCotMin !== null}
              <button
                type="button"
                onclick={() => onUpdateOverallCotMin(null)}
                aria-label="Clear overall COT"
                title="Clear overall COT"
                class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-on-surface-variant hover:text-status-danger"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
              </button>
            {/if}
          </div>
        </div>
      </div>
    </div>

    <!-- Fatigue Drift / Split Strategy -->
    <div class="border-b border-outline-variant pb-4">
      <div class="flex items-baseline justify-between">
        <label for="fatigue-slider" class="text-label-sm uppercase text-on-surface-variant">
          Fatigue Drift (Split Strategy)
        </label>
        <span class="telemetry text-metric-sm text-telemetry-ink">
          {fatigueDrift > 0 ? `+${Math.round(fatigueDrift * 100)}%` : `${Math.round(fatigueDrift * 100)}%`}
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

      <div class="mt-2.5 grid grid-cols-3 gap-1.5">
        {#each [
          { label: 'Neg −5%', val: -0.05 },
          { label: 'Even 0%', val: 0 },
          { label: 'Ultra +10%', val: 0.1 },
        ] as preset (preset.label)}
          <button
            type="button"
            onclick={() => onUpdateFatigueDrift(preset.val)}
            class="rounded-sm border px-2 py-1 text-label-sm transition-colors duration-state-change {Math.abs(fatigueDrift - preset.val) < 0.005
              ? 'border-primary bg-secondary-container text-secondary-on-container'
              : 'border-outline-variant bg-surface-container-lowest dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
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
            class="inline-flex items-center gap-1 rounded-[2px] border border-summit-orange/50 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-summit-orange"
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
            class="px-2 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {altitudeAcclimatization === mode.value
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink-muted hover:text-ink'}"
          >
            {mode.label}
          </button>
        {/each}
      </div>
    </div>

    <!-- Per-Segment Terrain & Locked Pace Overrides -->
    <div class="border-b border-outline-variant pb-4">
      <div class="flex items-center justify-between">
        <div>
          <h3 class="text-label-sm uppercase text-on-surface-variant">Per-Segment Overrides</h3>
          <p class="text-body-sm text-on-surface-variant">
            Terrain difficulty or locked pace · unlocked legs auto-rebalance
          </p>
        </div>
        <button
          type="button"
          onclick={() => {
            if (!showOverrideForm) {
              ovFromKm = Number(Math.min(maxKm * 0.25, Math.max(0, maxKm - 3)).toFixed(1));
              ovToKm = Number(Math.min(maxKm, ovFromKm + Math.min(4, maxKm * 0.25)).toFixed(1));
            }
            showOverrideForm = !showOverrideForm;
          }}
          class="inline-flex items-center gap-1 rounded border border-outline-variant px-2.5 py-1 text-label-md text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
            {showOverrideForm ? 'close' : 'tune'}
          </span>
          <span>{showOverrideForm ? 'Cancel' : 'Add'}</span>
        </button>
      </div>

      {#if showOverrideForm}
        <form
          onsubmit={submitOverride}
          class="mt-3 space-y-3 rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container p-3"
        >
          <div class="grid grid-cols-2 gap-gutter-sm">
            <div>
              <label for="ov-from" class="block text-label-sm uppercase text-on-surface-variant">
                From KM
              </label>
              <input
                id="ov-from"
                type="number"
                min="0"
                max={maxKm.toFixed(1)}
                step="0.1"
                bind:value={ovFromKm}
                class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label for="ov-to" class="block text-label-sm uppercase text-on-surface-variant">
                To KM
              </label>
              <input
                id="ov-to"
                type="number"
                min="0.1"
                max={maxKm.toFixed(1)}
                step="0.1"
                bind:value={ovToKm}
                class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span class="block text-label-sm uppercase text-on-surface-variant">
              Terrain Difficulty
            </span>
            <div class="mt-1 grid grid-cols-2 gap-1">
              {#each TERRAIN_PRESETS as preset (preset.value)}
                <button
                  type="button"
                  onclick={() => (ovTerrainMult = preset.value)}
                  class="flex items-center justify-between rounded-sm border px-2 py-1.5 text-left text-body-sm transition-colors duration-state-change {Math.abs(ovTerrainMult - preset.value) < 0.01
                    ? 'border-primary bg-secondary-container text-secondary-on-container font-medium'
                    : 'border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-on-surface-variant'}"
                >
                  <span class="truncate">{preset.label}</span>
                  <span class="telemetry font-semibold">{preset.tag}</span>
                </button>
              {/each}
            </div>
          </div>

          <div class="space-y-2 border-t border-outline-variant/60 pt-2">
            <label class="flex cursor-pointer items-center justify-between text-label-md text-on-surface">
              <span>Lock exact segment pace</span>
              <input type="checkbox" bind:checked={ovLockPace} class="h-4 w-4 accent-primary" />
            </label>

            {#if ovLockPace}
              <div class="flex items-center gap-1.5">
                <input
                  type="number"
                  min="2"
                  max="40"
                  bind:value={ovLockMin}
                  aria-label="Locked pace minutes per km"
                  class="w-16 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <span class="text-body-sm text-on-surface-variant">:</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="5"
                  bind:value={ovLockSec}
                  aria-label="Locked pace seconds per km"
                  class="w-16 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <span class="text-body-sm text-on-surface-variant">/km</span>
              </div>
            {/if}
          </div>

          <button
            type="submit"
            class="w-full rounded bg-primary py-1.5 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
          >
            Apply Override
          </button>
        </form>
      {/if}

      {#if segmentOverrides.length > 0}
        <ul class="mt-3 space-y-1.5">
          {#each segmentOverrides as ov, i (`${ov.fromKm}-${ov.toKm}-${i}`)}
            <li
              class="flex items-center justify-between rounded border border-outline-variant bg-surface-container-low/60 dark:bg-surface-container px-3 py-2"
            >
              <div>
                <div class="telemetry text-metric-sm text-telemetry-ink">
                  KM {formatMetric(ov.fromKm, 1)} – {formatMetric(ov.toKm, 1)}
                </div>
                <div class="text-body-sm text-on-surface-variant">
                  {#if ov.lockedPaceSecPerKm !== null}
                    <span class="font-medium text-status-caution">
                      Locked {formatPace(ov.lockedPaceSecPerKm)}
                    </span>
                  {:else}
                    <span>{terrainLabel(ov.terrainMult)} (×{ov.terrainMult.toFixed(2)})</span>
                  {/if}
                </div>
              </div>
              <button
                type="button"
                onclick={() => onRemoveOverride(i)}
                aria-label={`Remove override KM ${ov.fromKm} to ${ov.toKm}`}
                class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] text-on-surface-variant hover:bg-status-danger-bg hover:text-status-danger transition-colors duration-state-change"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
              </button>
            </li>
          {/each}
        </ul>
      {:else if !showOverrideForm}
        <div
          class="mt-2.5 rounded border border-dashed border-outline-variant px-3 py-2.5 text-body-sm text-on-surface-variant"
        >
          No overrides active. Click <strong>Add</strong> or pick any climb/descent below to set technical terrain or lock a leg pace.
        </div>
      {/if}
    </div>

    <!-- Summary Telemetry Wells -->
    <div class="grid grid-cols-2 gap-gutter-sm">
      <div class="rounded bg-surface-container-low dark:bg-surface-container p-3">
        <div class="text-label-sm uppercase text-on-surface-variant">Moving Time</div>
        <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
          {formatDuration(result?.totalMovingSec)}
        </div>
      </div>
      <div class="rounded bg-surface-container-low dark:bg-surface-container p-3">
        <div class="text-label-sm uppercase text-on-surface-variant">Finish Clock</div>
        <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
          {formatClockTime(startTimeISO, result?.projectedTotalSec)}
        </div>
      </div>
      <div class="rounded bg-surface-container-low dark:bg-surface-container p-3">
        <div class="text-label-sm uppercase text-on-surface-variant">Total Rest</div>
        <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
          {formatDuration(result?.totalRestSec, { compact: true })}
        </div>
      </div>
      <div class="rounded bg-surface-container-low dark:bg-surface-container p-3">
        <div class="text-label-sm uppercase text-on-surface-variant">Avg Overall</div>
        <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
          {formatPace(result?.avgOverallPaceSecPerKm)}
        </div>
      </div>
    </div>

    <!-- Infeasibility / Missed COT Alert -->
    {#if result && !result.feasible}
      <div
        role="alert"
        class="rounded border border-status-danger bg-status-danger-bg px-3 py-2.5 text-body-sm text-status-danger"
      >
        <div class="font-semibold">Infeasible Strategy</div>
        <div class="mt-0.5">{result.warnings[0]}</div>
      </div>
    {:else if result && result.worstCotStatus === 'missed'}
      <div
        role="alert"
        class="rounded border border-status-danger bg-status-danger-bg px-3 py-2.5 text-body-sm text-status-danger"
      >
        <div class="font-semibold">
          Missed Cut-Off ({formatCotMargin(result.worstCotMarginSec)})
        </div>
        <div class="mt-0.5">
          Lower Target Finish Time, trim aid-station rest, or adjust fatigue drift to clear all COTs.
        </div>
      </div>
    {:else if result && result.worstCotStatus === 'tight'}
      <div
        class="rounded border border-status-caution bg-status-caution-bg px-3 py-2.5 text-body-sm text-status-caution"
      >
        <div class="font-semibold">
          Tight COT Margin ({formatCotMargin(result.worstCotMarginSec)})
        </div>
        <div class="mt-0.5">
          Buffer is under 20 minutes at your tightest checkpoint.
        </div>
      </div>
    {/if}
  </div>
</aside>
