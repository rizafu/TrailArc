<script lang="ts">
  import type { PlanWaypoint, WaypointType } from '../types/domain.ts';
  import {
    defaultRestSecondsForType,
    formatClockTime,
    formatDuration,
  } from '../engine/index.ts';

  interface Props {
    open: boolean;
    mode: 'add' | 'edit';
    initialWaypoint: PlanWaypoint | null;
    autoEnableCot?: boolean;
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
    autoEnableCot = false,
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
  let cotInputMode = $state<'elapsed' | 'clock'>('elapsed');
  let cotHours = $state(4);
  let cotMins = $state(0);
  let cotClockTime = $state('10:00');
  let cotDayOffset = $state(0);
  let note = $state('');

  const typeOptions: Array<{ value: WaypointType; label: string; icon: string }> = [
    { value: 'water', label: 'Water', icon: 'water_drop' },
    { value: 'aid', label: 'Aid', icon: 'local_cafe' },
    { value: 'drop_bag', label: 'Drop Bag', icon: 'backpack' },
    { value: 'crew', label: 'Crew', icon: 'groups' },
    { value: 'checkpoint', label: 'CP', icon: 'flag' },
  ];

  function parseStartMinutes(iso: string | null): number {
    if (!iso) return 6 * 60;
    const match = iso.match(/T(\d{2}):(\d{2})/);
    if (!match) return 6 * 60;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  const startMinOfDay = $derived(parseStartMinutes(startTimeISO));

  function syncClockFromElapsed(totalElapsedMin: number) {
    const absMin = startMinOfDay + Math.max(1, Math.round(totalElapsedMin));
    cotDayOffset = Math.max(0, Math.min(3, Math.floor(absMin / 1440)));
    const inDay = ((absMin % 1440) + 1440) % 1440;
    const hh = Math.floor(inDay / 60);
    const mm = inDay % 60;
    cotClockTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function syncElapsedFromClock(hhmm: string, dayOffset: number) {
    const parts = hhmm.split(':');
    if (parts.length < 2) return;
    const hh = Number(parts[0]);
    const mm = Number(parts[1]);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return;
    let targetAbsMin = dayOffset * 1440 + hh * 60 + mm;
    let elapsed = targetAbsMin - startMinOfDay;
    // If user picks a wall-clock time earlier than flag-off on Day 0, assume next day (+1d)
    if (elapsed <= 0 && dayOffset === 0) {
      cotDayOffset = 1;
      targetAbsMin += 1440;
      elapsed = targetAbsMin - startMinOfDay;
    }
    const safeElapsed = Math.max(1, Math.round(elapsed));
    cotHours = Math.floor(safeElapsed / 60);
    cotMins = safeElapsed % 60;
  }

  const isFinishWaypoint = $derived(
    initialWaypoint !== null && initialWaypoint.km >= maxKm - 0.05,
  );

  $effect(() => {
    if (!open || !initialWaypoint) return;
    name = initialWaypoint.name;
    km = Number(initialWaypoint.km.toFixed(2));
    type = initialWaypoint.type;
    restMin = Math.round(initialWaypoint.restSec / 60);
    cotInputMode = 'elapsed';

    if (initialWaypoint.cotMin !== null && initialWaypoint.cotMin > 0) {
      hasCot = true;
      cotHours = Math.floor(initialWaypoint.cotMin / 60);
      cotMins = Math.round(initialWaypoint.cotMin % 60);
      syncClockFromElapsed(initialWaypoint.cotMin);
    } else {
      hasCot = autoEnableCot;
      const defaultElapsedMin = Math.max(
        60,
        Math.round(((initialWaypoint.km / Math.max(1, maxKm)) * (maxKm * 18)) / 15) * 15,
      );
      cotHours = Math.floor(defaultElapsedMin / 60);
      cotMins = defaultElapsedMin % 60;
      syncClockFromElapsed(defaultElapsedMin);
    }
    note = initialWaypoint.note ?? '';
  });

  function selectType(nextType: WaypointType) {
    type = nextType;
    if (mode === 'add') {
      restMin = Math.round(defaultRestSecondsForType(nextType) / 60);
    }
  }

  function handleElapsedChange(nextH: number, nextM: number) {
    cotHours = Number.isFinite(nextH) ? Math.max(0, Math.min(96, Math.floor(nextH))) : 0;
    cotMins = Number.isFinite(nextM) ? Math.max(0, Math.min(59, Math.floor(nextM))) : 0;
    syncClockFromElapsed(cotHours * 60 + cotMins);
  }

  function handleClockChange(nextTime: string, nextDay: number) {
    cotClockTime = nextTime;
    cotDayOffset = Math.max(0, Math.min(3, Math.floor(nextDay)));
    syncElapsedFromClock(cotClockTime, cotDayOffset);
  }

  const cotTotalMin = $derived(hasCot ? Math.max(1, cotHours * 60 + cotMins) : null);

  function handleSubmit(e: Event) {
    e.preventDefault();
    if (!initialWaypoint) return;
    const clampedKm = isFinishWaypoint
      ? Number(maxKm.toFixed(2))
      : Math.max(0.05, Math.min(maxKm, Number(km) || 0.1));
    const trimmedName = name.trim() || `CP @ KM ${clampedKm.toFixed(1)}`;
    onSave({
      id: initialWaypoint.id,
      name: trimmedName,
      km: Number(clampedKm.toFixed(2)),
      type,
      restSec: isFinishWaypoint ? 0 : Math.max(0, Math.round((Number(restMin) || 0) * 60)),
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
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="waypoint-modal-title"
  >
    <div
      class="w-full max-w-md rounded-[2px] border border-ink bg-sheet transition-opacity duration-surface-enter ease-surface-enter"
    >
      <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-5 py-3.5">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[20px] text-summit-orange" aria-hidden="true">
            {mode === 'add' ? 'add_location_alt' : 'edit_location_alt'}
          </span>
          <h2
            id="waypoint-modal-title"
            class="font-display text-xl font-extrabold uppercase tracking-tight text-ink"
          >
            {#if isFinishWaypoint}
              Set Finish COT (Overall Cut-Off)
            {:else if mode === 'add'}
              Add Aid Station / Checkpoint
            {:else}
              Edit Checkpoint &amp; COP Time
            {/if}
          </h2>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label="Close modal"
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-ink/40 bg-sheet text-ink hover:border-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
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
              placeholder="e.g. WS4 Ranupane 2"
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
              disabled={isFinishWaypoint}
              bind:value={km}
              class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>

        {#if !isFinishWaypoint}
          <div class="grid grid-cols-3 gap-gutter-md">
            <div class="col-span-2">
              <span class="block text-label-md text-on-surface-variant">Station Type</span>
              <div
                class="mt-1 grid grid-cols-5 gap-1 rounded border border-outline-variant bg-surface-container p-1"
              >
                {#each typeOptions as opt (opt.value)}
                  <button
                    type="button"
                    onclick={() => selectType(opt.value)}
                    class="flex flex-col items-center justify-center gap-0.5 rounded-sm py-1 text-label-sm transition-colors duration-state-change {type === opt.value
                      ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary'
                      : 'text-on-surface-variant hover:text-on-surface'}"
                  >
                    <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                      {opt.icon}
                    </span>
                    <span class="text-[10px]">{opt.label}</span>
                  </button>
                {/each}
              </div>
            </div>

            <div>
              <label for="wp-rest" class="block text-label-md text-on-surface-variant">
                Rest (min)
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
          </div>
        {/if}

        <!-- Cut-Off Time (COP / COT) section supporting BOTH Elapsed H:MM and Wall-Clock HH:MM -->
        <div class="rounded border border-outline-variant bg-surface-container-low/60 dark:bg-surface-container p-3.5">
          <div class="flex items-center justify-between gap-2">
            <label for="wp-cot-toggle" class="flex cursor-pointer items-center gap-2 text-label-lg text-on-surface">
              <input
                id="wp-cot-toggle"
                type="checkbox"
                bind:checked={hasCot}
                class="h-4 w-4 accent-primary"
              />
              <span>{isFinishWaypoint ? 'Overall Race COT' : 'Cut-Off Time (COP / COT)'}</span>
            </label>

            {#if hasCot}
              <div
                class="flex items-center gap-1 rounded border border-outline-variant bg-surface-container p-0.5"
                role="group"
                aria-label="COP input mode"
              >
                <button
                  type="button"
                  onclick={() => (cotInputMode = 'elapsed')}
                  class="rounded-sm px-2 py-0.5 text-label-sm transition-colors duration-state-change {cotInputMode === 'elapsed'
                    ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                    : 'text-on-surface-variant'}"
                >
                  Elapsed
                </button>
                <button
                  type="button"
                  onclick={() => (cotInputMode = 'clock')}
                  class="rounded-sm px-2 py-0.5 text-label-sm transition-colors duration-state-change {cotInputMode === 'clock'
                    ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                    : 'text-on-surface-variant'}"
                >
                  Clock
                </button>
              </div>
            {/if}
          </div>

          {#if hasCot}
            {#if cotInputMode === 'elapsed'}
              <div class="mt-3 flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="96"
                  value={cotHours}
                  oninput={(e) =>
                    handleElapsedChange(Number((e.currentTarget as HTMLInputElement).value), cotMins)}
                  aria-label="COT hours from flag-off"
                  class="w-20 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-md text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <span class="text-body-sm text-on-surface-variant">hours</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  value={cotMins}
                  oninput={(e) =>
                    handleElapsedChange(cotHours, Number((e.currentTarget as HTMLInputElement).value))}
                  aria-label="COT minutes"
                  class="w-20 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-right telemetry text-metric-md text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <span class="text-body-sm text-on-surface-variant">min</span>
              </div>
              {#if cotTotalMin !== null}
                <div class="mt-2 telemetry text-body-sm text-on-surface-variant">
                  Wall-clock cut-off:
                  <strong class="text-on-surface">
                    {formatClockTime(startTimeISO, cotTotalMin * 60)}
                  </strong>
                  (from flag-off {formatClockTime(startTimeISO, 0)})
                </div>
              {/if}
            {:else}
              <div class="mt-3 flex items-center gap-2">
                <input
                  type="time"
                  value={cotClockTime}
                  oninput={(e) =>
                    handleClockChange((e.currentTarget as HTMLInputElement).value, cotDayOffset)}
                  aria-label="COP wall-clock time"
                  class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 telemetry text-metric-md text-telemetry-ink focus:border-primary focus:outline-none"
                />
                <select
                  value={cotDayOffset}
                  onchange={(e) =>
                    handleClockChange(cotClockTime, Number((e.currentTarget as HTMLSelectElement).value))}
                  aria-label="COP race day"
                  class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
                >
                  <option value={0}>Day 1 (+0d)</option>
                  <option value={1}>Day 2 (+1d)</option>
                  <option value={2}>Day 3 (+2d)</option>
                </select>
              </div>
              {#if cotTotalMin !== null}
                <div class="mt-2 telemetry text-body-sm text-on-surface-variant">
                  Elapsed from flag-off:
                  <strong class="text-on-surface">
                    {formatDuration(cotTotalMin * 60, { compact: true })}
                  </strong>
                </div>
              {/if}
            {/if}
          {:else}
            <p class="mt-1.5 text-body-sm text-on-surface-variant">
              Enable to enter elapsed cut-off (e.g. 14h 00m) or organizer wall-clock COP (e.g. 14:00).
            </p>
          {/if}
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
          {#if mode === 'edit' && !isFinishWaypoint && onDelete}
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
