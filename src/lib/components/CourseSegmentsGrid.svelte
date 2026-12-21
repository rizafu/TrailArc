<script lang="ts">
  import type { CourseSegment } from '../types/domain.ts';
  import { formatGrade, formatMetric } from '../engine/index.ts';

  interface Props {
    segments: CourseSegment[];
    embedded?: boolean;
    onHoverKm: (km: number | null) => void;
    onOverrideSegment: (fromKm: number, toKm: number) => void;
  }

  let { segments, embedded = false, onHoverKm, onOverrideSegment }: Props = $props();
</script>

{#if segments.length > 0}
  <section class="overflow-hidden bg-sheet {embedded ? '' : 'border-b border-ink lg:rounded-[2px] lg:border'}">
    {#if !embedded}
      <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-4 py-3">
        <div>
          <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
            Auto-Detected Course Segments
          </h2>
          <p class="font-sans text-xs text-ink-muted">
            Climbs, descents, and flats detected from 200 m smoothed grade profile
          </p>
        </div>
        <span class="font-mono text-xs tabular-nums text-ink-muted">
          {segments.length} segments
        </span>
      </div>
    {/if}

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
            onclick={() => onOverrideSegment(seg.fromKm, seg.toKm)}
            class="mt-3 inline-flex items-center justify-center gap-1 rounded-[2px] border border-ink bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">tune</span>
            <span>Override Terrain / Pace</span>
          </button>
        </div>
      {/each}
    </div>
  </section>
{/if}
