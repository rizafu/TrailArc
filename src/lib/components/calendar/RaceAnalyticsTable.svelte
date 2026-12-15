<script lang="ts">
  import type { Race, RaceCategory } from '../../types/domain.ts';
  import type {
    AnalyticsSortKey,
    EnrichedRaceCategoryRow,
    SortDirection,
  } from '../../engine/index.ts';
  import {
    formatCotMargin,
    formatCountdown,
    formatCurrency,
    formatDuration,
    formatElevation,
    formatMetric,
    sortRaceRows,
  } from '../../engine/index.ts';
  import {
    readinessDotClasses,
    readinessLabel,
    readinessPillClasses,
    statusLabel,
    statusPillClasses,
  } from './calendarBadges.ts';

  interface Props {
    rows: EnrichedRaceCategoryRow[];
    onInspectRace: (race: Race, category: RaceCategory) => void;
    onPlanRace: (race: Race, category: RaceCategory) => void;
  }

  let { rows, onInspectRace, onPlanRace }: Props = $props();

  let sortKey = $state<AnalyticsSortKey>('date');
  let sortDir = $state<SortDirection>('asc');

  const sortedRows = $derived(sortRaceRows(rows, sortKey, sortDir));

  function toggleSort(key: AnalyticsSortKey) {
    if (sortKey === key) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      sortKey = key;
      sortDir = key === 'date' || key === 'name' ? 'asc' : 'desc';
    }
  }

  function sortGlyph(key: AnalyticsSortKey): string {
    if (sortKey !== key) return '';
    return sortDir === 'asc' ? ' ↑' : ' ↓';
  }
</script>

<section
  class="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
>
  <div class="flex items-center justify-between border-b border-outline-variant px-4 py-3">
    <div>
      <h2 class="text-title-md text-on-surface">Trail Decision Matrix</h2>
      <p class="text-body-sm text-on-surface-variant">
        Click any column header to sort · Missing values display strictly as — · Click any row for Reality Check &amp; COT table
      </p>
    </div>
    <span class="telemetry text-metric-sm text-on-surface-variant">
      {sortedRows.length} categories
    </span>
  </div>

  <div class="overflow-x-auto">
    <table class="w-full border-collapse text-left">
      <thead>
        <tr
          class="border-b border-outline-variant bg-surface-container-low dark:bg-surface-container text-label-sm uppercase text-on-surface-variant"
        >
          <th class="px-3 py-2.5">
            <button type="button" onclick={() => toggleSort('name')} class="hover:text-on-surface">
              Race / Cat{sortGlyph('name')}
            </button>
          </th>
          <th class="px-2.5 py-2.5">
            <button type="button" onclick={() => toggleSort('date')} class="hover:text-on-surface">
              Date{sortGlyph('date')}
            </button>
          </th>
          <th class="px-2.5 py-2.5">Status</th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('distanceKm')} class="hover:text-on-surface">
              Dist{sortGlyph('distanceKm')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('elevationGainM')} class="hover:text-on-surface">
              +D{sortGlyph('elevationGainM')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('effortKm')} class="hover:text-on-surface">
              Eff-KM{sortGlyph('effortKm')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('effortPerHr')} class="hover:text-on-surface">
              Eff/hr{sortGlyph('effortPerHr')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('verticalDensity')} class="hover:text-on-surface">
              m/km{sortGlyph('verticalDensity')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('itraPoints')} class="hover:text-on-surface">
              ITRA{sortGlyph('itraPoints')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('mtLevel')} class="hover:text-on-surface">
              MT{sortGlyph('mtLevel')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('dnfRatePercent')} class="hover:text-on-surface">
              DNF%{sortGlyph('dnfRatePercent')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('fee')} class="hover:text-on-surface">
              Fee{sortGlyph('fee')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-right">
            <button type="button" onclick={() => toggleSort('feePerEffortKm')} class="hover:text-on-surface">
              Fee/eKM{sortGlyph('feePerEffortKm')}
            </button>
          </th>
          <th class="px-2.5 py-2.5 text-center">Ready</th>
          <th class="px-3 py-2.5 text-right">Action</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-outline-variant/60 text-body-md">
        {#if sortedRows.length === 0}
          <tr>
            <td colspan="15" class="px-4 py-8 text-center text-on-surface-variant">
              No race categories match the current filters.
            </td>
          </tr>
        {:else}
          {#each sortedRows as row (row.category.id)}
            <tr
              onclick={() => onInspectRace(row.race, row.category)}
              class="cursor-pointer hover:bg-surface-container-low/60 dark:hover:bg-surface-container-high/50"
            >
              <td class="px-3 py-2.5">
                <div class="flex items-center gap-1.5">
                  <span class="font-medium text-on-surface">{row.race.name}</span>
                  <span
                    class="rounded-sm bg-secondary-container px-1.5 py-0.5 telemetry text-metric-sm text-secondary-on-container"
                  >
                    {row.category.label}
                  </span>
                </div>
                <div class="text-body-sm text-on-surface-variant">
                  {row.race.location} · {row.race.province}
                </div>
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 telemetry text-metric-sm text-telemetry-ink">
                <div>{row.race.startDate}</div>
                <div class="text-body-sm text-on-surface-variant">
                  {formatCountdown(row.countdownDays, row.race.status)}
                </div>
              </td>

              <td class="px-2.5 py-2.5">
                <span
                  class="inline-flex rounded-sm px-1.5 py-0.5 text-label-sm uppercase {statusPillClasses(row.race.status)}"
                >
                  {statusLabel(row.race.status)}
                </span>
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatMetric(row.category.distanceKm, 1)}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatElevation(row.category.elevationGainM, { signed: true, unit: false })}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm font-semibold text-telemetry-ink">
                {formatMetric(row.metrics.effortKm, 1)}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                <div>{formatMetric(row.metrics.effortPerHr, 2)}</div>
                <div class="text-[11px] text-on-surface-variant">
                  {row.category.overallCotMinutes
                    ? formatDuration(row.category.overallCotMinutes * 60, { compact: true })
                    : '—'}
                </div>
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatMetric(row.metrics.verticalDensity, 0)}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {row.category.itraPoints ?? '—'}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {row.category.mtLevel ?? '—'}
              </td>

              <td
                class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm {row.metrics.dnfRatePercent !== null && row.metrics.dnfRatePercent >= 30
                  ? 'text-status-danger'
                  : 'text-telemetry-ink'}"
              >
                {formatMetric(row.metrics.dnfRatePercent, 0, '%')}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-telemetry-ink">
                {formatCurrency(row.category.fee, row.race.currency, true)}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-right telemetry text-metric-sm text-on-surface-variant">
                {formatCurrency(row.metrics.feePerEffortKm, row.race.currency, false)}
              </td>

              <td class="whitespace-nowrap px-2.5 py-2.5 text-center">
                {#if row.readiness !== 'unknown'}
                  <span
                    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-label-sm {readinessPillClasses(row.readiness)}"
                  >
                    <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(row.readiness)}"></span>
                    {readinessLabel(row.readiness)}
                  </span>
                  {#if row.assessment && row.assessment.predictedFinishSec !== null}
                    <div class="mt-0.5 telemetry text-[11px] text-on-surface-variant">
                      {formatDuration(row.assessment.predictedFinishSec, { compact: true })}
                      · {row.assessment.cotBufferMinutes !== null
                        ? formatCotMargin(row.assessment.cotBufferMinutes * 60)
                        : '—'}
                    </div>
                  {/if}
                {:else}
                  <span class="telemetry text-metric-sm text-on-surface-variant">—</span>
                {/if}
              </td>

              <td class="whitespace-nowrap px-3 py-2.5 text-right">
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    onPlanRace(row.race, row.category);
                  }}
                  class="rounded bg-primary px-2.5 py-1 text-label-sm text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
                >
                  Plan
                </button>
              </td>
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>
</section>
