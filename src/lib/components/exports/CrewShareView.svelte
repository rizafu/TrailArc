<script lang="ts">
  import type { CotStatus } from '../../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
    type CrewSharePayload,
  } from '../../engine/index.ts';

  interface Props {
    payload: CrewSharePayload;
    onDismiss: () => void;
  }

  let { payload, onDismiss }: Props = $props();

  function cotBadgeClasses(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'bg-status-safe-bg text-status-safe';
      case 'tight':
        return 'bg-status-caution-bg text-status-caution';
      case 'missed':
        return 'bg-status-danger-bg text-status-danger';
      default:
        return 'bg-sheet-alt text-ink-muted';
    }
  }
</script>

<section
  class="mb-6 overflow-hidden rounded-[2px] border border-ink bg-sheet"
>
  <div
    class="flex flex-col gap-3 border-b border-ink bg-sheet-alt px-5 py-4 md:flex-row md:items-center md:justify-between"
  >
    <div>
      <div class="flex items-center gap-2">
        <span
          class="rounded-[2px] bg-trail-emerald px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-white"
        >
          Read-Only Crew Sheet
        </span>
        {#if payload.bibNumber}
          <span class="font-mono text-xs font-semibold tabular-nums text-ink">
            BIB #{payload.bibNumber}
          </span>
        {/if}
      </div>
      <h2 class="mt-1 font-display text-2xl font-extrabold uppercase text-ink">{payload.planName}</h2>
      <div class="font-mono text-xs tabular-nums text-ink-muted">
        {formatMetric(payload.distanceKm, 1, ' km')} · {formatElevation(payload.elevationGainM, { signed: true })} · Flag-off {formatClockTime(payload.startTimeISO, 0)} · Goal {formatDuration(payload.targetTotalSec, { compact: true })} · Base {formatPace(payload.baseFlatPaceSecPerKm)}
      </div>
    </div>

    <button
      type="button"
      onclick={onDismiss}
      class="self-start rounded-[2px] border border-ink bg-sheet px-3 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 md:self-auto"
    >
      Exit Crew View
    </button>
  </div>

  <div class="overflow-x-auto">
    <table class="w-full border-collapse text-left">
      <thead>
        <tr
          class="border-b border-ink bg-sheet-alt font-mono text-[11px] uppercase text-ink-muted"
        >
          <th class="px-4 py-2.5">Checkpoint</th>
          <th class="px-3 py-2.5 text-right">KM</th>
          <th class="px-3 py-2.5 text-right">ETA</th>
          <th class="px-3 py-2.5 text-right">Rest</th>
          <th class="px-3 py-2.5 text-right">ETD</th>
          <th class="px-3 py-2.5 text-right">COT Margin</th>
          <th class="px-4 py-2.5">Crew / Drop-Bag Note</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-dashed divide-ink/20 text-sm">
        {#each payload.legs as leg, i (`${leg.name}-${i}`)}
          <tr>
            <td class="px-4 py-2.5 font-sans font-medium text-ink">{leg.name}</td>
            <td class="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
              {formatMetric(leg.km, 1)}
            </td>
            <td class="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-ink">
              {formatClockTime(payload.startTimeISO, leg.etaSec)}
            </td>
            <td class="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink-muted">
              {leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}
            </td>
            <td class="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
              {formatClockTime(payload.startTimeISO, leg.etdSec)}
            </td>
            <td class="px-3 py-2.5 text-right">
              <span
                class="inline-flex rounded-[2px] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums {cotBadgeClasses(leg.status)}"
              >
                {formatCotMargin(leg.marginSec)}
              </span>
            </td>
            <td class="px-4 py-2.5 font-sans text-xs text-ink-muted">
              {leg.note ?? '—'}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
