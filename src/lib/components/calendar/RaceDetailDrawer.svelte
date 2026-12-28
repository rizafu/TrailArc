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
    getRaceTimezone,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';
  import {
    itraPointColor,
    readinessDotClasses,
    readinessLabel,
    readinessPillClasses,
    statusLabel,
    statusPillClasses,
    utmbIndexPillClasses,
  } from './calendarBadges.ts';
  import {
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
    onOpenReadiness?: () => void;
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onCategoryChange?: (categoryId: string) => void;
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
    onOpenReadiness,
    onToggleSeasonRace,
    onCategoryChange,
    onPlanRace,
    onClose,
  }: Props = $props();

  let activeCategoryId = $state<string | null>(null);
  let linkCopied = $state(false);
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    if (open && race) {
      activeCategoryId = initialCategoryId ?? race.categories[0]?.id ?? null;
      linkCopied = false;
    }
  });

  // Lock background page scroll on mobile & desktop while drawer is open
  $effect(() => {
    if (typeof document === 'undefined') return;
    if (open) {
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = previousOverflow;
      };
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
  const raceTz = $derived(race ? getRaceTimezone(race) : { offset: '+08:00', label: 'WITA' });
  const startTimeISO = $derived(
    race && activeCategory?.flagOffTime
      ? `${race.startDate}T${activeCategory.flagOffTime}:00${raceTz.offset}`
      : null,
  );
  const gpxSpark = $derived(
    race && activeCategory
      ? buildRealGpxSparkline(race.id, activeCategory, gpxProfiles, 480, 72)
      : null,
  );
  const gpxWaypoints = $derived.by(() => {
    const gpxUrl = activeCategory?.gpxUrl;
    if (!gpxUrl) return [];
    return gpxProfiles[gpxUrl]?.waypoints ?? [];
  });

  const categoryComparisonRows = $derived.by(() => {
    if (!race || race.categories.length <= 1) return [];
    return race.categories.map((cat) => ({
      category: cat,
      metrics: computeTrailMetrics(cat),
    }));
  });

  const hasItraPoints = $derived(
    Boolean(activeCategory && activeCategory.itraPoints !== null && activeCategory.itraPoints !== undefined),
  );
  const hasUtmbIndex = $derived(Boolean(activeCategory?.utmbIndex));

  const extraRatingTokens = $derived.by(() => {
    if (!activeCategory) return [];
    const tokens: string[] = [];
    if (activeCategory.mtLevel !== null && activeCategory.mtLevel !== undefined) {
      tokens.push(`MT ${activeCategory.mtLevel}`);
    }
    if (activeCategory.minItraScore !== null && activeCategory.minItraScore !== undefined) {
      tokens.push(`Min PI ${activeCategory.minItraScore}`);
    }
    return tokens;
  });

  const hasQualifiers = $derived(hasItraPoints || hasUtmbIndex || extraRatingTokens.length > 0);

  const hasDnfStats = $derived(
    Boolean(metrics && metrics.dnfRatePercent !== null && Number.isFinite(metrics.dnfRatePercent)),
  );
  const hasFeeData = $derived(
    Boolean(activeCategory && activeCategory.fee !== null && activeCategory.fee !== undefined && activeCategory.fee >= 0),
  );
  const hasRealitySection = $derived(hasDnfStats || hasQualifiers || hasFeeData);

  const mapUrl = $derived.by(() => {
    if (!race?.coords || race.coords.length < 2) return null;
    const [lat, lon] = race.coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
  });

  function formatDateRange(start: string, end: string): string {
    const parse = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      if (!y || !m || !d) return null;
      return new Date(Date.UTC(y, m - 1, d));
    };
    const s = parse(start);
    const e = parse(end);
    if (!s) return start;
    const full = (dt: Date) =>
      dt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    if (!e || start === end) return full(s);
    if (s.getUTCFullYear() === e.getUTCFullYear()) {
      const sShort = s.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      return `${sShort} – ${full(e)}`;
    }
    return `${full(s)} – ${full(e)}`;
  }

  function selectCategory(catId: string) {
    activeCategoryId = catId;
    onCategoryChange?.(catId);
  }

  async function copyRaceLink() {
    if (!race || !activeCategory || typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?race=${encodeURIComponent(race.id)}&cat=${encodeURIComponent(activeCategory.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      linkCopied = true;
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        linkCopied = false;
      }, 2000);
    } catch {
      // Clipboard fallback for non-secure contexts
      window.prompt('Copy race link:', url);
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && race && activeCategory && metrics}
  <div
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4 md:p-6"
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
      class="absolute inset-0 cursor-default bg-transparent focus:outline-none"
    ></button>

    <div
      class="relative z-10 flex h-full w-full flex-col overflow-hidden bg-sheet sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-[2px] sm:border sm:border-ink"
    >
      <!-- Drawer Header -->
      <div class="flex items-start justify-between gap-3 border-b border-ink bg-sheet-alt px-4 py-3.5 sm:px-6 sm:py-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            {#if race.status === 'done' || race.status === 'canceled' || countdown < 0}
              <span
                class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {race.status === 'canceled'
                  ? 'border border-danger-red bg-danger-red text-white'
                  : 'border border-ink/30 bg-sheet text-ink-muted'}"
              >
                {race.status === 'canceled' ? 'CANCELED' : 'DONE'}
              </span>
            {:else}
              <span
                class="rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums {countdown <= 21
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
            {/if}
            <span
              class="rounded-[2px] border border-ink/25 bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-ink-muted"
            >
              {race.region === 'indonesia'
                ? 'IDN'
                : race.region === 'asia_utmb'
                  ? 'ASIA UTMB'
                  : 'ASIA TRAIL'}
            </span>
            {#if race.series && race.series !== 'independent' && race.series !== 'utmb_world_series'}
              <span
                class="rounded-[2px] border border-ink/30 bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink"
              >
                {race.series === 'world_trail_majors'
                  ? 'World Trail Majors'
                  : race.series === 'asia_trail_master'
                    ? 'Asia Trail Master'
                    : 'Skyrunner World Series'}
              </span>
            {/if}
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
          <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-sans text-xs text-ink-muted">
            <span class="font-medium text-ink">{formatDateRange(race.startDate, race.endDate)}</span>
            <span aria-hidden="true">·</span>
            {#if mapUrl}
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-0.5 hover:text-trail-emerald underline-offset-2 hover:underline"
                title="Open race venue on Google Maps"
              >
                <span class="material-symbols-outlined text-[13px]" aria-hidden="true">location_on</span>
                <span>{race.location} ({race.province})</span>
              </a>
            {:else}
              <span>{race.location} ({race.province})</span>
            {/if}
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onclick={copyRaceLink}
            aria-label="Copy shareable race link"
            title="Copy shareable race link"
            class="inline-flex h-8 items-center justify-center gap-1 rounded-[2px] border px-2.5 font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {linkCopied
              ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald'
              : 'border-ink/40 bg-sheet text-ink hover:border-ink'}"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
              {linkCopied ? 'check' : 'link'}
            </span>
            <span class="hidden sm:inline">{linkCopied ? 'Copied' : 'Share'}</span>
          </button>

          <button
            type="button"
            onclick={onClose}
            aria-label="Close event details"
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-ink/40 bg-sheet text-ink hover:border-ink transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
          </button>
        </div>
      </div>

      <!-- Scrollable Body -->
      <div class="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <!-- Category Switcher -->
        <div class="flex flex-wrap items-center gap-1.5">
          {#each race.categories as cat (cat.id)}
            <button
              type="button"
              onclick={() => selectCategory(cat.id)}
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
            {#if activeCategory.flagOffTime}
              <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                Start {activeCategory.flagOffTime} {raceTz.label}
              </div>
            {/if}
          </div>
          <div class="rounded-[2px] border border-ink bg-sheet-alt p-3">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Elevation (+D)
            </div>
            <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {formatElevation(activeCategory.elevationGainM, { signed: true })}
            </div>
            {#if metrics.verticalDensity !== null}
              <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                {formatMetric(metrics.verticalDensity, 0, ' m/km')}
              </div>
            {/if}
          </div>
          <div class="rounded-[2px] border border-ink bg-sheet-alt p-3">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Effort-KM
            </div>
            <div class="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {formatMetric(metrics.effortKm, 1)}
            </div>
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
            <div class="mb-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
              <span class="uppercase tracking-wider">GPX COURSE ELEVATION</span>
              <div class="flex items-center gap-2.5">
                <span>
                  Low <strong class="text-ink">{gpxSpark.minMeters.toLocaleString('en-US')}m</strong>
                  · Peak <strong class="text-ink">{gpxSpark.summitMeters.toLocaleString('en-US')}m</strong>
                </span>
                {#if activeCategory.gpxUrl}
                  <a
                    href={activeCategory.gpxUrl}
                    download
                    class="inline-flex items-center gap-0.5 font-sans text-[11px] font-semibold uppercase tracking-wider text-trail-emerald hover:underline"
                    title="Download official GPX track"
                  >
                    <span class="material-symbols-outlined text-[14px]" aria-hidden="true">download</span>
                    <span>GPX</span>
                  </a>
                {/if}
              </div>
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
          <button
            type="button"
            onclick={() => onPlanRace(race, activeCategory)}
            class="flex w-full items-center justify-between gap-3 rounded-[2px] border border-dashed border-ink/40 bg-sheet-alt px-3.5 py-2.5 text-left font-sans text-xs text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
          >
            <span>No official GPX file available yet — upload your own GPX track in Pace Studio.</span>
            <span class="inline-flex shrink-0 items-center gap-1 font-semibold uppercase tracking-wider text-trail-emerald">
              <span>Pace Studio</span>
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">arrow_forward</span>
            </span>
          </button>
        {/if}

        <!-- Personal Readiness Projection OR Inline Readiness CTA when unset -->
        {#if assessment}
          <section class="rounded-[2px] border border-ink bg-sheet-alt p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
                Personal Readiness Projection
              </h3>
              <div class="flex items-center gap-2">
                {#if readiness !== 'unknown'}
                  <span
                    class="inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {readinessPillClasses(readiness)}"
                  >
                    <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(readiness)}"></span>
                    {readinessLabel(readiness)}
                  </span>
                {/if}
                {#if onOpenReadiness}
                  <button
                    type="button"
                    onclick={onOpenReadiness}
                    class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted hover:text-ink underline-offset-2 hover:underline"
                  >
                    Edit PI
                  </button>
                {/if}
              </div>
            </div>

            {#if assessment.predictedFinishSec !== null}
              <div class="mt-3 grid grid-cols-2 gap-3 border-t border-dashed border-ink/25 pt-3 sm:grid-cols-3">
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
                  {#if assessment.altitudePenaltyPct >= 0.5}
                    <div class="mt-0.5 font-mono text-[10px] font-semibold tabular-nums text-summit-orange">
                      +{assessment.altitudePenaltyPct.toFixed(1)}% ALT (&gt;1,500m)
                    </div>
                  {/if}
                </div>
                <div class="col-span-2 sm:col-span-1">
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
            {/if}

            {#if assessment.reasons.length > 0}
              <ul class="mt-3 space-y-1 border-t border-dashed border-ink/25 pt-2.5 font-sans text-xs text-ink-muted">
                {#each assessment.reasons as reason (reason)}
                  <li>• {reason}</li>
                {/each}
              </ul>
            {/if}
          </section>
        {:else if onOpenReadiness}
          <section class="flex flex-wrap items-center justify-between gap-2.5 rounded-[2px] border border-ink/40 bg-sheet-alt px-3.5 py-2.5">
            <div class="flex items-center gap-2 font-sans text-xs text-ink-muted">
              <span class="material-symbols-outlined text-[17px] text-ink" aria-hidden="true">verified_user</span>
              <span>Estimate your finish time &amp; COT margin for this course.</span>
            </div>
            <button
              type="button"
              onclick={onOpenReadiness}
              class="shrink-0 rounded-[2px] border border-ink bg-sheet px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
            >
              Check Readiness
            </button>
          </section>
        {/if}

        <!-- Compare All Categories Matrix (for multi-category races) -->
        {#if categoryComparisonRows.length > 1}
          <section class="overflow-hidden rounded-[2px] border border-ink bg-sheet">
            <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-4 py-2">
              <h3 class="font-display text-base font-bold uppercase tracking-wide text-ink">
                Compare Categories
              </h3>
              <span class="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Tap row to switch
              </span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left">
                <thead>
                  <tr class="border-b border-ink/30 bg-sheet-alt/60 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th class="px-3.5 py-1.5">Category</th>
                    <th class="px-2.5 py-1.5 text-right">Dist</th>
                    <th class="px-2.5 py-1.5 text-right">Elev</th>
                    <th class="px-2.5 py-1.5 text-right">Effort</th>
                    <th class="px-2.5 py-1.5 text-right">COT</th>
                    <th class="px-2.5 py-1.5 text-right">ITRA</th>
                    <th class="px-3 py-1.5 text-center">GPX</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-dashed divide-ink/20 text-xs">
                  {#each categoryComparisonRows as item (item.category.id)}
                    {@const isActive = item.category.id === activeCategory.id}
                    <tr
                      onclick={() => selectCategory(item.category.id)}
                      class="cursor-pointer transition-colors duration-100 {isActive
                        ? 'bg-sheet-alt font-semibold'
                        : 'hover:bg-sheet-alt/60'}"
                    >
                      <td
                        class="whitespace-nowrap px-3.5 py-2 font-sans text-xs text-ink {isActive
                          ? 'border-l-[3px] border-l-trail-emerald pl-[11px] font-semibold'
                          : ''}"
                      >
                        {item.category.label}
                      </td>
                      <td class="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums text-ink">
                        {formatMetric(item.category.distanceKm, 1, 'k')}
                      </td>
                      <td class="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums text-ink">
                        {formatElevation(item.category.elevationGainM, { signed: true })}
                      </td>
                      <td class="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums text-ink">
                        {formatMetric(item.metrics.effortKm, 1)}
                      </td>
                      <td class="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums text-ink">
                        {item.category.overallCotMinutes
                          ? formatDuration(item.category.overallCotMinutes * 60, { compact: true })
                          : '—'}
                      </td>
                      <td class="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums">
                        {#if item.category.itraPoints !== null && item.category.itraPoints !== undefined}
                          {@const itraColor = itraPointColor(item.category.itraPoints)}
                          <span
                            class="inline-flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] bg-[#18181B] font-mono text-[10px] font-bold leading-none"
                            style="border-color: {itraColor}; color: {itraColor};"
                            title={`ITRA ${item.category.itraPoints} points`}
                          >
                            {item.category.itraPoints}
                          </span>
                        {/if}
                      </td>
                      <td class="whitespace-nowrap px-3 py-2 text-center">
                        {#if item.category.gpxUrl}
                          <span class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-trail-emerald">
                            GPX
                          </span>
                        {/if}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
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

              {#if hasQualifiers}
                <div>
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Qualifiers &amp; Rating
                  </div>
                  <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {#if hasItraPoints}
                      {@const itraColor = itraPointColor(activeCategory.itraPoints!)}
                      <span
                        class="inline-flex h-5 items-center gap-1 rounded-[2px] border border-transparent bg-[#18181B] px-1.5 font-mono text-[10px] font-semibold leading-none text-white dark:border-white/20"
                        title={`ITRA ${activeCategory.itraPoints} points`}
                      >
                        <span class="tracking-tight text-white/90">ITRA</span>
                        <span
                          class="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-[1.5px] text-[9px] font-bold leading-none"
                          style="border-color: {itraColor}; color: {itraColor};"
                        >
                          {activeCategory.itraPoints}
                        </span>
                      </span>
                    {/if}
                    {#if hasUtmbIndex && activeCategory.utmbIndex}
                      <span
                        class="inline-flex h-5 items-center rounded-[2px] px-1.5 font-mono text-[10px] font-bold uppercase leading-none {utmbIndexPillClasses(activeCategory.utmbIndex)}"
                        title={`UTMB Index ${activeCategory.utmbIndex} category`}
                      >
                        UTMB {activeCategory.utmbIndex}
                      </span>
                    {/if}
                    {#each extraRatingTokens as token (token)}
                      <span
                        class="inline-flex h-5 items-center rounded-[2px] border border-ink/30 bg-sheet-alt px-1.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-ink"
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

        <!-- Official COT / COP Table OR Snapped GPX Checkpoints (strictly hidden when neither exists) -->
        {#if activeCategory.officialWaypoints && activeCategory.officialWaypoints.length > 0}
          <section class="overflow-hidden rounded-[2px] border border-ink bg-sheet">
            <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-4 py-2.5">
              <h3 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
                Official COT / COP Schedule
              </h3>
              {#if activeCategory.flagOffTime}
                <span class="font-mono text-xs font-medium tabular-nums text-ink-muted">
                  Flag-off {activeCategory.flagOffTime} {raceTz.label}
                </span>
              {/if}
            </div>

            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left">
                <thead>
                  <tr class="border-b border-ink/30 bg-sheet-alt/60 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th class="px-4 py-2">Checkpoint</th>
                    <th class="px-3 py-2 text-right">KM</th>
                    <th class="px-3 py-2 text-right">COT Elapsed</th>
                    <th class="px-3 py-2 text-right">COP ({raceTz.label})</th>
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
          </section>
        {:else if gpxWaypoints.length > 0}
          <section class="overflow-hidden rounded-[2px] border border-ink bg-sheet">
            <div class="flex items-center justify-between border-b border-ink bg-sheet-alt px-4 py-2.5">
              <h3 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
                GPX Course Checkpoints
              </h3>
              <span class="font-mono text-xs font-medium tabular-nums text-ink-muted">
                {gpxWaypoints.length} {gpxWaypoints.length === 1 ? 'waypoint' : 'waypoints'}
              </span>
            </div>

            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left">
                <thead>
                  <tr class="border-b border-ink/30 bg-sheet-alt/60 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th class="px-4 py-2">Waypoint</th>
                    <th class="px-3 py-2 text-right">KM</th>
                    <th class="px-4 py-2 text-right">Elevation</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-dashed divide-ink/20 text-xs">
                  {#each gpxWaypoints as wp (wp.name + wp.km)}
                    <tr class={wp.kind === 'summit' ? 'border-l-[3px] border-l-summit-orange bg-summit-orange/5' : ''}>
                      <td class="px-4 py-2 font-sans font-medium text-ink">
                        <div class="flex items-center gap-1.5">
                          <span>{wp.name}</span>
                          {#if wp.kind === 'summit'}
                            <span class="rounded-[2px] bg-summit-orange px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-white">
                              PEAK
                            </span>
                          {:else if wp.kind === 'aid'}
                            <span class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-trail-emerald">
                              AID
                            </span>
                          {/if}
                        </div>
                      </td>
                      <td class="px-3 py-2 text-right font-mono tabular-nums text-ink">
                        {formatMetric(wp.km, 1)}
                      </td>
                      <td class="px-4 py-2 text-right font-mono tabular-nums text-ink-muted">
                        {wp.eleM.toLocaleString('en-US')} m
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </section>
        {/if}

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
            {#if activeCategory.gpxUrl}
              <a
                href={activeCategory.gpxUrl}
                download
                class="inline-flex items-center gap-1 rounded-[2px] border border-trail-emerald bg-status-safe-bg px-2.5 py-1.5 font-sans text-xs font-semibold text-trail-emerald hover:bg-trail-emerald hover:text-white transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]">download</span>
                Download .GPX
              </a>
            {/if}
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
                <span class="material-symbols-outlined text-[15px]">route</span>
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

      <!-- Sticky Footer CTA (safe-area-inset-bottom aware on mobile) -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-ink bg-sheet-alt px-4 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6">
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
