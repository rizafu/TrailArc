<script lang="ts">
  import type { RunnerProfile } from '../../types/domain.ts';
  import type { ReadinessFilter } from '../../engine/index.ts';
  import { estimateComfortEffortPerHr } from '../../engine/index.ts';

  interface Props {
    profile: RunnerProfile;
    readinessFilter: ReadinessFilter;
    onUpdateProfile: (profile: RunnerProfile) => void;
    onUpdateReadinessFilter: (filter: ReadinessFilter) => void;
  }

  let {
    profile,
    readinessFilter,
    onUpdateProfile,
    onUpdateReadinessFilter,
  }: Props = $props();

  const estimatedEffort = $derived(estimateComfortEffortPerHr(profile.itraIndex));
  const activeProfileSet = $derived(
    (profile.itraIndex !== null && profile.itraIndex > 0) ||
      (profile.comfortEffortPerHr !== null && profile.comfortEffortPerHr > 0),
  );

  function setItra(raw: string) {
    if (raw.trim() === '') {
      onUpdateProfile({ ...profile, itraIndex: null });
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateProfile({ ...profile, itraIndex: Math.min(1000, Math.round(parsed)) });
    }
  }

  function setComfortEffort(raw: string) {
    if (raw.trim() === '') {
      onUpdateProfile({ ...profile, comfortEffortPerHr: null });
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateProfile({
        ...profile,
        comfortEffortPerHr: Math.min(15, Math.round(parsed * 10) / 10),
      });
    }
  }

  function clearProfile() {
    onUpdateProfile({ itraIndex: null, comfortEffortPerHr: null });
    onUpdateReadinessFilter('all');
  }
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
          {#if activeProfileSet}
            <span
              class="rounded-sm bg-status-safe-bg px-2 py-0.5 text-label-sm uppercase text-status-safe"
            >
              Active · Seeds Pace Studio
            </span>
          {/if}
        </div>
        <p class="text-body-sm text-on-surface-variant">
          Enter your ITRA Index or comfortable Effort-KM/hr to score every category against COT tightness &amp; DNF risk (saved locally).
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <label class="flex items-center gap-1.5 text-label-md text-on-surface-variant">
        <span>ITRA Index</span>
        <input
          type="number"
          min="150"
          max="950"
          step="10"
          placeholder="e.g. 420"
          value={profile.itraIndex ?? ''}
          oninput={(e) => setItra((e.currentTarget as HTMLInputElement).value)}
          class="w-24 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
        />
      </label>

      <label class="flex items-center gap-1.5 text-label-md text-on-surface-variant">
        <span>Comfort e-KM/h</span>
        <input
          type="number"
          min="2.0"
          max="12.0"
          step="0.1"
          placeholder={estimatedEffort ? `~${estimatedEffort.toFixed(1)}` : 'e.g. 5.2'}
          value={profile.comfortEffortPerHr ?? ''}
          oninput={(e) => setComfortEffort((e.currentTarget as HTMLInputElement).value)}
          class="w-24 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
        />
      </label>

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
            disabled={!activeProfileSet && opt.id !== 'all'}
            onclick={() => onUpdateReadinessFilter(opt.id as ReadinessFilter)}
            class="rounded-sm px-2.5 py-1 text-label-sm transition-colors duration-state-change disabled:cursor-not-allowed disabled:opacity-45 {readinessFilter === opt.id
              ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
              : 'text-on-surface-variant hover:text-on-surface'}"
          >
            {opt.label}
          </button>
        {/each}
      </div>

      {#if activeProfileSet}
        <button
          type="button"
          onclick={clearProfile}
          class="text-label-sm text-on-surface-variant underline hover:text-on-surface"
        >
          Reset
        </button>
      {/if}
    </div>
  </div>
</section>
