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
        return 'bg-surface-container text-on-surface-variant';
    }
  }
</script>

<section
  class="mb-6 overflow-hidden rounded-md border-2 border-primary bg-surface-container-lowest dark:bg-surface-container-low"
>
  <div
    class="flex flex-col gap-3 border-b border-outline-variant bg-secondary-container/40 px-5 py-4 md:flex-row md:items-center md:justify-between"
  >
    <div>
      <div class="flex items-center gap-2">
        <span
          class="rounded-sm bg-primary px-2 py-0.5 text-label-sm uppercase text-primary-on"
        >
          Read-Only Crew Sheet
        </span>
        {#if payload.bibNumber}
          <span class="telemetry text-metric-sm font-bold text-on-surface">
            BIB #{payload.bibNumber}
          </span>
        {/if}
      </div>
      <h2 class="mt-1 text-headline-md text-on-surface">{payload.planName}</h2>
      <div class="telemetry text-body-sm text-on-surface-variant">
        {formatMetric(payload.distanceKm, 1, ' km')} · {formatElevation(payload.elevationGainM, { signed: true })} · Flag-off {formatClockTime(payload.startTimeISO, 0)} · Goal {formatDuration(payload.targetTotalSec)} · Base {formatPace(payload.baseFlatPaceSecPerKm)}
      </div>
    </div>

    <button
      type="button"
      onclick={onDismiss}
      class="self-start rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container px-3 py-1.5 text-label-md text-on-surface hover:border-primary md:self-auto"
    >
      Exit Crew View
    </button>
  </div>

  <div class="overflow-x-auto">
    <table class="w-full border-collapse text-left">
      <thead>
        <tr
          class="border-b border-outline-variant bg-surface-container-low dark:bg-surface-container text-label-sm uppercase text-on-surface-variant"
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
      <tbody class="divide-y divide-outline-variant/60 text-body-md">
        {#each payload.legs as leg, i (`${leg.name}-${i}`)}
          <tr>
            <td class="px-4 py-2.5 font-medium text-on-surface">{leg.name}</td>
            <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
              {formatMetric(leg.km, 1)}
            </td>
            <td class="px-3 py-2.5 text-right telemetry text-metric-md text-telemetry-ink">
              {formatClockTime(payload.startTimeISO, leg.etaSec)}
            </td>
            <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-on-surface-variant">
              {leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}
            </td>
            <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
              {formatClockTime(payload.startTimeISO, leg.etdSec)}
            </td>
            <td class="px-3 py-2.5 text-right">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 telemetry text-metric-sm {cotBadgeClasses(leg.status)}"
              >
                {formatCotMargin(leg.marginSec)}
              </span>
            </td>
            <td class="px-4 py-2.5 text-body-sm text-on-surface-variant">
              {leg.note ?? '—'}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
