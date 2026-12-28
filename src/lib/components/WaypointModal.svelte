<script lang="ts">
  import type { PlanWaypoint, WaypointType } from '../types/domain.ts';
  import {
    defaultRestSecondsForType,
    formatClockTime,
    formatDuration,
  } from '../engine/index.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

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
    initialWaypoint !== null && initialWaypoint.km >= maxKm - 0.15,
  );

  $effect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  });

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
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="ta-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="waypoint-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div class="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-outline-variant bg-sheet">
      <div class="flex shrink-0 items-center justify-between border-b border-grid-line bg-sheet-alt px-4 py-3 sm:px-5">
        <div class="flex items-center gap-2 min-w-0">
          <span class="material-symbols-outlined shrink-0 text-[20px] text-trail-emerald" aria-hidden="true">
            {mode === 'add' ? 'add_location_alt' : 'edit_location_alt'}
          </span>
          <h2
            id="waypoint-modal-title"
            class="truncate font-display text-xl font-extrabold uppercase tracking-tight text-ink"
          >
            {#if isFinishWaypoint}
              {localeStore.t('Set Finish COT', 'Atur COT Finis')}
            {:else if mode === 'add'}
              {localeStore.t('Add Checkpoint', 'Tambah Checkpoint')}
            {:else}
              {localeStore.t('Edit Checkpoint', 'Edit Checkpoint')}
            {/if}
          </h2>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label={localeStore.t('Close modal', 'Tutup modal')}
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <form onsubmit={handleSubmit} class="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        <div>
          <label
            for="wp-name"
            class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
          >
            {localeStore.t('Checkpoint Name', 'Nama Checkpoint')}
          </label>
          <input
            id="wp-name"
            type="text"
            required
            bind:value={name}
            placeholder={localeStore.t('e.g. WS4 Ranupane 2', 'mis. WS4 Ranupane 2')}
            class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs font-medium text-ink focus:border-trail-emerald focus:outline-none"
          />
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label
              for="wp-km"
              class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
            >
              {localeStore.t('Distance (km)', 'Jarak (km)')}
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
              class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none disabled:opacity-55"
            />
          </div>

          {#if !isFinishWaypoint}
            <div>
              <label
                for="wp-rest"
                class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                {localeStore.t('Rest (min)', 'Istirahat (mnt)')}
              </label>
              <input
                id="wp-rest"
                type="number"
                min="0"
                max="180"
                step="1"
                bind:value={restMin}
                class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
              />
            </div>
          {/if}
        </div>

        {#if !isFinishWaypoint}
          <div>
            <span class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              {localeStore.t('Station Type', 'Tipe Pos')}
            </span>
            <div
              class="mt-1 grid grid-cols-5 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
            >
              {#each typeOptions as opt (opt.value)}
                <button
                  type="button"
                  onclick={() => selectType(opt.value)}
                  class="flex flex-col items-center justify-center gap-0.5 rounded py-1.5 transition-colors duration-100 {type === opt.value
                    ? 'bg-trail-emerald text-white'
                    : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {opt.icon}
                  </span>
                  <span class="whitespace-nowrap font-sans text-[9px] font-semibold uppercase">
                    {opt.value === 'water'
                      ? localeStore.t('Water', 'Air')
                      : opt.value === 'aid'
                        ? 'Aid'
                        : opt.value === 'drop_bag'
                          ? 'Drop Bag'
                          : opt.value === 'crew'
                            ? localeStore.t('Crew', 'Kru')
                            : 'CP'}
                  </span>
                </button>
              {/each}
            </div>
          </div>
        {/if}

        <!-- Cut-Off Time (COT / COP) supporting Elapsed H:MM and Wall-Clock HH:MM -->
        <div class="rounded-md border border-outline-variant bg-sheet-alt p-3">
          <div class="flex items-center justify-between gap-2">
            <label
              for="wp-cot-toggle"
              class="flex cursor-pointer items-center gap-2 font-sans text-xs font-semibold text-ink"
            >
              <input
                id="wp-cot-toggle"
                type="checkbox"
                bind:checked={hasCot}
                class="h-4 w-4 accent-trail-emerald"
              />
              <span>{isFinishWaypoint ? localeStore.t('Overall Race COT', 'COT Total Lomba') : localeStore.t('Cut-Off Time (COT)', 'Batas Waktu (COT)')}</span>
            </label>

            {#if hasCot}
              <div
                class="inline-grid grid-cols-2 rounded-md border border-outline-variant bg-sheet p-0.5"
                role="group"
                aria-label={localeStore.t('COT input mode', 'Mode input COT')}
              >
                <button
                  type="button"
                  onclick={() => (cotInputMode = 'elapsed')}
                  class="rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase transition-colors duration-100 {cotInputMode === 'elapsed'
                    ? 'bg-trail-emerald text-white'
                    : 'text-ink-muted hover:text-ink'}"
                >
                  {localeStore.t('Elapsed', 'Durasi')}
                </button>
                <button
                  type="button"
                  onclick={() => (cotInputMode = 'clock')}
                  class="rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase transition-colors duration-100 {cotInputMode === 'clock'
                    ? 'bg-trail-emerald text-white'
                    : 'text-ink-muted hover:text-ink'}"
                >
                  {localeStore.t('Clock', 'Jam')}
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
                  class="w-20 rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 text-right font-mono text-sm font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
                />
                <span class="font-sans text-xs text-ink-muted">{localeStore.t('hours', 'jam')}</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  value={cotMins}
                  oninput={(e) =>
                    handleElapsedChange(cotHours, Number((e.currentTarget as HTMLInputElement).value))}
                  aria-label="COT minutes"
                  class="w-20 rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 text-right font-mono text-sm font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
                />
                <span class="font-sans text-xs text-ink-muted">{localeStore.t('min', 'mnt')}</span>
              </div>
              {#if cotTotalMin !== null}
                <div class="mt-2 font-mono text-[11px] tabular-nums text-ink-muted">
                  {localeStore.t('Wall-clock cut-off:', 'Batas waktu jam:')}
                  <strong class="text-ink">
                    {formatClockTime(startTimeISO, cotTotalMin * 60)}
                  </strong>
                  ({localeStore.t('from flag-off', 'dari flag-off')} {formatClockTime(startTimeISO, 0)})
                </div>
              {/if}
            {:else}
              <div class="mt-3 flex items-center gap-2">
                <input
                  type="time"
                  value={cotClockTime}
                  oninput={(e) =>
                    handleClockChange((e.currentTarget as HTMLInputElement).value, cotDayOffset)}
                  aria-label="COT wall-clock time"
                  class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
                />
                <select
                  value={String(cotDayOffset)}
                  onchange={(e) =>
                    handleClockChange(cotClockTime, Number((e.currentTarget as HTMLSelectElement).value))}
                  aria-label="COT race day"
                  class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
                >
                  <option value="0">{localeStore.t('Day 1 (+0d)', 'Hari 1 (+0h)')}</option>
                  <option value="1">{localeStore.t('Day 2 (+1d)', 'Hari 2 (+1h)')}</option>
                  <option value="2">{localeStore.t('Day 3 (+2d)', 'Hari 3 (+2h)')}</option>
                  <option value="3">{localeStore.t('Day 4 (+3d)', 'Hari 4 (+3h)')}</option>
                </select>
              </div>
              {#if cotTotalMin !== null}
                <div class="mt-2 font-mono text-[11px] tabular-nums text-ink-muted">
                  {localeStore.t('Elapsed from flag-off:', 'Durasi dari flag-off:')}
                  <strong class="text-ink">
                    {formatDuration(cotTotalMin * 60, { compact: true })}
                  </strong>
                </div>
              {/if}
            {/if}
          {:else}
            <p class="mt-1.5 font-sans text-xs text-ink-muted">
              {localeStore.t(
                'Enable to enter elapsed cut-off (e.g. 14h 00m) or organizer wall-clock COT (e.g. 14:00).',
                'Aktifkan untuk mengisi batas durasi (mis. 14j 00m) atau jam cut-off penyelenggara (mis. 14:00).',
              )}
            </p>
          {/if}
        </div>

        <div>
          <label
            for="wp-note"
            class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
          >
            {localeStore.t('Drop-Bag / Gear / Fueling Note', 'Catatan Drop-Bag / Gear / Nutrisi')}
          </label>
          <input
            id="wp-note"
            type="text"
            bind:value={note}
            placeholder={localeStore.t('e.g. Refill 2×500ml, pick up headlamp & dry socks', 'mis. Isi ulang 2×500ml, ambil headlamp & kaus kaki kering')}
            class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
          />
        </div>

        <div class="flex items-center justify-between border-t border-grid-line pt-4">
          {#if mode === 'edit' && !isFinishWaypoint && onDelete}
            <button
              type="button"
              onclick={() => onDelete(initialWaypoint.id)}
              class="inline-flex items-center gap-1 rounded-md border border-danger-red/40 px-3 py-2 font-sans text-xs font-semibold text-danger-red hover:bg-status-danger-bg transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">delete</span>
              <span>{localeStore.t('Remove', 'Hapus')}</span>
            </button>
          {:else}
            <span></span>
          {/if}

          <div class="flex items-center gap-2">
            <button
              type="button"
              onclick={onClose}
              class="rounded-md border border-outline-variant bg-sheet px-3.5 py-2 font-sans text-xs font-semibold text-ink hover:border-ink/40 transition-colors duration-100"
            >
              {localeStore.t('Cancel', 'Batal')}
            </button>
            <button
              type="submit"
              class="rounded-md bg-trail-emerald px-4 py-2 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
            >
              {mode === 'add' ? localeStore.t('Add Checkpoint', 'Tambah Checkpoint') : localeStore.t('Save Changes', 'Simpan Perubahan')}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
{/if}
