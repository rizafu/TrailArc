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
    type RunnerReadinessProfile,
  } from '../engine/index.ts';

  interface Props {
    maxKm: number;
    minSliderSec: number;
    maxSliderSec: number;
    targetTotalSec: number;
    overallCotMin: number | null;
    fatigueDrift: number;
    altitudeAcclimatization: AltitudeAcclimatization;
    flagOffTime: string;
    raceDateISO: string;
    tzLabel: string;
    startTimeISO: string;
    profile?: RunnerReadinessProfile | null;
    segmentOverrides: SegmentOverride[];
    draftOverrideSpan: { fromKm: number; toKm: number } | null;
    result: PaceStrategyResult | null;
    onUpdateTargetSec: (sec: number) => void;
    onUpdateOverallCotMin: (cotMin: number | null) => void;
    onUpdateFatigueDrift: (drift: number) => void;
    onUpdateAltitudeAcclimatization: (mode: AltitudeAcclimatization) => void;
    onUpdateFlagOffTime: (hhmm: string) => void;
    onUpdateRaceDate?: (isoDate: string) => void;
    onSeedFromProfile?: () => void;
    onAddOverride: (override: SegmentOverride) => void;
    onRemoveOverride: (index: number) => void;
    onClearDraftOverride: () => void;
  }

  let {
    maxKm,
    minSliderSec,
    maxSliderSec,
    targetTotalSec,
    overallCotMin,
    fatigueDrift,
    altitudeAcclimatization,
    flagOffTime,
    raceDateISO,
    tzLabel,
    startTimeISO,
    profile = null,
    segmentOverrides,
    draftOverrideSpan,
    result,
    onUpdateTargetSec,
    onUpdateOverallCotMin,
    onUpdateFatigueDrift,
    onUpdateAltitudeAcclimatization,
    onUpdateFlagOffTime,
    onUpdateRaceDate,
    onSeedFromProfile,
    onAddOverride,
    onRemoveOverride,
    onClearDraftOverride,
  }: Props = $props();

  const ALTITUDE_MODES: Array<{ value: AltitudeAcclimatization; label: string; title: string }> = [
    { value: 'lowland', label: 'LOWLAND', title: '100% Bassett (1999) hypoxic slowdown >1,500m' },
    { value: 'acclimatized', label: 'ACCLIM', title: '50% slowdown (2+ weeks acclimatized)' },
    { value: 'off', label: 'OFF', title: 'Grade-only pacing (no altitude adjustment)' },
  ];

  const TERRAIN_PRESETS = [
    { value: 1.0, label: 'Road / Gravel', tag: '×1.00' },
    { value: 1.15, label: 'Runnable Singletrack', tag: '×1.15' },
    { value: 1.3, label: 'Technical Rock / Mud', tag: '×1.30' },
    { value: 1.4, label: 'Extreme Scree / Scramble', tag: '×1.40' },
  ];

  const targetHours = $derived(Math.floor(targetTotalSec / 3600));
  const targetMins = $derived(Math.floor((targetTotalSec % 3600) / 60));

  let showOverrideForm = $state(false);
  let ovFromKm = $state(0);
  let ovToKm = $state(5);
  let ovTerrainMult = $state(1.3);
  let ovLockPace = $state(false);
  let ovLockMin = $state(11);
  let ovLockSec = $state(0);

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
    const safeH = Number.isFinite(hours) ? Math.max(0, Math.min(96, Math.floor(hours))) : 0;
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
  <div class="space-y-4 border-b border-ink bg-sheet p-4 lg:rounded-[2px] lg:border">
    <!-- Target Finish Time, Race Date & Flag-Off -->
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

        {#if profile && onSeedFromProfile}
          <button
            type="button"
            onclick={onSeedFromProfile}
            title={`Seed realistic target finish from your ITRA PI ${profile.itraIndex}`}
            class="inline-flex items-center gap-1 rounded-[2px] border border-trail-emerald bg-status-safe-bg px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald hover:bg-trail-emerald hover:text-white transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[13px]" aria-hidden="true">auto_fix_high</span>
            <span>Seed PI {profile.itraIndex}</span>
          </button>
        {/if}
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

      <div class="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-ink-muted">
        <span>{formatDuration(minSliderSec, { compact: true })}</span>
        <span>
          BASE <strong class="text-trail-emerald">{formatPace(result?.baseFlatPaceSecPerKm)}</strong>
        </span>
        <span>{formatDuration(maxSliderSec, { compact: true })}</span>
      </div>

      <!-- Race Date & Flag-Off -->
      <div class="mt-3 grid grid-cols-2 gap-2">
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

        <label class="rounded-[2px] border border-grid-line bg-sheet-alt px-2.5 py-2">
          <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Flag-Off ({tzLabel})
          </span>
          <input
            type="time"
            value={flagOffTime}
            oninput={(e) => onUpdateFlagOffTime((e.currentTarget as HTMLInputElement).value)}
            class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
          />
        </label>
      </div>

      <!-- Exact HH:MM direct input -->
      <div
        class="mt-2 flex items-center justify-between gap-2 rounded-[2px] border border-grid-line bg-sheet-alt px-3 py-2"
      >
        <span class="font-sans text-xs font-semibold text-ink-muted">Exact Goal</span>
        <div class="flex items-center gap-1.5">
          <input
            type="number"
            min="0"
            max="96"
            value={targetHours}
            onchange={(e) =>
              updateHoursMinutes(Number((e.currentTarget as HTMLInputElement).value), targetMins)}
            aria-label="Goal hours"
            class="w-14 rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
          />
          <span class="font-mono text-xs text-ink-muted">h</span>
          <input
            type="number"
            min="0"
            max="59"
            value={targetMins}
            onchange={(e) =>
              updateHoursMinutes(targetHours, Number((e.currentTarget as HTMLInputElement).value))}
            aria-label="Goal minutes"
            class="w-14 rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
          />
          <span class="font-mono text-xs text-ink-muted">m</span>
        </div>
      </div>

      <!-- Overall Race COT (Finish Cut-Off) -->
      <div class="mt-2 rounded-[2px] border border-grid-line bg-sheet-alt px-3 py-2">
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

    <!-- Per-Segment Terrain & Locked Pace Overrides -->
    <div class="border-b border-dashed border-ink/25 pb-4">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Per-Segment Overrides
          </h3>
          <p class="font-sans text-xs text-ink-muted">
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
          class="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-ink bg-sheet px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
            {showOverrideForm ? 'close' : 'tune'}
          </span>
          <span>{showOverrideForm ? 'Cancel' : 'Add'}</span>
        </button>
      </div>

      {#if showOverrideForm}
        <form
          onsubmit={submitOverride}
          class="mt-3 space-y-3 rounded-[2px] border border-ink/50 bg-sheet-alt p-3"
        >
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label
                for="ov-from"
                class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                From KM
              </label>
              <input
                id="ov-from"
                type="number"
                min="0"
                max={maxKm.toFixed(1)}
                step="0.1"
                bind:value={ovFromKm}
                class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
              />
            </div>
            <div>
              <label
                for="ov-to"
                class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                To KM
              </label>
              <input
                id="ov-to"
                type="number"
                min="0.1"
                max={maxKm.toFixed(1)}
                step="0.1"
                bind:value={ovToKm}
                class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Terrain Difficulty
            </span>
            <div class="mt-1 grid grid-cols-2 gap-1.5">
              {#each TERRAIN_PRESETS as preset (preset.value)}
                <button
                  type="button"
                  onclick={() => (ovTerrainMult = preset.value)}
                  class="flex items-center justify-between rounded-[2px] border px-2 py-1.5 text-left font-sans text-[11px] transition-colors duration-100 {Math.abs(ovTerrainMult - preset.value) < 0.01
                    ? 'border-ink bg-ink text-white font-semibold dark:bg-white dark:text-slate-950'
                    : 'border-ink/35 bg-sheet text-ink-muted hover:border-ink hover:text-ink'}"
                >
                  <span class="truncate">{preset.label}</span>
                  <span class="font-mono text-[10px] font-semibold tabular-nums">{preset.tag}</span>
                </button>
              {/each}
            </div>
          </div>

          <div class="space-y-2 border-t border-dashed border-ink/25 pt-2">
            <label class="flex cursor-pointer items-center justify-between font-sans text-xs font-semibold text-ink">
              <span>Lock exact segment pace</span>
              <input type="checkbox" bind:checked={ovLockPace} class="h-4 w-4 accent-trail-emerald" />
            </label>

            {#if ovLockPace}
              <div class="flex items-center gap-1.5">
                <input
                  type="number"
                  min="2"
                  max="40"
                  bind:value={ovLockMin}
                  aria-label="Locked pace minutes per km"
                  class="w-16 rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
                />
                <span class="font-mono text-xs text-ink-muted">:</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="5"
                  bind:value={ovLockSec}
                  aria-label="Locked pace seconds per km"
                  class="w-16 rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
                />
                <span class="font-mono text-xs text-ink-muted">/km</span>
              </div>
            {/if}
          </div>

          <button
            type="submit"
            class="w-full rounded-[2px] bg-ink py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
          >
            Apply Override
          </button>
        </form>
      {/if}

      {#if segmentOverrides.length > 0}
        <ul class="mt-3 space-y-1.5">
          {#each segmentOverrides as ov, i (`${ov.fromKm}-${ov.toKm}-${i}`)}
            <li
              class="flex items-center justify-between rounded-[2px] border border-ink/35 bg-sheet-alt px-3 py-2"
            >
              <div>
                <div class="font-mono text-xs font-semibold tabular-nums text-ink">
                  KM {formatMetric(ov.fromKm, 1)} – {formatMetric(ov.toKm, 1)}
                </div>
                <div class="font-sans text-xs text-ink-muted">
                  {#if ov.lockedPaceSecPerKm !== null}
                    <span class="font-semibold text-summit-orange">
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
                class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-ink/30 bg-sheet text-ink-muted hover:border-danger-red hover:text-danger-red transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
              </button>
            </li>
          {/each}
        </ul>
      {:else if !showOverrideForm}
        <div
          class="mt-2.5 rounded-[2px] border border-dashed border-ink/30 px-3 py-2.5 font-sans text-xs text-ink-muted"
        >
          No overrides active. Click <strong class="text-ink">Add</strong> or pick any climb/descent to set technical terrain or lock a leg pace.
        </div>
      {/if}
    </div>

    <!-- Summary Telemetry Wells -->
    <div class="grid grid-cols-2 gap-2">
      <div class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Moving Time
        </div>
        <div class="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
          {formatDuration(result?.totalMovingSec)}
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
