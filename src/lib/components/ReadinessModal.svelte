<script lang="ts">
  import {
    estimateProfileFromItra,
    estimateProfileFromRoadPr,
    formatDuration,
    ROAD_PR_PRESETS,
    type RunnerReadinessProfile,
    type TrailExperience,
  } from '../engine/index.ts';

  interface Props {
    open: boolean;
    initialProfile: RunnerReadinessProfile | null;
    initialTab?: 'itra' | 'road-estimate';
    onSave: (profile: RunnerReadinessProfile) => void;
    onClear?: () => void;
    onClose: () => void;
  }

  let { open, initialProfile, initialTab, onSave, onClear, onClose }: Props = $props();

  type ModalTab = 'itra' | 'road-estimate';

  const DEFAULT_SECONDS_BY_PRESET: Record<string, number> = {
    '5k': 24 * 60,
    '10k': 50 * 60,
    hm: 1 * 3600 + 52 * 60,
    fm: 4 * 3600,
  };

  const EXPERIENCE_CARDS: Array<{
    value: TrailExperience;
    label: string;
    multiplier: string;
    desc: string;
  }> = [
    {
      value: 'road-only',
      label: 'Road-Only',
      multiplier: '×0.90',
      desc: 'Road runner transitioning to trails; conservative technical climb & downhill factor.',
    },
    {
      value: 'occasional-trail',
      label: 'Occasional Trail',
      multiplier: '×0.93',
      desc: 'Regular weekend trail sessions and moderate singletrack climbs.',
    },
    {
      value: 'mountain-experienced',
      label: 'Mountain Experienced',
      multiplier: '×0.97',
      desc: 'Comfortable on steep vertical terrain, technical rock/mud descents, and poles.',
    },
  ];

  let activeTab = $state<ModalTab>('road-estimate');

  // ITRA tab state (empty string when unset so 'e.g. 420' placeholder is unmistakable)
  let itraInput = $state<string>('');

  // Road PR tab state
  let selectedPresetId = $state<string>('10k');
  let roadHours = $state(0);
  let roadMinutes = $state(50);
  let roadSeconds = $state(0);
  let trailExperience = $state<TrailExperience>('occasional-trail');

  function setTimeFieldsFromSeconds(totalSec: number) {
    const safe = Math.max(60, Math.round(totalSec));
    roadHours = Math.floor(safe / 3600);
    roadMinutes = Math.floor((safe % 3600) / 60);
    roadSeconds = safe % 60;
  }

  // Hydrate inputs when opening modal
  $effect(() => {
    if (!open) return;
    if (initialProfile?.source === 'road-estimate' && initialProfile.roadPr) {
      activeTab = initialTab ?? 'road-estimate';
      const rp = initialProfile.roadPr;
      const match =
        ROAD_PR_PRESETS.find((p) => Math.abs(p.distanceKm - rp.distanceKm) < 0.25) ??
        ROAD_PR_PRESETS[1]!;
      selectedPresetId = match.id;
      setTimeFieldsFromSeconds(rp.timeSeconds);
      trailExperience = rp.experience;
      itraInput = String(initialProfile.itraIndex);
    } else if (initialProfile?.source === 'itra') {
      activeTab = initialTab ?? 'itra';
      itraInput = String(initialProfile.itraIndex);
      selectedPresetId = '10k';
      setTimeFieldsFromSeconds(DEFAULT_SECONDS_BY_PRESET['10k']!);
      trailExperience = 'occasional-trail';
    } else {
      activeTab = initialTab ?? 'itra';
      selectedPresetId = '10k';
      setTimeFieldsFromSeconds(DEFAULT_SECONDS_BY_PRESET['10k']!);
      trailExperience = 'occasional-trail';
      itraInput = '';
    }
  });

  function selectPreset(presetId: string) {
    selectedPresetId = presetId;
    const defSec = DEFAULT_SECONDS_BY_PRESET[presetId];
    if (defSec) {
      setTimeFieldsFromSeconds(defSec);
    }
  }

  const selectedPreset = $derived(
    ROAD_PR_PRESETS.find((p) => p.id === selectedPresetId) ?? ROAD_PR_PRESETS[1]!,
  );

  const totalRoadSeconds = $derived(
    Math.max(
      0,
      (Number(roadHours) || 0) * 3600 +
        (Number(roadMinutes) || 0) * 60 +
        (Number(roadSeconds) || 0),
    ),
  );

  const livePreview = $derived.by<RunnerReadinessProfile | null>(() => {
    try {
      if (activeTab === 'itra') {
        const trimmed = String(itraInput).trim();
        if (!trimmed) return null;
        const val = Number(trimmed);
        if (!Number.isFinite(val) || val < 100) return null;
        return estimateProfileFromItra(val);
      }
      if (totalRoadSeconds < 600) return null; // at least 10 min
      return estimateProfileFromRoadPr({
        distanceKm: selectedPreset.distanceKm,
        timeSeconds: totalRoadSeconds,
        experience: trailExperience,
      });
    } catch {
      return null;
    }
  });

  function handleSave(e: Event) {
    e.preventDefault();
    if (!livePreview) return;
    onSave(livePreview);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="readiness-modal-title"
  >
    <div
      class="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-[2px] border border-ink bg-sheet"
    >
      <!-- Header -->
      <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-5 py-4">
        <div class="flex items-center gap-2.5">
          <span class="material-symbols-outlined text-[20px] text-trail-emerald" aria-hidden="true">
            verified_user
          </span>
          <div>
            <h2
              id="readiness-modal-title"
              class="font-display text-xl font-extrabold uppercase tracking-tight text-ink"
            >
              Reality Check · Trail Fitness Estimator
            </h2>
            <p class="font-sans text-xs text-ink-muted">
              Score race COT risk and pre-seed Pace Studio from your ITRA PI or a Road PR
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label="Close readiness modal"
          class="rounded-[2px] border border-ink/40 p-1 text-ink hover:border-ink"
        >
          <span class="material-symbols-outlined text-[20px]">close</span>
        </button>
      </div>

      <form onsubmit={handleSave} class="flex-1 space-y-5 overflow-y-auto p-5">
        <!-- Two-Tab Segmented Switcher -->
        <div
          class="grid grid-cols-2 gap-1 rounded-[2px] border border-ink bg-sheet-alt p-1"
          role="tablist"
          aria-label="Readiness input method"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'itra'}
            onclick={() => (activeTab = 'itra')}
            class="flex items-center justify-center gap-1.5 rounded-[2px] py-2 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {activeTab === 'itra'
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'text-ink-muted hover:text-ink'}"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">badge</span>
            <span>ITRA PI</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'road-estimate'}
            onclick={() => (activeTab = 'road-estimate')}
            class="flex items-center justify-center gap-1.5 rounded-[2px] py-2 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {activeTab === 'road-estimate'
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'text-ink-muted hover:text-ink'}"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">directions_run</span>
            <span>Estimate from Road PR</span>
          </button>
        </div>

        {#if activeTab === 'itra'}
          <!-- Tab 1: Direct ITRA PI Input + Slider (200-950) -->
          <div class="space-y-4">
            <div class="flex items-end justify-between gap-4">
              <div>
                <label for="itra-number-input" class="block text-label-md text-on-surface">
                  Official ITRA Performance Index
                </label>
                <p class="text-body-sm text-on-surface-variant">
                  Typical trail ranges: 300–450 (finisher), 450–600 (mid/front pack), 650+ (elite).
                </p>
              </div>
              <input
                id="itra-number-input"
                type="number"
                inputmode="numeric"
                min="200"
                max="950"
                step="5"
                placeholder="e.g. 420"
                value={itraInput}
                oninput={(e) => (itraInput = (e.currentTarget as HTMLInputElement).value)}
                class="w-32 rounded-[2px] border border-ink bg-sheet px-3 py-2 text-right font-mono text-lg font-semibold tabular-nums text-ink placeholder:font-normal placeholder:text-sm placeholder:text-ink-muted focus:border-trail-emerald focus:outline-none"
              />
            </div>

            <div>
              <input
                type="range"
                min="200"
                max="950"
                step="5"
                value={itraInput !== '' && Number.isFinite(Number(itraInput)) ? Number(itraInput) : 420}
                oninput={(e) => (itraInput = (e.currentTarget as HTMLInputElement).value)}
                aria-label="ITRA Performance Index slider"
                class="ta-slider w-full"
              />
              <div class="mt-1.5 flex justify-between font-mono text-xs tabular-nums text-ink-muted">
                <span>200</span>
                <span>400</span>
                <span>600</span>
                <span>800</span>
                <span>950</span>
              </div>
            </div>
          </div>
        {:else}
          <!-- Tab 2: Estimate from Road PR -->
          <div class="space-y-4">
            <!-- Distance Selector Pills -->
            <div>
              <span class="block text-label-md text-on-surface">Recent Road Distance</span>
              <div class="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {#each ROAD_PR_PRESETS as preset (preset.id)}
                  <button
                    type="button"
                    onclick={() => selectPreset(preset.id)}
                    class="rounded border py-2 text-center text-label-md transition-colors duration-state-change {selectedPresetId === preset.id
                      ? 'border-primary bg-secondary-container text-secondary-on-container font-semibold'
                      : 'border-outline-variant bg-surface-container-low/60 dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
                  >
                    {preset.label}
                  </button>
                {/each}
              </div>
            </div>

            <!-- HH : MM : SS Inputs -->
            <div>
              <span class="block text-label-md text-on-surface">
                Personal Best Time ({selectedPreset.label})
              </span>
              <div class="mt-1.5 grid grid-cols-3 gap-gutter-md">
                <label class="rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-2.5">
                  <span class="block text-label-sm uppercase text-on-surface-variant">Hours (HH)</span>
                  <input
                    type="number"
                    min="0"
                    max="12"
                    bind:value={roadHours}
                    class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-md text-telemetry-ink focus:border-primary focus:outline-none"
                  />
                </label>

                <label class="rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-2.5">
                  <span class="block text-label-sm uppercase text-on-surface-variant">Minutes (MM)</span>
                  <input
                    type="number"
                    min="0"
                    max="59"
                    bind:value={roadMinutes}
                    class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-md text-telemetry-ink focus:border-primary focus:outline-none"
                  />
                </label>

                <label class="rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-2.5">
                  <span class="block text-label-sm uppercase text-on-surface-variant">Seconds (SS)</span>
                  <input
                    type="number"
                    min="0"
                    max="59"
                    bind:value={roadSeconds}
                    class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-md text-telemetry-ink focus:border-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>

            <!-- Trail Experience Radio Cards -->
            <div>
              <span class="block text-label-md text-on-surface">Trail Technical Experience</span>
              <div class="mt-1.5 space-y-2" role="radiogroup" aria-label="Trail experience level">
                {#each EXPERIENCE_CARDS as card (card.value)}
                  <label
                    class="flex cursor-pointer items-start justify-between gap-3 rounded border p-3 transition-colors duration-state-change {trailExperience === card.value
                      ? 'border-primary bg-secondary-container/40'
                      : 'border-outline-variant bg-surface-container-lowest dark:bg-surface-container hover:border-outline'}"
                  >
                    <div class="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name="trail-experience"
                        value={card.value}
                        checked={trailExperience === card.value}
                        onchange={() => (trailExperience = card.value)}
                        class="mt-1 h-4 w-4 accent-primary"
                      />
                      <div>
                        <div class="text-body-md font-semibold text-on-surface">{card.label}</div>
                        <div class="text-body-sm text-on-surface-variant">{card.desc}</div>
                      </div>
                    </div>
                    <span
                      class="shrink-0 rounded-sm bg-surface-container px-2 py-0.5 telemetry text-metric-sm text-on-surface-variant"
                    >
                      {card.multiplier}
                    </span>
                  </label>
                {/each}
              </div>
            </div>
          </div>
        {/if}

        <!-- Live Telemetry Preview Card -->
        <div
          class="rounded-md border border-primary/50 bg-surface-container-low dark:bg-surface-container p-4"
        >
          <div class="flex items-center justify-between">
            <span class="text-label-sm uppercase text-primary">
              {activeTab === 'itra' ? 'Active ITRA Profile Preview' : 'Estimated Trail Profile Preview'}
            </span>
            {#if activeTab === 'road-estimate'}
              <span class="text-body-sm text-on-surface-variant">Riegel (1.06) + Trail Factor</span>
            {/if}
          </div>

          {#if livePreview}
            <div class="mt-3 grid grid-cols-3 gap-gutter-md">
              <div>
                <div class="text-label-sm uppercase text-on-surface-variant">
                  {activeTab === 'itra' ? 'ITRA PI' : 'Est. ITRA PI'}
                </div>
                <div class="mt-0.5 telemetry text-metric-lg text-primary">
                  {livePreview.itraIndex}
                </div>
              </div>

              <div>
                <div class="text-label-sm uppercase text-on-surface-variant">
                  Marathon Equiv.
                </div>
                <div class="mt-0.5 telemetry text-metric-lg text-telemetry-ink">
                  {livePreview.marathonEquivalentMinutes
                    ? formatDuration(livePreview.marathonEquivalentMinutes * 60)
                    : '—'}
                </div>
              </div>

              <div>
                <div class="text-label-sm uppercase text-on-surface-variant">
                  Base Effort/hr
                </div>
                <div class="mt-0.5 telemetry text-metric-lg text-telemetry-ink">
                  {livePreview.baseEffortKmPerHr.toFixed(2)} <span class="text-metric-sm">e-km/h</span>
                </div>
              </div>
            </div>
          {:else}
            <p class="mt-2 text-body-sm text-status-caution">
              Enter a valid time (at least 10:00) or ITRA PI (200–950) to preview your trail profile.
            </p>
          {/if}
        </div>

        <!-- Modal Footer Actions -->
        <div class="flex items-center justify-between border-t border-outline-variant pt-4">
          {#if initialProfile && onClear}
            <button
              type="button"
              onclick={onClear}
              class="rounded border border-status-danger px-3 py-1.5 text-label-md text-status-danger hover:bg-status-danger-bg transition-colors duration-state-change"
            >
              Clear Profile
            </button>
          {:else}
            <span></span>
          {/if}

          <div class="flex items-center gap-gutter-sm">
            <button
              type="button"
              onclick={onClose}
              class="rounded border border-outline-variant px-3.5 py-2 text-label-lg text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!livePreview}
              class="rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover disabled:opacity-45 transition-colors duration-state-change"
            >
              Apply Readiness Profile
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
{/if}
