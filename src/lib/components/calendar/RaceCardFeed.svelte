<script lang="ts">
  import type { Race, RaceCategory } from '../../types/domain.ts';
  import type { EnrichedRaceCategoryRow } from '../../engine/index.ts';
  import {
    formatCotMargin,
    formatCountdown,
    formatCurrency,
    formatDuration,
    formatElevation,
    formatMetric,
    groupRowsByMonthAndRace,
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

  const groupedMonths = $derived(groupRowsByMonthAndRace(rows));

  // Track which category pill is active on each race card
  let selectedCategoryByRace = $state<Record<string, string>>({});

  function activeRowForCard(
    raceId: string,
    cardRows: EnrichedRaceCategoryRow[],
  ): EnrichedRaceCategoryRow {
    const chosenId = selectedCategoryByRace[raceId];
    return cardRows.find((r) => r.category.id === chosenId) ?? cardRows[0]!;
  }

  function formatDateRange(start: string, end: string): string {
    const fmt = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      if (!y || !m || !d) return iso;
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    };
    return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
  }
</script>

{#if groupedMonths.length === 0}
  <section
    class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-10 text-center"
  >
    <span class="material-symbols-outlined text-[36px] text-on-surface-variant">search_off</span>
    <h3 class="mt-2 text-title-md text-on-surface">No matching trail races</h3>
    <p class="mt-1 text-body-md text-on-surface-variant">
      Adjust your region, distance bucket, readiness filter, or month selection to see events.
    </p>
  </section>
{:else}
  <div class="space-y-6 md:space-y-section">
    {#each groupedMonths as group (group.monthKey)}
      <section>
        <div
          class="sticky top-14 z-20 -mx-4 mb-3 flex items-center justify-between border-b border-outline-variant bg-surface/95 px-4 py-2 backdrop-blur md:-mx-page-margin md:px-page-margin"
        >
          <h2 class="text-title-md md:text-headline-md text-on-surface">{group.monthLabel}</h2>
          <span class="telemetry text-metric-sm text-on-surface-variant">
            {group.races.length} {group.races.length === 1 ? 'event' : 'events'}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-gutter-lg md:grid-cols-2 xl:grid-cols-3">
          {#each group.races as entry (entry.race.id)}
            {@const active = activeRowForCard(entry.race.id, entry.rows)}
            <article
              class="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4 hover:border-outline transition-colors duration-state-change"
            >
              <div>
                <!-- Card Top Metadata Strip -->
                <div class="flex items-start justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span
                      class="rounded-sm px-2 py-0.5 telemetry text-metric-sm {active.race.status === 'canceled'
                        ? 'bg-status-danger-bg text-status-danger'
                        : active.countdownDays < 0 || active.race.status === 'done'
                          ? 'bg-surface-container text-on-surface-variant'
                          : 'bg-secondary-container text-secondary-on-container'}"
                    >
                      {formatCountdown(active.countdownDays, active.race.status)}
                    </span>
                    <span
                      class="rounded-sm px-2 py-0.5 text-label-sm uppercase {statusPillClasses(active.race.status)}"
                    >
                      {statusLabel(active.race.status)}
                    </span>
                    <span
                      class="rounded-sm bg-surface-container-low dark:bg-surface-container px-2 py-0.5 text-label-sm text-on-surface-variant"
                    >
                      {active.race.region === 'indonesia' ? 'IDN' : 'ASIA UTMB'}
                    </span>
                  </div>

                  {#if active.readiness !== 'unknown'}
                    <span
                      class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-label-sm {readinessPillClasses(active.readiness)}"
                    >
                      <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(active.readiness)}"></span>
                      {readinessLabel(active.readiness)}
                    </span>
                  {/if}
                </div>

                <!-- Race Title & Location -->
                <button
                  type="button"
                  onclick={() => onInspectRace(active.race, active.category)}
                  class="mt-2.5 block text-left"
                >
                  <h3 class="text-title-md text-on-surface hover:text-primary transition-colors duration-state-change">
                    {active.race.name}
                  </h3>
                </button>
                <div class="mt-0.5 flex flex-wrap items-center gap-x-2 text-body-sm text-on-surface-variant">
                  <span>{formatDateRange(active.race.startDate, active.race.endDate)}</span>
                  <span>·</span>
                  <span>{active.race.location}</span>
                </div>

                <!-- Interactive Category Pills -->
                <div class="mt-3 flex flex-wrap items-center gap-1.5">
                  {#each entry.rows as catRow (catRow.category.id)}
                    <button
                      type="button"
                      onclick={() =>
                        (selectedCategoryByRace = {
                          ...selectedCategoryByRace,
                          [entry.race.id]: catRow.category.id,
                        })}
                      class="rounded-sm border px-2 py-0.5 telemetry text-metric-sm transition-colors duration-state-change {active.category.id === catRow.category.id
                        ? 'border-primary bg-secondary-container text-secondary-on-container'
                        : 'border-outline-variant bg-surface-container-low/60 dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
                    >
                      {catRow.category.label}
                    </button>
                  {/each}
                </div>

                <!-- Core Difficulty Telemetry Grid -->
                <div
                  class="mt-3 grid grid-cols-3 gap-gutter-sm rounded bg-surface-container-low dark:bg-surface-container p-2.5"
                >
                  <div>
                    <div class="text-label-sm uppercase text-on-surface-variant">Dist / +D</div>
                    <div class="telemetry text-metric-sm text-telemetry-ink">
                      {formatMetric(active.category.distanceKm, 1, ' km')}
                    </div>
                    <div class="telemetry text-body-sm text-on-surface-variant">
                      {formatElevation(active.category.elevationGainM, { signed: true })}
                    </div>
                  </div>

                  <div>
                    <div class="text-label-sm uppercase text-on-surface-variant">Effort-KM</div>
                    <div class="telemetry text-metric-sm text-telemetry-ink">
                      {formatMetric(active.metrics.effortKm, 1)}
                    </div>
                    <div class="telemetry text-body-sm text-on-surface-variant">
                      {formatMetric(active.metrics.verticalDensity, 0, ' m/km')}
                    </div>
                  </div>

                  <div>
                    <div class="text-label-sm uppercase text-on-surface-variant">COT / Rate</div>
                    <div class="telemetry text-metric-sm text-telemetry-ink">
                      {active.category.overallCotMinutes
                        ? formatDuration(active.category.overallCotMinutes * 60, { compact: true })
                        : '—'}
                    </div>
                    <div class="telemetry text-body-sm text-on-surface-variant">
                      {formatMetric(active.metrics.effortPerHr, 2, ' e/h')}
                    </div>
                  </div>
                </div>

                <!-- Badges Row: ITRA / UTMB / MT Level / DNF% -->
                <div class="mt-2.5 flex flex-wrap items-center gap-1.5 text-label-sm">
                  <span
                    class="rounded-sm border border-outline-variant px-1.5 py-0.5 telemetry text-on-surface-variant"
                  >
                    ITRA {active.category.itraPoints ?? '—'}
                  </span>
                  <span
                    class="rounded-sm border border-outline-variant px-1.5 py-0.5 telemetry text-on-surface-variant"
                  >
                    UTMB {active.category.utmbIndex ?? '—'}
                  </span>
                  <span
                    class="rounded-sm border border-outline-variant px-1.5 py-0.5 telemetry text-on-surface-variant"
                  >
                    MT {active.category.mtLevel ?? '—'}
                  </span>
                  <span
                    class="rounded-sm border border-outline-variant px-1.5 py-0.5 telemetry {active.metrics.dnfRatePercent !== null && active.metrics.dnfRatePercent >= 30
                      ? 'border-status-danger/60 text-status-danger'
                      : 'text-on-surface-variant'}"
                  >
                    DNF {formatMetric(active.metrics.dnfRatePercent, 0, '%')}
                  </span>
                </div>

                {#if active.assessment && active.assessment.predictedFinishSec !== null}
                  <div
                    class="mt-2.5 flex items-center justify-between gap-2 rounded border border-outline-variant/80 bg-surface-container-low/70 dark:bg-surface-container px-2.5 py-1.5 text-body-sm"
                  >
                    <span class="text-on-surface-variant">
                      Est. <strong class="telemetry text-telemetry-ink">{formatDuration(active.assessment.predictedFinishSec, { compact: true })}</strong>
                    </span>
                    <span
                      class="telemetry font-semibold {active.assessment.cotBufferMinutes === null
                        ? 'text-on-surface-variant'
                        : active.assessment.cotBufferMinutes < 0
                          ? 'text-status-danger'
                          : active.assessment.cotBufferMinutes < 45
                            ? 'text-status-caution'
                            : 'text-status-safe'}"
                    >
                      COT {active.assessment.cotBufferMinutes !== null
                        ? formatCotMargin(active.assessment.cotBufferMinutes * 60)
                        : '—'}
                    </span>
                  </div>
                {/if}
              </div>

              <!-- Card Footer Actions -->
              <div
                class="mt-4 flex items-center justify-between gap-2 border-t border-outline-variant pt-3"
              >
                <div class="telemetry text-metric-sm text-telemetry-ink">
                  {formatCurrency(active.category.fee, active.race.currency, true)}
                </div>

                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    onclick={() => onInspectRace(active.race, active.category)}
                    class="rounded border border-outline-variant px-2.5 py-1.5 text-label-md text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
                  >
                    Reality Check
                  </button>
                  <button
                    type="button"
                    onclick={() => onPlanRace(active.race, active.category)}
                    class="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-label-md text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
                  >
                    <span class="material-symbols-outlined text-[15px]" aria-hidden="true">route</span>
                    <span>Plan Race</span>
                  </button>
                </div>
              </div>
            </article>
          {/each}
        </div>
      </section>
    {/each}
  </div>
{/if}
