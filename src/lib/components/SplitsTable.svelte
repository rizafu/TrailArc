<script lang="ts">
  import type { CotStatus, PaceStrategyResult, WaypointType } from '../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatGrade,
    formatMetric,
    formatPace,
  } from '../engine/index.ts';

  interface Props {
    result: PaceStrategyResult | null;
    startTimeISO: string;
    isParsing: boolean;
    onUpdateRest: (waypointId: string, restMinutes: number) => void;
    onAddCheckpoint: () => void;
    onEditCheckpoint: (waypointId: string, focusCot?: boolean) => void;
    onEditFinishCot: () => void;
    onHoverKm: (km: number | null) => void;
  }

  let {
    result,
    startTimeISO,
    isParsing,
    onUpdateRest,
    onAddCheckpoint,
    onEditCheckpoint,
    onEditFinishCot,
    onHoverKm,
  }: Props = $props();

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

  function cotDotClasses(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'bg-status-safe';
      case 'tight':
        return 'bg-status-caution';
      case 'missed':
        return 'bg-status-danger';
      default:
        return 'bg-outline';
    }
  }

  function typeTag(type: WaypointType | 'finish'): string {
    switch (type) {
      case 'water':
        return 'WS';
      case 'aid':
        return 'AS';
      case 'drop_bag':
        return 'DB';
      case 'crew':
        return 'CREW';
      case 'checkpoint':
        return 'CP';
      case 'finish':
        return 'FIN';
    }
  }
</script>

<section
  class="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
>
  <div class="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
    <div>
      <h2 class="text-title-md text-on-surface">Aid-Station Splits &amp; COP / COT Margins</h2>
      <p class="text-body-sm text-on-surface-variant">
        Click any <strong>+ Set COP</strong> or margin badge to set Elapsed or Clock cut-off · COT margin = COT − ETD
      </p>
    </div>

    <button
      type="button"
      onclick={onAddCheckpoint}
      class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container px-2.5 py-1.5 text-label-md text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container-high transition-colors duration-state-change"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">add_location_alt</span>
      <span>Add Checkpoint</span>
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
          <th class="px-3 py-2.5 text-right">+D</th>
          <th class="px-3 py-2.5 text-right">Pace</th>
          <th class="px-3 py-2.5 text-right">ETA</th>
          <th class="px-3 py-2.5 text-right">Rest (m)</th>
          <th class="px-3 py-2.5 text-right">ETD</th>
          <th class="px-3 py-2.5 text-right">COP / COT</th>
          <th class="px-3 py-2.5 text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody class="divide-y divide-outline-variant/60 text-body-md">
        {#if result && result.feasible}
          {#each result.legs as leg (leg.index)}
            {@const isFinishRow = leg.index === result.legs.length - 1}
            <tr
              onmouseenter={() => onHoverKm(leg.toKm)}
              onmouseleave={() => onHoverKm(null)}
              class="hover:bg-surface-container-low/60 dark:hover:bg-surface-container-high/50"
            >
              <td class="px-4 py-2.5">
                <div class="flex items-center gap-1.5">
                  <span
                    class="inline-flex rounded-sm bg-secondary-container px-1.5 py-0.5 text-label-sm text-secondary-on-container"
                  >
                    {isFinishRow ? 'FIN' : typeTag(leg.waypointType)}
                  </span>
                  <span class="font-medium text-on-surface">{leg.toName}</span>
                </div>
                <div class="mt-0.5 text-body-sm text-on-surface-variant">
                  Leg {leg.index + 1} · {formatMetric(leg.distKm, 1, ' km')} · {formatGrade(leg.avgGrade)}
                  {#if leg.hasLockedOverride}
                    · <span class="text-status-caution font-medium">Locked</span>
                  {:else if leg.avgTerrainMult > 1.01}
                    · Terrain ×{leg.avgTerrainMult.toFixed(2)}
                  {/if}
                </div>
              </td>
              <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatMetric(leg.toKm, 1)}
              </td>
              <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatElevation(leg.gainM, { signed: true, unit: false })}
              </td>
              <td class="px-3 py-2.5 text-right telemetry text-metric-md text-telemetry-ink">
                {formatPace(leg.avgPaceSecPerKm, false)}
              </td>
              <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                <div>{formatClockTime(startTimeISO, leg.arrivalSec)}</div>
                <div class="text-body-sm text-on-surface-variant">
                  {formatDuration(leg.arrivalSec, { compact: true })}
                </div>
              </td>
              <td class="px-3 py-2.5 text-right">
                {#if leg.waypointId && !isFinishRow}
                  <input
                    type="number"
                    min="0"
                    max="180"
                    step="1"
                    value={Math.round(leg.restSec / 60)}
                    oninput={(e) =>
                      onUpdateRest(
                        leg.waypointId!,
                        Number((e.currentTarget as HTMLInputElement).value),
                      )}
                    aria-label={`Rest minutes at ${leg.toName}`}
                    class="w-16 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
                  />
                {:else}
                  <span class="telemetry text-metric-sm text-on-surface-variant">—</span>
                {/if}
              </td>
              <td class="px-3 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatClockTime(startTimeISO, leg.departureSec)}
              </td>
              <td class="px-3 py-2.5 text-right">
                {#if leg.cotStatus !== 'none' && leg.cotSec !== null}
                  <button
                    type="button"
                    onclick={() =>
                      leg.waypointId ? onEditCheckpoint(leg.waypointId, true) : onEditFinishCot()}
                    title="Click to edit COP / COT time"
                    class="inline-flex flex-col items-end gap-0.5 hover:opacity-85 transition-opacity duration-state-change"
                  >
                    <span
                      class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 telemetry text-metric-sm {cotBadgeClasses(leg.cotStatus)}"
                    >
                      <span class="h-1.5 w-1.5 rounded-full {cotDotClasses(leg.cotStatus)}"></span>
                      {formatCotMargin(leg.cotMarginSec)}
                    </span>
                    <span class="telemetry text-[11px] text-on-surface-variant">
                      {formatClockTime(startTimeISO, leg.cotSec)} · {formatDuration(leg.cotSec, { compact: true })}
                    </span>
                  </button>
                {:else}
                  <button
                    type="button"
                    onclick={() =>
                      leg.waypointId ? onEditCheckpoint(leg.waypointId, true) : onEditFinishCot()}
                    class="inline-flex items-center gap-1 rounded border border-dashed border-outline-variant px-2 py-1 text-label-sm text-on-surface-variant hover:border-primary hover:text-primary transition-colors duration-state-change"
                  >
                    <span class="material-symbols-outlined text-[13px]" aria-hidden="true">timer</span>
                    <span>{isFinishRow ? '+ Set COT' : '+ Set COP'}</span>
                  </button>
                {/if}
              </td>
              <td class="px-3 py-2.5 text-right">
                <button
                  type="button"
                  onclick={() =>
                    leg.waypointId ? onEditCheckpoint(leg.waypointId, false) : onEditFinishCot()}
                  aria-label={isFinishRow ? 'Edit Finish COT' : `Edit ${leg.toName}`}
                  class="rounded p-1 text-on-surface-variant hover:bg-surface-container dark:hover:bg-surface-container-high hover:text-on-surface transition-colors duration-state-change"
                >
                  <span class="material-symbols-outlined text-[18px]">edit</span>
                </button>
              </td>
            </tr>
          {/each}
        {:else}
          <tr>
            <td colspan="9" class="px-4 py-8 text-center text-body-md text-on-surface-variant">
              {#if isParsing}
                Preprocessing GPX track in Web Worker…
              {:else if result && !result.feasible}
                {result.warnings[0] ?? 'Target finish time is not feasible with current rest stops.'}
              {:else}
                Drop a .gpx file or choose a demo route above to compute pace splits.
              {/if}
            </td>
          </tr>
        {/if}
      </tbody>
    </table>
  </div>
</section>
