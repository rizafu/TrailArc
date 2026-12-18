<script lang="ts">
  import type { Race, RaceCategory, ReadinessLevel, SeasonRace } from '../../types/domain.ts';
  import {
    assessRaceReadiness,
    buildRaceIcs,
    computeCountdownDays,
    computeTrailMetrics,
    downloadTextFile,
    formatClockTime,
    formatCotMargin,
    formatCountdown,
    formatCurrency,
    formatDuration,
    formatElevation,
    formatMetric,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';
  import {
    readinessDotClasses,
    readinessLabel,
    readinessPillClasses,
    statusLabel,
    statusPillClasses,
  } from './calendarBadges.ts';

  interface Props {
    open: boolean;
    race: Race | null;
    initialCategoryId: string | null;
    profile: RunnerReadinessProfile | null;
    seasonRaces?: SeasonRace[];
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onPlanRace: (race: Race, category: RaceCategory) => void;
    onClose: () => void;
  }

  let {
    open,
    race,
    initialCategoryId,
    profile,
    seasonRaces = [],
    onToggleSeasonRace,
    onPlanRace,
    onClose,
  }: Props = $props();

  let activeCategoryId = $state<string | null>(null);

  $effect(() => {
    if (open && race) {
      activeCategoryId = initialCategoryId ?? race.categories[0]?.id ?? null;
    }
  });

  const activeCategory = $derived.by(() => {
    if (!race) return null;
    return race.categories.find((c) => c.id === activeCategoryId) ?? race.categories[0] ?? null;
  });

  const metrics = $derived(activeCategory ? computeTrailMetrics(activeCategory) : null);
  const assessment = $derived(
    activeCategory && profile ? assessRaceReadiness(profile, activeCategory) : null,
  );
  const readiness = $derived<ReadinessLevel>(
    !assessment ? 'unknown' : assessment.level === 'high-risk' ? 'risk' : assessment.level,
  );
  const countdown = $derived(race ? computeCountdownDays(race.startDate) : 0);
  const startTimeISO = $derived(
    race && activeCategory?.flagOffTime
      ? `${race.startDate}T${activeCategory.flagOffTime}:00+08:00`
      : null,
  );

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && race && activeCategory && metrics}
  <div
    class="fixed inset-0 z-50 flex justify-end bg-black/55"
    role="dialog"
    aria-modal="true"
    aria-labelledby="race-detail-title"
  >
    <div
      class="flex h-full w-full max-w-2xl flex-col border-l border-ink bg-sheet"
    >
      <!-- Drawer Header -->
      <div class="flex items-start justify-between gap-3 border-b border-ink bg-sheet-alt px-5 py-4 sm:px-6">
        <div>
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums {countdown >= 0 && countdown <= 21 && race.status !== 'done' && race.status !== 'canceled'
                ? 'bg-summit-orange text-white'
                : 'bg-ink text-white dark:bg-white dark:text-slate-950'}"
            >
              {formatCountdown(countdown, race.status)}
            </span>
            <span
              class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {statusPillClasses(race.status)}"
            >
              {statusLabel(race.status)}
            </span>
            {#if readiness !== 'unknown'}
              <span
                class="inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {readinessPillClasses(readiness)}"
              >
                <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(readiness)}"></span>
                {readinessLabel(readiness)}
              </span>
            {/if}
          </div>
          <h2
            id="race-detail-title"
            class="mt-2 font-display text-2xl font-extrabold uppercase leading-tight text-ink"
          >
            {race.name}
          </h2>
          <p class="mt-0.5 font-sans text-xs text-ink-muted">
            {race.startDate}{race.endDate !== race.startDate ? ` – ${race.endDate}` : ''} · {race.location} ({race.province})
          </p>
        </div>

        <button
          type="button"
          onclick={onClose}
          aria-label="Close event details"
          class="rounded-[2px] border border-ink/40 p-1 text-ink hover:border-ink"
        >
          <span class="material-symbols-outlined text-[20px]">close</span>
        </button>
      </div>

      <!-- Scrollable Body -->
      <div class="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
        <!-- Category Switcher -->
        <div class="flex flex-wrap items-center gap-1.5">
          {#each race.categories as cat (cat.id)}
            <button
              type="button"
              onclick={() => (activeCategoryId = cat.id)}
              class="rounded-[2px] border px-3 py-1 font-mono text-xs font-semibold tabular-nums transition-colors duration-100 {activeCategory.id === cat.id
                ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
                : 'border-ink/40 bg-sheet text-ink hover:border-ink'}"
            >
              {cat.label}
            </button>
          {/each}
        </div>

        <!-- Telemetry KPI Grid -->
        <div class="grid grid-cols-2 gap-gutter-sm sm:grid-cols-4">
          <div class="rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container p-3">
            <div class="text-label-sm uppercase text-on-surface-variant">Distance</div>
            <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
              {formatMetric(activeCategory.distanceKm, 1, ' km')}
            </div>
          </div>
          <div class="rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container p-3">
            <div class="text-label-sm uppercase text-on-surface-variant">Elevation (+D)</div>
            <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
              {formatElevation(activeCategory.elevationGainM, { signed: true })}
            </div>
          </div>
          <div class="rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container p-3">
            <div class="text-label-sm uppercase text-on-surface-variant">Effort-KM</div>
            <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
              {formatMetric(metrics.effortKm, 1)}
            </div>
            <div class="telemetry text-body-sm text-on-surface-variant">
              {formatMetric(metrics.verticalDensity, 0, ' m/km')}
            </div>
          </div>
          <div class="rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container p-3">
            <div class="text-label-sm uppercase text-on-surface-variant">COT / Tightness</div>
            <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
              {activeCategory.overallCotMinutes
                ? formatDuration(activeCategory.overallCotMinutes * 60, { compact: true })
                : '—'}
            </div>
            <div class="telemetry text-body-sm text-on-surface-variant">
              {formatMetric(metrics.effortPerHr, 2, ' e-km/h')}
            </div>
          </div>
        </div>

        <!-- Personal Readiness Assessment (when ITRA or Road PR profile is active) -->
        {#if assessment}
          <section class="rounded-md border border-primary/50 bg-secondary-container/25 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-title-md text-on-surface">Personal Readiness Projection</h3>
              <span
                class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-label-sm {readinessPillClasses(readiness)}"
              >
                <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(readiness)}"></span>
                {readinessLabel(readiness)}
              </span>
            </div>

            <div class="mt-3 grid grid-cols-3 gap-gutter-sm">
              <div>
                <div class="text-label-sm uppercase text-on-surface-variant">Predicted Finish</div>
                <div class="telemetry text-metric-md text-telemetry-ink">
                  {formatDuration(assessment.predictedFinishSec)}
                </div>
              </div>
              <div>
                <div class="text-label-sm uppercase text-on-surface-variant">Projected Rate</div>
                <div class="telemetry text-metric-md text-telemetry-ink">
                  {formatMetric(assessment.predictedEffortKmPerHr, 2, ' e-km/h')}
                </div>
              </div>
              <div>
                <div class="text-label-sm uppercase text-on-surface-variant">COT Buffer</div>
                <div
                  class="telemetry text-metric-md {assessment.cotBufferMinutes === null
                    ? 'text-on-surface-variant'
                    : assessment.cotBufferMinutes < 0
                      ? 'text-status-danger'
                      : assessment.cotBufferMinutes < 45
                        ? 'text-status-caution'
                        : 'text-status-safe'}"
                >
                  {assessment.cotBufferMinutes !== null
                    ? formatCotMargin(assessment.cotBufferMinutes * 60)
                    : '—'}
                </div>
              </div>
            </div>

            {#if assessment.reasons.length > 0}
              <ul class="mt-2.5 space-y-1 border-t border-outline-variant/60 pt-2.5 text-body-sm text-on-surface-variant">
                {#each assessment.reasons as reason (reason)}
                  <li>• {reason}</li>
                {/each}
              </ul>
            {/if}
          </section>
        {/if}

        <!-- Reality Check & Value Section -->
        <section class="rounded-md border border-outline-variant p-4">
          <h3 class="text-title-md text-on-surface">Reality Check &amp; Value Analysis</h3>
          <div class="mt-3 grid grid-cols-2 gap-gutter-md sm:grid-cols-3">
            <div>
              <div class="text-label-sm uppercase text-on-surface-variant">Historical DNF%</div>
              <div
                class="mt-0.5 telemetry text-metric-md {metrics.dnfRatePercent !== null && metrics.dnfRatePercent >= 30
                  ? 'text-status-danger'
                  : 'text-telemetry-ink'}"
              >
                {formatMetric(metrics.dnfRatePercent, 1, '%')}
              </div>
              <div class="telemetry text-body-sm text-on-surface-variant">
                {#if activeCategory.prevYearStats}
                  {activeCategory.prevYearStats.year}: {activeCategory.prevYearStats.finishers ?? '—'} fin / {activeCategory.prevYearStats.dnf ?? '—'} DNF
                {:else}
                  No prior-year data
                {/if}
              </div>
            </div>

            <div>
              <div class="text-label-sm uppercase text-on-surface-variant">ITRA / UTMB / MT</div>
              <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
                ITRA {activeCategory.itraPoints ?? '—'} · MT {activeCategory.mtLevel ?? '—'}
              </div>
              <div class="telemetry text-body-sm text-on-surface-variant">
                Min ITRA: {activeCategory.minItraScore ?? '—'} · UTMB {activeCategory.utmbIndex ?? '—'}
              </div>
            </div>

            <div>
              <div class="text-label-sm uppercase text-on-surface-variant">Fee &amp; Value</div>
              <div class="mt-0.5 telemetry text-metric-md text-telemetry-ink">
                {formatCurrency(activeCategory.fee, race.currency)}
              </div>
              <div class="telemetry text-body-sm text-on-surface-variant">
                {formatCurrency(metrics.feePerEffortKm, race.currency)} / e-KM · {formatCurrency(metrics.feePerCotHr, race.currency)} / COT h
              </div>
            </div>
          </div>
        </section>

        <!-- Official COT / COP Table -->
        <section class="overflow-hidden rounded-md border border-outline-variant">
          <div class="flex items-center justify-between border-b border-outline-variant bg-surface-container-low dark:bg-surface-container px-4 py-2.5">
            <h3 class="text-title-md text-on-surface">Official COT / COP Schedule</h3>
            <span class="telemetry text-body-sm text-on-surface-variant">
              Flag-off {activeCategory.flagOffTime ?? '—'}
            </span>
          </div>

          {#if activeCategory.officialWaypoints && activeCategory.officialWaypoints.length > 0}
            <table class="w-full border-collapse text-left">
              <thead>
                <tr class="border-b border-outline-variant text-label-sm uppercase text-on-surface-variant">
                  <th class="px-4 py-2">Checkpoint</th>
                  <th class="px-3 py-2 text-right">KM</th>
                  <th class="px-3 py-2 text-right">COT Elapsed</th>
                  <th class="px-3 py-2 text-right">COP Clock</th>
                  <th class="px-4 py-2 text-right">Est. Rest</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant/60 text-body-md">
                {#each activeCategory.officialWaypoints as wp (wp.name + wp.km)}
                  <tr>
                    <td class="px-4 py-2 font-medium text-on-surface">{wp.name}</td>
                    <td class="px-3 py-2 text-right telemetry text-metric-sm text-telemetry-ink">
                      {formatMetric(wp.km, 1)}
                    </td>
                    <td class="px-3 py-2 text-right telemetry text-metric-sm text-telemetry-ink">
                      {wp.cotMin ? formatDuration(wp.cotMin * 60, { compact: true }) : '—'}
                    </td>
                    <td class="px-3 py-2 text-right telemetry text-metric-sm text-telemetry-ink">
                      {wp.cotMin ? formatClockTime(startTimeISO, wp.cotMin * 60) : '—'}
                    </td>
                    <td class="px-4 py-2 text-right telemetry text-metric-sm text-on-surface-variant">
                      {wp.defaultRestSec > 0 ? `${Math.round(wp.defaultRestSec / 60)}m` : '—'}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else}
            <div class="px-4 py-6 text-center text-body-sm text-on-surface-variant">
              Official checkpoint COP table not published yet. You can still open Pace Studio and set custom COPs.
            </div>
          {/if}
        </section>

        <!-- Multi-Source Attribution & GPX Links -->
        <section class="rounded-md border border-outline-variant bg-surface-container-low/60 dark:bg-surface-container/60 p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-label-md uppercase tracking-wide text-on-surface-variant">
              Data Sources &amp; Links
            </h3>
            {#if race.verificationStatus || race.lastVerifiedAt}
              <span
                class="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 telemetry text-label-sm {race.verificationStatus === 'verified'
                  ? 'border-status-safe/40 bg-status-safe/10 text-status-safe'
                  : race.verificationStatus === 'partial'
                    ? 'border-status-warn/40 bg-status-warn/10 text-status-warn'
                    : 'border-outline-variant text-on-surface-variant'}"
              >
                <span class="material-symbols-outlined text-[14px]">
                  {race.verificationStatus === 'verified'
                    ? 'verified'
                    : race.verificationStatus === 'partial'
                      ? 'fact_check'
                      : 'help'}
                </span>
                <span>
                  {race.verificationStatus === 'verified'
                    ? 'Verified'
                    : race.verificationStatus === 'partial'
                      ? 'Partial'
                      : 'Unverified'}{race.lastVerifiedAt ? ` · ${race.lastVerifiedAt}` : ''}
                </span>
              </span>
            {/if}
          </div>

          {#if race.verificationNote}
            <p class="mt-1.5 text-body-sm text-on-surface-variant">
              {race.verificationNote}
            </p>
          {/if}

          <div class="mt-3 flex flex-wrap items-center gap-2 text-body-sm">
            {#if race.registrationUrl}
              <a
                href={race.registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
              >
                <span class="material-symbols-outlined text-[16px]">open_in_new</span>
                Official / Registration
              </a>
            {/if}
            {#if race.instagramUrl}
              <a
                href={race.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
              >
                <span class="material-symbols-outlined text-[16px]">photo_camera</span>
                Instagram
              </a>
            {/if}
            {#if activeCategory.itraUrl ?? race.itraUrl}
              <a
                href={activeCategory.itraUrl ?? race.itraUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
              >
                <span class="material-symbols-outlined text-[16px]">landscape</span>
                ITRA
              </a>
            {/if}
            {#if activeCategory.utmbUrl ?? race.utmbUrl}
              <a
                href={activeCategory.utmbUrl ?? race.utmbUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
              >
                <span class="material-symbols-outlined text-[16px]">public</span>
                UTMB World
              </a>
            {/if}
            {#if activeCategory.gpxSourceUrl}
              <a
                href={activeCategory.gpxSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
              >
                <span class="material-symbols-outlined text-[16px]">download</span>
                Official GPX Source
              </a>
            {/if}
            {#if race.sources && race.sources.length > 0}
              {#each race.sources as src (src.url + src.label)}
                {#if src.url !== race.registrationUrl && src.url !== race.instagramUrl && src.url !== race.itraUrl && src.url !== race.utmbUrl && src.url !== activeCategory.itraUrl && src.url !== activeCategory.utmbUrl && src.url !== activeCategory.gpxSourceUrl}
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
                  >
                    <span class="material-symbols-outlined text-[16px]">link</span>
                    {src.label}
                  </a>
                {/if}
              {/each}
            {/if}
            <button
              type="button"
              onclick={() =>
                downloadTextFile(
                  `${race.id}-${activeCategory.label.toLowerCase().replace(/\s+/g, '-')}.ics`,
                  buildRaceIcs(race, activeCategory),
                  'text/calendar;charset=utf-8',
                )}
              class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
            >
              <span class="material-symbols-outlined text-[16px]">event</span>
              Export .ICS
            </button>
          </div>
        </section>
      </div>

      <!-- Sticky Footer CTA -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant px-6 py-4">
        <div class="flex items-center gap-2">
          {#if onToggleSeasonRace}
            {@const inSeason = seasonRaces.some(
              (sr) => sr.raceId === race.id && sr.categoryId === activeCategory.id,
            )}
            <button
              type="button"
              onclick={() => onToggleSeasonRace(race.id, activeCategory.id)}
              class="inline-flex items-center gap-1.5 rounded border px-3.5 py-2 text-label-md transition-colors duration-state-change {inSeason
                ? 'border-primary bg-secondary-container text-secondary-on-container'
                : 'border-outline-variant text-on-surface hover:border-primary hover:text-primary'}"
            >
              <span class="material-symbols-outlined text-[17px]">
                {inSeason ? 'bookmark_added' : 'bookmark_add'}
              </span>
              <span>{inSeason ? 'In Season Arc' : 'Add to Season'}</span>
            </button>
          {/if}
        </div>
        <button
          type="button"
          onclick={() => onPlanRace(race, activeCategory)}
          class="inline-flex items-center gap-2 rounded bg-primary px-5 py-2.5 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">route</span>
          <span>Plan This Race</span>
        </button>
      </div>
    </div>
  </div>
{/if}
