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
  import {
    buildGpxSubmissionUrl,
    buildRealGpxSparkline,
    type GpxProfileMap,
  } from './sparkline.ts';

  interface Props {
    open: boolean;
    race: Race | null;
    initialCategoryId: string | null;
    gpxProfiles?: GpxProfileMap;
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
    gpxProfiles = {},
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
  const gpxSpark = $derived(
    race && activeCategory
      ? buildRealGpxSparkline(race.id, activeCategory, gpxProfiles, 480, 72)
      : null,
  );

  const ratingTokens = $derived.by(() => {
    if (!activeCategory) return [];
    const tokens: string[] = [];
    if (activeCategory.itraPoints !== null && activeCategory.itraPoints !== undefined) {
      tokens.push(`ITRA ${activeCategory.itraPoints}`);
    }
    if (activeCategory.mtLevel !== null && activeCategory.mtLevel !== undefined) {
      tokens.push(`MT ${activeCategory.mtLevel}`);
    }
    if (activeCategory.utmbIndex) {
      tokens.push(`UTMB ${activeCategory.utmbIndex}`);
    }
    if (activeCategory.minItraScore !== null && activeCategory.minItraScore !== undefined) {
      tokens.push(`Min PI ${activeCategory.minItraScore}`);
    }
    return tokens;
  });

  const hasDnfStats = $derived(
    Boolean(metrics && metrics.dnfRatePercent !== null && Number.isFinite(metrics.dnfRatePercent)),
  );
  const hasFeeData = $derived(
    Boolean(activeCategory && activeCategory.fee !== null && activeCategory.fee !== undefined && activeCategory.fee >= 0),
  );
  const hasRealitySection = $derived(hasDnfStats || ratingTokens.length > 0 || hasFeeData);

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
    <!-- Clickable Backdrop Overlay -->
    <button
      type="button"
      tabindex="-1"
      aria-label="Close event details overlay"
      onclick={onClose}
      class="flex-1 cursor-default bg-transparent focus:outline-none"
    ></button>

    <div
      class="flex h-full w-full max-w-2xl flex-col border-l border-ink bg-sheet"
    >
      <!-- Drawer Header -->
      <div class="flex items-start justify-between gap-3 border-b border-ink bg-sheet-alt px-5 py-4 sm:px-6">
        <div>
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums {race.status === 'canceled'
                ? 'bg-danger-red text-white'
                : countdown < 0 || race.status === 'done'
                  ? 'border border-ink/30 bg-sheet text-ink-muted'
                  : countdown <= 21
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
            {#if activeCategory.gpxUrl}
              <span
                class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald"
              >
                GPX READY
              </span>
            {/if}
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
            class="mt-2 font-display text-2xl sm:text-3xl font-extrabold uppercase leading-[1.06] tracking-tight text-ink"
          >
            {race.name}
          </h2>
          <p class="mt-1 font-sans text-xs text-ink-muted">
            {race.startDate}{race.endDate !== race.startDate ? ` – ${race.endDate}` : ''} · {race.location} ({race.province})
          </p>
        </div>

        <button
          type="button"
          onclick={onClose}
          aria-label="Close event details"
          class="rounded-[2px] border border-ink/40 bg-sheet p-1.5 text-ink hover:border-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>

      <!-- Scrollable Body -->
      <div class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        <!-- Category Switcher -->
        <div class="flex flex-wrap items-center gap-1.5">
          {#each race.categories as cat (cat.id)}
            <button
              type="button"
              onclick={() => (activeCategoryId = cat.id)}
              class="rounded-[2px] border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors duration-100 {activeCategory.id === cat.id
                ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
                : 'border-ink/40 bg-sheet text-ink hover:border-ink'}"
            >
              {cat.label}
            </button>
          {/each}
        </div>

        <!-- Telemetry KPI Grid -->
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div class="rounded-[2px] border border-ink bg-sheet-alt p-3">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Distance
            </div>
            <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {formatMetric(activeCategory.distanceKm, 1, ' km')}
            </div>
          </div>
          <div class="rounded-[2px] border border-ink bg-sheet-alt p-3">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Elevation (+D)
            </div>
            <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {formatElevation(activeCategory.elevationGainM, { signed: true })}
            </div>
          </div>
          <div class="rounded-[2px] border border-ink bg-sheet-alt p-3">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Effort-KM
            </div>
            <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {formatMetric(metrics.effortKm, 1)}
            </div>
            {#if metrics.verticalDensity !== null}
              <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                {formatMetric(metrics.verticalDensity, 0, ' m/km')}
              </div>
            {/if}
          </div>
          <div class="rounded-[2px] border border-ink bg-sheet-alt p-3">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              COT / Rate
            </div>
            <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {activeCategory.overallCotMinutes
                ? formatDuration(activeCategory.overallCotMinutes * 60, { compact: true })
                : '—'}
            </div>
            {#if metrics.effortPerHr !== null}
              <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                {formatMetric(metrics.effortPerHr, 2, ' e-km/h')}
              </div>
            {/if}
          </div>
        </div>

        <!-- Real GPX Course Elevation Profile OR Compact Submit GPX Bar -->
        {#if gpxSpark}
          <section class="rounded-[2px] border border-ink bg-sheet p-3.5">
            <div class="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-ink-muted">
              <span class="uppercase tracking-wider">GPX COURSE ELEVATION</span>
              <span>
                Low <strong class="text-ink">{gpxSpark.minMeters.toLocaleString('en-US')}m</strong>
                · Peak <strong class="text-ink">{gpxSpark.summitMeters.toLocaleString('en-US')}m</strong>
              </span>
            </div>
            <svg
              viewBox="0 0 480 72"
              preserveAspectRatio="none"
              class="block h-[76px] w-full"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={gpxSpark.gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#15803D" stop-opacity="0.16" />
                  <stop offset="100%" stop-color="#15803D" stop-opacity="0" />
                </linearGradient>
              </defs>
              <path d={gpxSpark.areaPath} fill={`url(#${gpxSpark.gradId})`} />
              <path
                d={gpxSpark.linePath}
                fill="none"
                stroke="#15803D"
                stroke-width="2"
                vector-effect="non-scaling-stroke"
              />
              <circle
                cx={gpxSpark.summitX}
                cy={gpxSpark.summitY}
                r="4"
                fill="#F97316"
                stroke="#FFFFFF"
                stroke-width="1.5"
              />
            </svg>
          </section>
        {:else if !activeCategory.gpxUrl}
          <a
            href={buildGpxSubmissionUrl(race, activeCategory)}
            target="_blank"
            rel="noopener noreferrer"
            class="flex items-center justify-between gap-2 rounded-[2px] border border-dashed border-ink/40 bg-sheet-alt px-3.5 py-2.5 font-sans text-xs text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
          >
            <span>Official GPX track not hosted yet — you can still upload your own GPX in Pace Studio.</span>
            <span class="shrink-0 font-semibold uppercase tracking-wider text-trail-emerald">
              Submit GPX →
            </span>
          </a>
        {/if}

        <!-- Personal Readiness Assessment (when ITRA or Road PR profile is active) -->
        {#if assessment}
          <section class="rounded-[2px] border border-ink bg-sheet-alt p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
                Personal Readiness Projection
              </h3>
              <span
                class="inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {readinessPillClasses(readiness)}"
              >
                <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(readiness)}"></span>
                {readinessLabel(readiness)}
              </span>
            </div>

            <div class="mt-3 grid grid-cols-3 gap-3 border-t border-dashed border-ink/25 pt-3">
              <div>
                <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Predicted Finish
                </div>
                <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                  {formatDuration(assessment.predictedFinishSec)}
                </div>
              </div>
              <div>
                <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Projected Rate
                </div>
                <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                  {formatMetric(assessment.predictedEffortKmPerHr, 2, ' e-km/h')}
                </div>
              </div>
              <div>
                <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  COT Buffer
                </div>
                <div
                  class="mt-0.5 font-mono text-base font-semibold tabular-nums {assessment.cotBufferMinutes === null
                    ? 'text-ink-muted'
                    : assessment.cotBufferMinutes < 0
                      ? 'text-danger-red'
                      : assessment.cotBufferMinutes < 45
                        ? 'text-summit-orange'
                        : 'text-trail-emerald'}"
                >
                  {assessment.cotBufferMinutes !== null
                    ? formatCotMargin(assessment.cotBufferMinutes * 60)
                    : '—'}
                </div>
              </div>
            </div>

            {#if assessment.reasons.length > 0}
              <ul class="mt-3 space-y-1 border-t border-dashed border-ink/25 pt-2.5 font-sans text-xs text-ink-muted">
                {#each assessment.reasons as reason (reason)}
                  <li>• {reason}</li>
                {/each}
              </ul>
            {/if}
          </section>
        {/if}

        <!-- Reality Check & Value Section (only renders populated metrics; omits null dashes) -->
        {#if hasRealitySection}
          <section class="rounded-[2px] border border-ink bg-sheet p-4">
            <h3 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
              Reality Check &amp; Value
            </h3>
            <div class="mt-3 grid grid-cols-1 gap-3 border-t border-dashed border-ink/25 pt-3 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
              {#if hasDnfStats}
                <div>
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Historical DNF%
                  </div>
                  <div
                    class="mt-0.5 font-mono text-base font-semibold tabular-nums {metrics.dnfRatePercent! >= 30
                      ? 'text-danger-red'
                      : 'text-ink'}"
                  >
                    {formatMetric(metrics.dnfRatePercent, 1, '%')}
                  </div>
                  {#if activeCategory.prevYearStats}
                    <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                      {activeCategory.prevYearStats.year}: {activeCategory.prevYearStats.finishers ?? '—'} fin / {activeCategory.prevYearStats.dnf ?? '—'} DNF
                    </div>
                  {/if}
                </div>
              {/if}

              {#if ratingTokens.length > 0}
                <div>
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Qualifiers &amp; Rating
                  </div>
                  <div class="mt-1 flex flex-wrap gap-1">
                    {#each ratingTokens as token (token)}
                      <span
                        class="rounded-[2px] border border-ink/30 bg-sheet-alt px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink"
                      >
                        {token}
                      </span>
                    {/each}
                  </div>
                </div>
              {/if}

              {#if hasFeeData}
                <div>
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Entry Fee
                  </div>
                  <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
                    {formatCurrency(activeCategory.fee, race.currency)}
                  </div>
                  {#if metrics.feePerEffortKm !== null || metrics.feePerCotHr !== null}
                    <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                      {#if metrics.feePerEffortKm !== null}
                        {formatCurrency(metrics.feePerEffortKm, race.currency)}/e-KM
                      {/if}
                      {#if metrics.feePerEffortKm !== null && metrics.feePerCotHr !== null}
                        {' · '}
                      {/if}
                      {#if metrics.feePerCotHr !== null}
                        {formatCurrency(metrics.feePerCotHr, race.currency)}/h
                      {/if}
                    </div>
                  {/if}
                </div>
              {/if}
            </div>
          </section>
        {/if}

        <!-- Official COT / COP Table -->
        <section class="overflow-hidden rounded-[2px] border border-ink bg-sheet">
          <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-4 py-2.5">
            <h3 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
              Official COT / COP Schedule
            </h3>
            {#if activeCategory.flagOffTime}
              <span class="font-mono text-xs font-medium tabular-nums text-ink-muted">
                Flag-off {activeCategory.flagOffTime}
              </span>
            {/if}
          </div>

          {#if activeCategory.officialWaypoints && activeCategory.officialWaypoints.length > 0}
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left">
                <thead>
                  <tr class="border-b border-ink/30 bg-sheet-alt/60 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th class="px-4 py-2">Checkpoint</th>
                    <th class="px-3 py-2 text-right">KM</th>
                    <th class="px-3 py-2 text-right">COT Elapsed</th>
                    <th class="px-3 py-2 text-right">COP Clock</th>
                    <th class="px-4 py-2 text-right">Est. Rest</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-dashed divide-ink/20 text-xs">
                  {#each activeCategory.officialWaypoints as wp (wp.name + wp.km)}
                    <tr>
                      <td class="px-4 py-2 font-sans font-medium text-ink">{wp.name}</td>
                      <td class="px-3 py-2 text-right font-mono tabular-nums text-ink">
                        {formatMetric(wp.km, 1)}
                      </td>
                      <td class="px-3 py-2 text-right font-mono tabular-nums text-ink">
                        {wp.cotMin ? formatDuration(wp.cotMin * 60, { compact: true }) : '—'}
                      </td>
                      <td class="px-3 py-2 text-right font-mono tabular-nums text-ink">
                        {wp.cotMin ? formatClockTime(startTimeISO, wp.cotMin * 60) : '—'}
                      </td>
                      <td class="px-4 py-2 text-right font-mono tabular-nums text-ink-muted">
                        {wp.defaultRestSec > 0 ? `${Math.round(wp.defaultRestSec / 60)}m` : '—'}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <div class="px-4 py-5 text-center font-sans text-xs text-ink-muted">
              Official checkpoint COP table not published yet. You can set custom COPs inside Pace Studio.
            </div>
          {/if}
        </section>

        <!-- Multi-Source Attribution & Links -->
        <section class="rounded-[2px] border border-ink/40 bg-sheet-alt p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Data Sources &amp; Links
            </h3>
            {#if race.verificationStatus || race.lastVerifiedAt}
              <span
                class="inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tabular-nums {race.verificationStatus === 'verified'
                  ? 'border-trail-emerald/50 bg-status-safe-bg text-trail-emerald'
                  : race.verificationStatus === 'partial'
                    ? 'border-summit-orange/50 bg-status-caution-bg text-status-caution'
                    : 'border-ink/30 bg-sheet text-ink-muted'}"
              >
                <span class="material-symbols-outlined text-[13px]">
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
            <p class="mt-1.5 font-sans text-xs text-ink-muted">
              {race.verificationNote}
            </p>
          {/if}

          <div class="mt-3 flex flex-wrap items-center gap-1.5">
            {#if race.registrationUrl}
              <a
                href={race.registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]">open_in_new</span>
                Official / Registration
              </a>
            {/if}
            {#if race.instagramUrl}
              <a
                href={race.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]">photo_camera</span>
                Instagram
              </a>
            {/if}
            {#if activeCategory.itraUrl ?? race.itraUrl}
              <a
                href={activeCategory.itraUrl ?? race.itraUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]">landscape</span>
                ITRA
              </a>
            {/if}
            {#if activeCategory.utmbUrl ?? race.utmbUrl}
              <a
                href={activeCategory.utmbUrl ?? race.utmbUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]">public</span>
                UTMB World
              </a>
            {/if}
            {#if activeCategory.gpxSourceUrl}
              <a
                href={activeCategory.gpxSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]">download</span>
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
                    class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
                  >
                    <span class="material-symbols-outlined text-[15px]">link</span>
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
              class="inline-flex items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink hover:text-trail-emerald transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[15px]">event</span>
              Export .ICS
            </button>
          </div>
        </section>
      </div>

      <!-- Sticky Footer CTA -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-ink bg-sheet-alt px-5 py-3.5 sm:px-6">
        <div class="flex items-center gap-2">
          {#if onToggleSeasonRace}
            {@const inSeason = seasonRaces.some(
              (sr) => sr.raceId === race.id && sr.categoryId === activeCategory.id,
            )}
            <button
              type="button"
              onclick={() => onToggleSeasonRace(race.id, activeCategory.id)}
              class="inline-flex items-center gap-1.5 rounded-[2px] border px-3.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {inSeason
                ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald'
                : 'border-ink bg-sheet text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950'}"
            >
              <span class="material-symbols-outlined text-[16px]">
                {inSeason ? 'bookmark_added' : 'bookmark_add'}
              </span>
              <span>{inSeason ? 'In Season Arc' : 'Add to Season'}</span>
            </button>
          {/if}
        </div>
        <button
          type="button"
          onclick={() => onPlanRace(race, activeCategory)}
          class="inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-4 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 dark:hover:bg-trail-emerald dark:hover:text-white transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">route</span>
          <span>Plan This Race</span>
        </button>
      </div>
    </div>
  </div>
{/if}
