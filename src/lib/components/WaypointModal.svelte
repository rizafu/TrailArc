<script lang="ts">
  import type { PlanWaypoint, WaypointType } from '../types/domain.ts';
  import { defaultRestSecondsForType, formatClockTime } from '../engine/index.ts';

  interface Props {
    open: boolean;
    mode: 'add' | 'edit';
    initialWaypoint: PlanWaypoint | null;
    maxKm: number;
    startTimeISO: string | null;
    onSave: (waypoint: PlanWaypoint) => void;
    onDelete?: (id: string) => void;
    onClose: () => void;
  }

  let {
    open,
    mode,
    initialWaypoint,
    maxKm,
    startTimeISO,
    onSave,
    onDelete,
    onClose,
  }: Props = $props();

  let name = $state('');
  let km = $state(0);
  let type = $state<WaypointType>('aid');
  let restMin = $state(5);
  let hasCot = $state(false);
  let cotHours = $state(4);
  let cotMins = $state(0);
  let note = $state('');

  const typeOptions: Array<{ value: WaypointType; label: string; icon: string }> = [
    { value: 'water', label: 'Water', icon: 'water_drop' },
    { value: 'aid', label: 'Aid', icon: 'local_cafe' },
    { value: 'drop_bag', label: 'Drop Bag', icon: 'backpack' },
    { value: 'crew', label: 'Crew', icon: 'groups' },
    { value: 'checkpoint', label: 'CP', icon: 'flag' },
  ];

  $effect(() => {
    if (!open || !initialWaypoint) return;
    name = initialWaypoint.name;
    km = Number(initialWaypoint.km.toFixed(2));
    type = initialWaypoint.type;
    restMin = Math.round(initialWaypoint.restSec / 60);
    if (initialWaypoint.cotMin !== null && initialWaypoint.cotMin > 0) {
      hasCot = true;
      cotHours = Math.floor(initialWaypoint.cotMin / 60);
      cotMins = Math.round(initialWaypoint.cotMin % 60);
    } else {
      hasCot = false;
      cotHours = Math.max(1, Math.round((initialWaypoint.km / Math.max(1, maxKm)) * 8));
      cotMins = 0;
    }
    note = initialWaypoint.note ?? '';
  });

  function selectType(nextType: WaypointType) {
    type = nextType;
    if (mode === 'add') {
      restMin = Math.round(defaultRestSecondsForType(nextType) / 60);
    }
  }

  const cotTotalMin = $derived(hasCot ? Math.max(1, cotHours * 60 + cotMins) : null);

  function handleSubmit(e: Event) {
    e.preventDefault();
    if (!initialWaypoint) return;
    const clampedKm = Math.max(0.05, Math.min(maxKm, Number(km) || 0.1));
    const trimmedName = name.trim() || `CP @ KM ${clampedKm.toFixed(1)}`;
    onSave({
      id: initialWaypoint.id,
      name: trimmedName,
      km: Number(clampedKm.toFixed(2)),
      type,
      restSec: Math.max(0, Math.round((Number(restMin) || 0) * 60)),
      cotMin: cotTotalMin,
      note: note.trim() || undefined,
    });
  }

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') {
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && initialWaypoint}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="waypoint-modal-title"
  >
    <div
      class="w-full max-w-md rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low transition-opacity duration-surface-enter ease-surface-enter"
    >
      <div class="flex items-center justify-between border-b border-outline-variant px-5 py-3.5">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
            {mode === 'add' ? 'add_location_alt' : 'edit_location_alt'}
          </span>
          <h2 id="waypoint-modal-title" class="text-title-md text-on-surface">
            {mode === 'add' ? 'Add Aid Station / Checkpoint' : 'Edit Checkpoint'}
          </h2>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label="Close modal"
          class="rounded p-1 text-on-surface-variant hover:bg-surface-container-low dark:hover:bg-surface-container hover:text-on-surface"
        >
          <span class="material-symbols-outlined text-[20px]">close</span>
        </button>
      </div>

      <form onsubmit={handleSubmit} class="space-y-4 p-5">
        <div class="grid grid-cols-3 gap-gutter-md">
          <div class="col-span-2">
            <label for="wp-name" class="block text-label-md text-on-surface-variant">
              Checkpoint Name
            </label>
            <input
              id="wp-name"
              type="text"
              required
              bind:value={name}
              placeholder="e.g. AS 2 Crater Rim"
              class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          <div>
            <label for="wp-km" class="block text-label-md text-on-surface-variant">
              Distance (km)
            </label>
            <input
              id="wp-km"
              type="number"
              min="0.1"
              max={maxKm.toFixed(2)}
              step="0.1"
              required
              bind:value={km}
              class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div>
          <span class="block text-label-md text-on-surface-variant">Station Type</span>
          <div
            class="mt-1 grid grid-cols-5 gap-1 rounded border border-outline-variant bg-surface-container p-1"
          >
            {#each typeOptions as opt (opt.value)}
              <button
                type="button"
                onclick={() => selectType(opt.value)}
                class="flex flex-col items-center justify-center gap-0.5 rounded-sm py-1.5 text-label-sm transition-colors duration-state-change {type === opt.value
                  ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary'
                  : 'text-on-surface-variant hover:text-on-surface'}"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {opt.icon}
                </span>
                <span>{opt.label}</span>
              </button>
            {/each}
          </div>
        </div>

        <div class="grid grid-cols-2 gap-gutter-md">
          <div>
            <label for="wp-rest" class="block text-label-md text-on-surface-variant">
              Planned Rest (min)
            </label>
            <input
              id="wp-rest"
              type="number"
              min="0"
              max="180"
              step="1"
              bind:value={restMin}
              class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
            />
          </div>

          <div>
            <div class="flex items-center justify-between">
              <label for="wp-cot-toggle" class="text-label-md text-on-surface-variant">
                Cut-Off Time
              </label>
              <input
                id="wp-cot-toggle"
                type="checkbox"
                bind:checked={hasCot}
                class="h-4 w-4 accent-primary"
              />
            </div>

            {#if hasCot}
              <div class="mt-1 flex items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  max="72"
                  bind:value={cotHours}
                  aria-label="COT hours from start"
                  class="w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-2 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <span class="text-body-sm text-on-surface-variant">h</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  bind:value={cotMins}
                  aria-label="COT minutes"
                  class="w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-2 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <span class="text-body-sm text-on-surface-variant">m</span>
              </div>
              {#if cotTotalMin !== null}
                <div class="mt-1 telemetry text-body-sm text-on-surface-variant">
                  Clock COT: {formatClockTime(startTimeISO, cotTotalMin * 60)}
                </div>
              {/if}
            {:else}
              <div
                class="mt-1 rounded border border-outline-variant/60 bg-surface-container-low dark:bg-surface-container px-3 py-2 text-body-sm text-on-surface-variant"
              >
                No COT enforced
              </div>
            {/if}
          </div>
        </div>

        <div>
          <label for="wp-note" class="block text-label-md text-on-surface-variant">
            Drop-Bag / Gear / Fueling Note
          </label>
          <input
            id="wp-note"
            type="text"
            bind:value={note}
            placeholder="e.g. Refill 2×500ml, pick up headlamp & dry socks"
            class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
          />
        </div>

        <div class="flex items-center justify-between border-t border-outline-variant pt-4">
          {#if mode === 'edit' && onDelete}
            <button
              type="button"
              onclick={() => onDelete(initialWaypoint.id)}
              class="inline-flex items-center gap-1 rounded border border-status-danger px-3 py-1.5 text-label-md text-status-danger hover:bg-status-danger-bg transition-colors duration-state-change"
            >
              <span class="material-symbols-outlined text-[16px]">delete</span>
              <span>Remove</span>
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
              class="rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
            >
              {mode === 'add' ? 'Add Checkpoint' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
{/if}
