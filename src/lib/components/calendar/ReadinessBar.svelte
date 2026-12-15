<script lang="ts">
  import {
    formatDuration,
    ROAD_PR_PRESETS,
    type ReadinessFilter,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';

  interface Props {
    profile: RunnerReadinessProfile | null;
    readinessFilter: ReadinessFilter;
    onOpenModal: () => void;
    onClearProfile: () => void;
    onUpdateReadinessFilter: (filter: ReadinessFilter) => void;
  }

  let {
    profile,
    readinessFilter,
    onOpenModal,
    onClearProfile,
    onUpdateReadinessFilter,
  }: Props = $props();

  const roadPrSummary = $derived.by(() => {
    if (!profile || profile.source !== 'road-estimate' || !profile.roadPr) return null;
    const preset = ROAD_PR_PRESETS.find(
      (p) => Math.abs(p.distanceKm - profile.roadPr!.distanceKm) < 0.25,
    );
    const label = preset ? preset.label : `${profile.roadPr.distanceKm}K`;
    return `${label} ${formatDuration(profile.roadPr.timeSeconds)}`;
  });
</script>

<section
  class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
>
  <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
    <div class="flex items-start gap-2.5">
      <span class="material-symbols-outlined mt-0.5 text-[20px] text-primary" aria-hidden="true">
        verified_user
      </span>
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-title-md text-on-surface">“Am I Ready?” Personal Readiness</h2>
          {#if profile}
            <span
              class="rounded-sm bg-status-safe-bg px-2 py-0.5 telemetry text-label-sm uppercase text-status-safe"
            >
              {profile.source === 'road-estimate' ? `Est. ITRA ${profile.itraIndex}` : `ITRA ${profile.itraIndex}`}
              · {profile.baseEffortKmPerHr.toFixed(2)} e-km/h
            </span>
            {#if roadPrSummary}
              <span class="telemetry text-body-sm text-on-surface-variant">
                from {roadPrSummary}
              </span>
            {/if}
          {/if}
        </div>
        <p class="text-body-sm text-on-surface-variant">
          {#if profile}
            Predicted finish times and COT buffers are active across every race and automatically pre-seed GPX Pace Studio.
          {:else}
            No official ITRA score? Estimate your trail readiness and race pace from a recent <strong>5K / 10K / Half / Marathon PR</strong> or enter your ITRA PI directly.
          {/if}
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onclick={onOpenModal}
        class="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-label-md text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
          {profile ? 'tune' : 'directions_run'}
        </span>
        <span>{profile ? 'Edit ITRA / Road PR' : 'Set ITRA or Road PR'}</span>
      </button>

      <!-- Readiness Quick Filter Chips -->
      <div
        class="flex items-center gap-1 rounded border border-outline-variant bg-surface-container p-1"
        role="group"
        aria-label="Filter by personal readiness"
      >
        {#each [
          { id: 'all', label: 'All' },
          { id: 'ready', label: 'Ready Only' },
          { id: 'ready_or_stretch', label: 'Ready + Stretch' },
        ] as opt (opt.id)}
          <button
            type="button"
            disabled={!profile && opt.id !== 'all'}
            onclick={() => onUpdateReadinessFilter(opt.id as ReadinessFilter)}
            class="rounded-sm px-2.5 py-1 text-label-sm transition-colors duration-state-change disabled:cursor-not-allowed disabled:opacity-45 {readinessFilter === opt.id
              ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
              : 'text-on-surface-variant hover:text-on-surface'}"
          >
            {opt.label}
          </button>
        {/each}
      </div>

      {#if profile}
        <button
          type="button"
          onclick={onClearProfile}
          class="text-label-sm text-on-surface-variant underline hover:text-on-surface"
        >
          Reset
        </button>
      {/if}
    </div>
  </div>
</section>
