<script lang="ts">
  import type { CourseSegment } from '../types/domain.ts';
  import { formatGrade, formatMetric } from '../engine/index.ts';

  interface Props {
    segments: CourseSegment[];
    onHoverKm: (km: number | null) => void;
    onOverrideSegment: (fromKm: number, toKm: number) => void;
  }

  let { segments, onHoverKm, onOverrideSegment }: Props = $props();
</script>

{#if segments.length > 0}
  <section
    class="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
  >
    <div class="flex items-center justify-between border-b border-outline-variant px-4 py-3">
      <div>
        <h2 class="text-title-md text-on-surface">Auto-Detected Course Segments</h2>
        <p class="text-body-sm text-on-surface-variant">
          Climbs, descents, and flats detected from 200 m smoothed grade profile
        </p>
      </div>
      <span class="telemetry text-metric-sm text-on-surface-variant">
        {segments.length} segments
      </span>
    </div>

    <div class="grid grid-cols-1 gap-gutter-sm p-4 sm:grid-cols-2 md:grid-cols-3">
      {#each segments as seg (seg.index)}
        <div
          role="group"
          onmouseenter={() => onHoverKm((seg.fromKm + seg.toKm) / 2)}
          onmouseleave={() => onHoverKm(null)}
          class="flex flex-col justify-between rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-3 hover:border-outline transition-colors duration-state-change"
        >
          <div>
            <div class="flex items-center justify-between">
              <span
                class="rounded-sm px-1.5 py-0.5 text-label-sm uppercase {seg.kind === 'climb'
                  ? 'bg-status-caution-bg text-status-caution'
                  : seg.kind === 'descent'
                    ? 'bg-status-safe-bg text-status-safe'
                    : 'bg-surface-container-highest text-on-surface-variant'}"
              >
                {seg.kind}
              </span>
              <span class="telemetry text-metric-sm text-telemetry-ink">
                {formatGrade(seg.avgGrade)}
              </span>
            </div>
            <div class="mt-2 telemetry text-metric-md text-telemetry-ink">
              {formatMetric(seg.fromKm, 1)} – {formatMetric(seg.toKm, 1, ' km')}
            </div>
            <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
              +{Math.round(seg.gainM)} m / −{Math.round(seg.lossM)} m · {(seg.distMeters / 1000).toFixed(1)} km
            </div>
          </div>

          <button
            type="button"
            onclick={() => onOverrideSegment(seg.fromKm, seg.toKm)}
            class="mt-3 inline-flex items-center justify-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-label-sm text-on-surface hover:border-primary hover:text-primary transition-colors duration-state-change"
          >
            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">tune</span>
            <span>Override Terrain / Pace</span>
          </button>
        </div>
      {/each}
    </div>
  </section>
{/if}
