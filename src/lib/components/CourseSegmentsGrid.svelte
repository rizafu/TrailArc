<script lang="ts">
  import type { CourseSegment, SegmentOverride } from '../types/domain.ts';
  import { formatGrade, formatMetric, formatPace } from '../engine/index.ts';

  interface Props {
    segments: CourseSegment[];
    maxKm: number;
    segmentOverrides: SegmentOverride[];
    embedded?: boolean;
    onHoverKm: (km: number | null) => void;
    onAddOverride: (override: SegmentOverride) => void;
    onRemoveOverride: (index: number) => void;
  }

  let {
    segments,
    maxKm,
    segmentOverrides,
    embedded = false,
    onHoverKm,
    onAddOverride,
    onRemoveOverride,
  }: Props = $props();

  const TERRAIN_PRESETS = [
    { value: 1.0, label: 'Road / Gravel', tag: '×1.00' },
    { value: 1.15, label: 'Runnable Singletrack', tag: '×1.15' },
    { value: 1.3, label: 'Technical Rock / Mud', tag: '×1.30' },
    { value: 1.4, label: 'Extreme Scree / Scramble', tag: '×1.40' },
  ];

  let showOverrideForm = $state(false);
  let ovFromKm = $state(0);
  let ovToKm = $state(5);
  let ovTerrainMult = $state(1.3);
  let ovLockPace = $state(false);
  let ovLockMin = $state(11);
  let ovLockSec = $state(0);
  let formContainerEl: HTMLDivElement | null = $state(null);

  function openOverrideForSpan(fromKm: number, toKm: number) {
    ovFromKm = Number(fromKm.toFixed(1));
    ovToKm = Number(toKm.toFixed(1));
    ovTerrainMult = 1.3;
    ovLockPace = false;
    showOverrideForm = true;
    requestAnimationFrame(() => {
      formContainerEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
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

<section
  class="overflow-hidden bg-sheet {embedded ? '' : 'border-b border-ink lg:rounded-[2px] lg:border'}"
>
  {#if !embedded}
    <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-4 py-3">
      <div>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          Course Segments &amp; Overrides
        </h2>
        <p class="font-sans text-xs text-ink-muted">
          Climbs, descents, and terrain/pace overrides detected from 200 m smoothed grade profile
        </p>
      </div>
      <span class="font-mono text-xs tabular-nums text-ink-muted">
        {segments.length} segments
      </span>
    </div>
  {/if}

  <!-- Per-Segment Terrain & Locked Pace Overrides (Co-located directly with Course Segments) -->
  <div bind:this={formContainerEl} class="border-b border-dashed border-ink/25 p-4">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h3 class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Per-Segment Overrides
        </h3>
        <p class="font-sans text-xs text-ink-muted">
          Adjust terrain difficulty or lock leg pace · unlocked legs auto-rebalance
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
        <span>{showOverrideForm ? 'Cancel' : 'Add Span'}</span>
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
        class="mt-2.5 rounded-[2px] border border-dashed border-ink/30 px-3 py-2 font-sans text-xs text-ink-muted"
      >
        No overrides active. Tap <strong class="text-ink">Add Span</strong> or pick any climb/descent below to adjust terrain difficulty or lock pace.
      </div>
    {/if}
  </div>

  {#if segments.length > 0}
    <div class="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2 md:grid-cols-3">
      {#each segments as seg (seg.index)}
        <div
          role="group"
          onmouseenter={() => onHoverKm((seg.fromKm + seg.toKm) / 2)}
          onmouseleave={() => onHoverKm(null)}
          class="flex flex-col justify-between rounded-[2px] border border-ink/30 bg-sheet-alt p-3 hover:border-ink transition-colors duration-100"
        >
          <div>
            <div class="flex items-center justify-between">
              <span
                class="rounded-[2px] px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {seg.kind === 'climb'
                  ? 'bg-status-caution-bg text-status-caution'
                  : seg.kind === 'descent'
                    ? 'bg-status-safe-bg text-status-safe'
                    : 'bg-grid-line text-ink-muted'}"
              >
                {seg.kind}
              </span>
              <span class="font-mono text-xs font-semibold tabular-nums text-ink">
                {formatGrade(seg.avgGrade)}
              </span>
            </div>
            <div class="mt-2 font-mono text-sm font-semibold tabular-nums text-ink">
              {formatMetric(seg.fromKm, 1)} – {formatMetric(seg.toKm, 1, ' km')}
            </div>
            <div class="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
              +{Math.round(seg.gainM)} m / −{Math.round(seg.lossM)} m · {(seg.distMeters / 1000).toFixed(1)} km
            </div>
          </div>

          <button
            type="button"
            onclick={() => openOverrideForSpan(seg.fromKm, seg.toKm)}
            class="mt-3 inline-flex items-center justify-center gap-1 rounded-[2px] border border-ink bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">tune</span>
            <span>Override Terrain / Pace</span>
          </button>
        </div>
      {/each}
    </div>
  {/if}
</section>
