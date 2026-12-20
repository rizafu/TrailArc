<script lang="ts">
  import type { Race, RaceCategory, SeasonRace } from '../../types/domain.ts';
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
    groupRowsByMonthAndRace,
    sortRaceRows,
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
  import { buildRealGpxSparkline, type GpxProfileMap } from './sparkline.ts';

  type CalendarViewMode = 'cards' | 'table';

  interface Props {
    rows: EnrichedRaceCategoryRow[];
    gpxProfiles?: GpxProfileMap;
    seasonRaces?: SeasonRace[];
    sortKey?: AnalyticsSortKey;
    sortDirection?: SortDirection;
    viewMode?: CalendarViewMode;
    onSortChange?: (key: AnalyticsSortKey) => void;
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onResetFilters?: () => void;
    onInspectRace: (race: Race, category: RaceCategory) => void;
    onPlanRace: (race: Race, category: RaceCategory) => void;
  }

  let {
    rows,
    gpxProfiles = {},
    seasonRaces = [],
    sortKey = 'date',
    sortDirection = 'asc',
    viewMode = 'cards',
    onSortChange,
    onToggleSeasonRace,
    onResetFilters,
    onInspectRace,
    onPlanRace,
  }: Props = $props();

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

  function isSavedInSeason(raceId: string, categoryId: string): boolean {
    return seasonRaces.some((sr) => sr.raceId === raceId && sr.categoryId === categoryId);
  }

  const flatSortedEntries = $derived.by(() => {
    if (sortKey === 'date' && sortDirection === 'asc') return [];
    const byRace = new Map<string, { race: Race; rows: EnrichedRaceCategoryRow[] }>();
    for (const row of rows) {
      let entry = byRace.get(row.race.id);
      if (!entry) {
        entry = { race: row.race, rows: [] };
        byRace.set(row.race.id, entry);
      }
      entry.rows.push(row);
    }

    const mul = sortDirection === 'asc' ? 1 : -1;

    const extractMetric = (
      entry: { race: Race; rows: EnrichedRaceCategoryRow[] },
    ): number | string | null => {
      const active = activeRowForCard(entry.race.id, entry.rows);
      switch (sortKey) {
        case 'date':
          return active.race.startDate;
        case 'name':
          return active.race.name.toLowerCase();
        case 'distanceKm':
          return active.category.distanceKm;
        case 'elevationGainM':
          return active.category.elevationGainM;
        case 'effortKm':
          return active.metrics.effortKm;
        case 'effortPerHr':
          return active.metrics.effortPerHr;
        case 'cotMinutes':
          return active.category.overallCotMinutes ?? null;
        case 'itraPoints':
          return active.category.itraPoints ?? null;
        default:
          return 0;
      }
    };

    return [...byRace.values()].sort((a, b) => {
      const va = extractMetric(a);
      const vb = extractMetric(b);
      const aMissing = va === null || va === undefined || (typeof va === 'number' && !Number.isFinite(va));
      const bMissing = vb === null || vb === undefined || (typeof vb === 'number' && !Number.isFinite(vb));
      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;
      if (typeof va === 'string' && typeof vb === 'string') {
        return va.localeCompare(vb) * mul;
      }
      return ((va as number) - (vb as number)) * mul;
    });
  });

  const sortedTableRows = $derived(sortRaceRows(rows, sortKey, sortDirection));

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

  /**
   * Extracts a concise single-row distance token (e.g. "55K", "100M") and optional category nickname
   * (e.g. "The Muncak", "Luar Biasa", "SkyUltra") so category chips always fit cleanly on one row.
   */
  function parseCategoryChip(category: RaceCategory): { chip: string; nickname: string | null } {
    const raw = category.label.trim();

    // Pattern 1: Explicit distance + unit anywhere in label ("55K The Muncak", "Betong 100M", "SkyUltra (58K)", "FUJI100mi")
    const unitMatch = raw.match(/(\d+(?:\.\d+)?)\s*(mi|M|K|k|km)\b/i);
    if (unitMatch) {
      const num = unitMatch[1]!;
      const rawUnit = unitMatch[2]!.toLowerCase();
      const unit = rawUnit === 'mi' || rawUnit === 'm' ? 'M' : 'K';
      const chip = `${num}${unit}`;
      const cleanedNickname = raw
        .replace(unitMatch[0], '')
        .replace(/[()[\]–—-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const nickname =
        cleanedNickname && cleanedNickname.toUpperCase() !== chip.toUpperCase()
          ? cleanedNickname
          : null;
      return { chip, nickname };
    }

    // Pattern 2: Compact organizer prefix + number ("KagaSpa100", "MYULTRA50")
    const suffixNumMatch = raw.match(/^([A-Za-z\s-]+?)(\d+)$/);
    if (suffixNumMatch) {
      const prefix = suffixNumMatch[1]!.trim();
      const num = suffixNumMatch[2]!;
      return { chip: `${num}K`, nickname: prefix || null };
    }

    // Fallback: use distanceKm if available
    if (category.distanceKm !== null && Number.isFinite(category.distanceKm) && category.distanceKm > 0) {
      const chip = `${Math.round(category.distanceKm)}K`;
      return { chip, nickname: raw !== chip ? raw : null };
    }

    return { chip: raw, nickname: null };
  }
</script>

{#snippet sortableHeader(label: string, key: AnalyticsSortKey, align: 'left' | 'right' = 'right')}
  {@const isActive = sortKey === key}
  <th
    class="px-3 py-2.5 {align === 'right' ? 'text-right' : 'text-left'}"
    aria-sort={isActive ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
  >
    <button
      type="button"
      onclick={() => onSortChange?.(key)}
      class="inline-flex items-center gap-0.5 uppercase tracking-wider transition-colors duration-100 {isActive
        ? 'text-ink'
        : 'text-ink-muted hover:text-ink'}"
    >
      <span>{label}</span>
      {#if isActive}
        <span class="material-symbols-outlined text-[13px]" aria-hidden="true">
          {sortDirection === 'asc' ? 'arrow_upward' : 'arrow_downward'}
        </span>
      {/if}
    </button>
  </th>
{/snippet}

{#snippet roadbookCard(entry: { race: Race; rows: EnrichedRaceCategoryRow[] })}
  {@const active = activeRowForCard(entry.race.id, entry.rows)}
  {@const activeChip = parseCategoryChip(active.category)}
  {@const hasGpx = Boolean(active.category.gpxUrl)}
  {@const spark = buildRealGpxSparkline(entry.race.id, active.category, gpxProfiles)}
  {@const saved = isSavedInSeason(active.race.id, active.category.id)}
  {@const isDoneOrCanceled =
    active.race.status === 'done' ||
    active.race.status === 'canceled' ||
    active.countdownDays < 0}
  {@const isUrgentCountdown =
    !isDoneOrCanceled &&
    active.countdownDays >= 0 &&
    active.countdownDays <= 21}
  {@const hasItra = active.category.itraPoints !== null && active.category.itraPoints !== undefined}
  {@const hasUtmb = Boolean(active.category.utmbIndex)}
  {@const hasMt = active.category.mtLevel !== null && active.category.mtLevel !== undefined}
  {@const hasDnf = active.metrics.dnfRatePercent !== null && Number.isFinite(active.metrics.dnfRatePercent)}
  {@const hasFee = active.category.fee !== null && active.category.fee !== undefined && active.category.fee >= 0}
  {@const hasAnyMeta = hasItra || hasUtmb || hasMt || hasDnf || hasFee}
  <article
    class="flex h-full flex-col rounded-[2px] border border-ink bg-sheet p-4 transition-transform duration-100 md:hover:-translate-x-[1px] md:hover:-translate-y-[1px] md:hover:shadow-[2px_2px_0_#0F172A] dark:md:hover:shadow-[2px_2px_0_#F1F5F9]"
  >
    <!-- TOP CONTENT BLOCK -->
    <div>
      <!-- ZONE 1: Header — Stamps, GPX Signal, Readiness, Title, Location/Date, Single-Line Category Chips -->
      <div class="flex items-start justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          {#if isDoneOrCanceled}
            <span
              class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {active.race.status === 'canceled'
                ? 'border border-danger-red bg-danger-red text-white'
                : 'border border-ink/30 bg-sheet-alt text-ink-muted'}"
            >
              {active.race.status === 'canceled' ? 'CANCELED' : 'DONE'}
            </span>
          {:else}
            <span
              class="rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums {isUrgentCountdown
                ? 'bg-summit-orange text-white'
                : 'bg-ink text-white dark:bg-white dark:text-slate-950'}"
            >
              {formatCountdown(active.countdownDays, active.race.status)}
            </span>
            <span
              class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {statusPillClasses(active.race.status)}"
            >
              {statusLabel(active.race.status)}
            </span>
          {/if}
          <span
            class="rounded-[2px] border border-ink/25 bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-ink-muted"
          >
            {active.race.region === 'indonesia'
              ? 'IDN'
              : active.race.region === 'asia_utmb'
                ? 'ASIA UTMB'
                : 'ASIA TRAIL'}
          </span>
          {#if active.race.series && active.race.series !== 'independent' && active.race.series !== 'utmb_world_series'}
            <span
              class="rounded-[2px] border border-ink/30 bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink"
            >
              {active.race.series === 'world_trail_majors'
                ? 'WTM'
                : active.race.series === 'asia_trail_master'
                  ? 'ATM'
                  : 'SKYRUNNER'}
            </span>
          {/if}
          {#if hasGpx}
            <span
              class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald"
              title="Official course GPX track ready for Pace Studio"
            >
              GPX
            </span>
          {/if}
        </div>

        {#if active.readiness !== 'unknown'}
          <span
            class="inline-flex shrink-0 items-center gap-1 rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {readinessPillClasses(active.readiness)}"
          >
            <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(active.readiness)}"></span>
            {readinessLabel(active.readiness)}
          </span>
        {/if}
      </div>

      <button
        type="button"
        onclick={() => onInspectRace(active.race, active.category)}
        class="mt-2.5 block w-full text-left"
      >
        <h3
          class="font-display text-2xl font-extrabold uppercase leading-[1.08] tracking-tight text-ink hover:text-trail-emerald transition-colors duration-100"
        >
          {active.race.name}
        </h3>
      </button>

      <div class="mt-1 flex flex-wrap items-center gap-x-1.5 font-sans text-xs text-ink-muted">
        <span>{formatDateRange(active.race.startDate, active.race.endDate)}</span>
        <span aria-hidden="true">·</span>
        <span>{active.race.location}</span>
      </div>

      <!-- Single-Row Concise Distance Chips (horizontal scroll if 5+ categories) -->
      <div class="no-scrollbar mt-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
        {#each entry.rows as catRow (catRow.category.id)}
          {@const chipInfo = parseCategoryChip(catRow.category)}
          <button
            type="button"
            onclick={() =>
              (selectedCategoryByRace = {
                ...selectedCategoryByRace,
                [entry.race.id]: catRow.category.id,
              })}
            title={catRow.category.label}
            class="shrink-0 rounded-[2px] border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums transition-colors duration-100 {active.category.id === catRow.category.id
              ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
              : 'border-ink/40 bg-sheet text-ink hover:border-ink'}"
          >
            {chipInfo.chip}
          </button>
        {/each}
      </div>

      <!-- Subtle Active Category Nickname (when label includes e.g. "The Muncak", "Luar Biasa") -->
      {#if activeChip.nickname}
        <div class="mt-1 truncate font-sans text-[11px] font-medium text-ink-muted">
          {activeChip.chip} · {activeChip.nickname}
        </div>
      {/if}

      <!-- Perforated Divider -->
      <hr class="my-3 border-0 border-t border-dashed border-ink/25" />

      <!-- ZONE 2: Clean 2-Column IBM Plex Mono Telemetry Grid -->
      <div class="grid grid-cols-2 gap-x-4 gap-y-2.5">
        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            DIST
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatMetric(active.category.distanceKm, 1, ' km')}
          </div>
        </div>

        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            ELEV
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatElevation(active.category.elevationGainM, { signed: true })}
          </div>
        </div>

        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            EFFORT
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatMetric(active.metrics.effortKm, 1, ' E-KM')}
          </div>
        </div>

        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            COT
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {active.category.overallCotMinutes
              ? formatDuration(active.category.overallCotMinutes * 60, { compact: true })
              : '—'}
          </div>
        </div>
      </div>

      <!-- Secondary Metadata Line (official ITRA 0–6 & UTMB Index colors; omits null fields cleanly) -->
      {#if hasAnyMeta}
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px] tabular-nums text-ink-muted">
          <div class="flex flex-wrap items-center gap-1.5">
            {#if hasItra}
              {@const itraColor = itraPointColor(active.category.itraPoints!)}
              <span
                class="inline-flex h-5 items-center gap-1 rounded-[2px] border border-transparent bg-[#18181B] px-1.5 font-mono text-[10px] font-semibold leading-none text-white dark:border-white/20"
                title={`ITRA ${active.category.itraPoints} points`}
              >
                <span class="tracking-tight text-white/90">ITRA</span>
                <span
                  class="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-[1.5px] text-[9px] font-bold leading-none"
                  style="border-color: {itraColor}; color: {itraColor};"
                >
                  {active.category.itraPoints}
                </span>
              </span>
            {/if}
            {#if hasUtmb && active.category.utmbIndex}
              <span
                class="inline-flex h-5 items-center rounded-[2px] px-1.5 font-mono text-[10px] font-bold uppercase leading-none {utmbIndexPillClasses(active.category.utmbIndex)}"
                title={`UTMB Index ${active.category.utmbIndex} category`}
              >
                UTMB {active.category.utmbIndex}
              </span>
            {/if}
            {#if hasMt}
              <span>MT {active.category.mtLevel}</span>
            {/if}
            {#if hasDnf}
              <span
                class={active.metrics.dnfRatePercent! >= 30
                  ? 'font-semibold text-danger-red'
                  : ''}
              >
                DNF {formatMetric(active.metrics.dnfRatePercent, 0, '%')}
              </span>
            {/if}
          </div>
          {#if hasFee}
            <span class="font-medium text-ink">
              {formatCurrency(active.category.fee, active.race.currency, true)}
            </span>
          {/if}
        </div>
      {/if}

      {#if active.assessment && active.assessment.predictedFinishSec !== null}
        <div
          class="mt-2 flex items-center justify-between gap-2 rounded-[2px] border border-grid-line bg-sheet-alt px-2.5 py-1 text-xs"
        >
          <span class="font-sans text-ink-muted">
            Est. <strong class="font-mono font-semibold tabular-nums text-ink">{formatDuration(active.assessment.predictedFinishSec, { compact: true })}</strong>
          </span>
          <span
            class="font-mono font-semibold tabular-nums {active.assessment.cotBufferMinutes === null
              ? 'text-ink-muted'
              : active.assessment.cotBufferMinutes < 0
                ? 'text-danger-red'
                : active.assessment.cotBufferMinutes < 45
                  ? 'text-summit-orange'
                  : 'text-trail-emerald'}"
          >
            COT {active.assessment.cotBufferMinutes !== null
              ? formatCotMargin(active.assessment.cotBufferMinutes * 60)
              : '—'}
          </span>
        </div>
      {/if}
    </div>

    <!-- BOTTOM ALIGNED BLOCK (mt-auto locks 3-column bottom actions across mixed GPX / non-GPX rows) -->
    <div class="mt-auto pt-3">
      <!-- ZONE 3: Real GPX Elevation Profile (strictly hidden when GPX is unavailable) -->
      {#if spark}
        <hr class="mb-3 border-0 border-t border-dashed border-ink/25" />
        <div class="relative mb-3">
          <div class="mb-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
            <span class="uppercase tracking-wider">GPX ELEV PROFILE</span>
            <span>
              Peak: <strong class="text-ink">{spark.summitMeters.toLocaleString('en-US')}m</strong>
            </span>
          </div>
          <svg
            viewBox="0 0 260 48"
            preserveAspectRatio="none"
            class="block h-14 w-full"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={spark.gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#15803D" stop-opacity="0.14" />
                <stop offset="100%" stop-color="#15803D" stop-opacity="0" />
              </linearGradient>
            </defs>
            <path d={spark.areaPath} fill={`url(#${spark.gradId})`} />
            <path
              d={spark.linePath}
              fill="none"
              stroke="#15803D"
              stroke-width="1.75"
              vector-effect="non-scaling-stroke"
            />
            <circle
              cx={spark.summitX}
              cy={spark.summitY}
              r="3.5"
              fill="#F97316"
              stroke="#FFFFFF"
              stroke-width="1.5"
            />
          </svg>
        </div>
      {/if}

      <!-- ZONE 4: Actions — PLAN RACE + Season Bookmark on left, uppercase VIEW STATS on right -->
      <div class="flex items-center justify-between gap-2 border-t border-ink/20 pt-3">
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            onclick={() => onPlanRace(active.race, active.category)}
            class="inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-3.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 dark:hover:bg-trail-emerald dark:hover:text-white transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">route</span>
            <span>PLAN RACE</span>
          </button>

          {#if onToggleSeasonRace}
            <button
              type="button"
              onclick={() => onToggleSeasonRace(active.race.id, active.category.id)}
              aria-pressed={saved}
              aria-label={saved ? `Remove ${active.race.name} ${activeChip.chip} from Season Arc` : `Add ${active.race.name} ${activeChip.chip} to Season Arc`}
              title={saved ? 'Saved in Season Arc' : 'Add to Season Arc'}
              class="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[2px] border transition-colors duration-100 {saved
                ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald'
                : 'border-ink/40 bg-sheet text-ink hover:border-ink hover:bg-sheet-alt'}"
            >
              <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                {saved ? 'bookmark_added' : 'bookmark_add'}
              </span>
            </button>
          {/if}
        </div>

        <button
          type="button"
          onclick={() => onInspectRace(active.race, active.category)}
          class="font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:text-trail-emerald underline-offset-4 hover:underline transition-colors duration-100"
        >
          VIEW STATS
        </button>
      </div>
    </div>
  </article>
{/snippet}

{#if groupedMonths.length === 0}
  <section
    class="bg-topo-contours rounded-[2px] border border-ink p-10 text-center"
  >
    <span class="material-symbols-outlined text-[36px] text-ink-muted">search_off</span>
    <h3 class="mt-2 font-display text-2xl font-bold uppercase text-ink">No matching trail races</h3>
    <p class="mt-1 font-sans text-sm text-ink-muted">
      Adjust your region, distance bucket, GPX toggle, readiness filter, or month selection to see events.
    </p>
    {#if onResetFilters}
      <button
        type="button"
        onclick={onResetFilters}
        class="mt-4 inline-flex items-center gap-1.5 rounded-[2px] border border-ink bg-ink px-4 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">filter_alt_off</span>
        <span>Reset Filters</span>
      </button>
    {/if}
  </section>
{:else if viewMode === 'table'}
  <!-- Desktop Quick Multi-Race Metric Comparison Table (clickable sortable column headers) -->
  <section class="hidden md:block overflow-hidden rounded-[2px] border border-ink bg-sheet">
    <div class="overflow-x-auto">
      <table class="w-full border-collapse text-left">
        <thead>
          <tr class="border-b border-ink bg-sheet-alt font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            {@render sortableHeader('Race / Category', 'name', 'left')}
            {@render sortableHeader('Date', 'date', 'left')}
            {@render sortableHeader('Dist', 'distanceKm', 'right')}
            {@render sortableHeader('Elev', 'elevationGainM', 'right')}
            {@render sortableHeader('Effort', 'effortKm', 'right')}
            {@render sortableHeader('COT', 'cotMinutes', 'right')}
            {@render sortableHeader('ITRA', 'itraPoints', 'right')}
            <th class="px-2.5 py-2.5 text-center">GPX</th>
            <th class="px-2.5 py-2.5 text-center">Status</th>
            <th class="px-3.5 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-dashed divide-ink/20 text-xs">
          {#each sortedTableRows as row (`${row.race.id}:${row.category.id}`)}
            {@const chip = parseCategoryChip(row.category)}
            {@const saved = isSavedInSeason(row.race.id, row.category.id)}
            <tr class="hover:bg-sheet-alt/70 transition-colors duration-100">
              <td class="px-3 py-2.5">
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    onclick={() => onInspectRace(row.race, row.category)}
                    class="font-display text-base font-bold uppercase tracking-tight text-ink hover:text-trail-emerald text-left"
                  >
                    {row.race.name}
                  </button>
                  <span class="rounded-[2px] border border-ink bg-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white dark:bg-white dark:text-slate-950">
                    {chip.chip}
                  </span>
                  {#if row.category.utmbIndex}
                    <span
                      class="inline-flex h-5 items-center rounded-[2px] px-1.5 font-mono text-[10px] font-bold uppercase leading-none {utmbIndexPillClasses(row.category.utmbIndex)}"
                      title={`UTMB Index ${row.category.utmbIndex}`}
                    >
                      UTMB {row.category.utmbIndex}
                    </span>
                  {/if}
                  {#if row.readiness !== 'unknown'}
                    <span
                      class="inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase {readinessPillClasses(row.readiness)}"
                    >
                      {readinessLabel(row.readiness)}
                    </span>
                  {/if}
                </div>
                <div class="font-sans text-[11px] text-ink-muted">
                  {row.race.location}{#if chip.nickname} · {chip.nickname}{/if}
                </div>
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-ink-muted">
                {row.race.startDate}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-ink">
                {formatMetric(row.category.distanceKm, 1, ' km')}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                {formatElevation(row.category.elevationGainM, { signed: true })}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                {formatMetric(row.metrics.effortKm, 1)}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                {row.category.overallCotMinutes
                  ? formatDuration(row.category.overallCotMinutes * 60, { compact: true })
                  : '—'}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                {#if row.category.itraPoints !== null && row.category.itraPoints !== undefined}
                  {@const itraColor = itraPointColor(row.category.itraPoints)}
                  <span
                    class="inline-flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] bg-[#18181B] font-mono text-[10px] font-bold leading-none"
                    style="border-color: {itraColor}; color: {itraColor};"
                    title={`ITRA ${row.category.itraPoints} points`}
                  >
                    {row.category.itraPoints}
                  </span>
                {/if}
              </td>
              <td class="whitespace-nowrap px-2.5 py-2.5 text-center">
                {#if row.category.gpxUrl}
                  <span class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald">
                    GPX
                  </span>
                {/if}
              </td>
              <td class="whitespace-nowrap px-2.5 py-2.5 text-center">
                <span
                  class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {statusPillClasses(row.race.status)}"
                >
                  {statusLabel(row.race.status)}
                </span>
              </td>
              <td class="whitespace-nowrap px-3.5 py-2.5 text-right">
                <div class="inline-flex items-center gap-2">
                  {#if onToggleSeasonRace}
                    <button
                      type="button"
                      onclick={() => onToggleSeasonRace(row.race.id, row.category.id)}
                      aria-pressed={saved}
                      title={saved ? 'Saved in Season Arc' : 'Add to Season Arc'}
                      class="inline-flex h-6 w-6 items-center justify-center rounded-[2px] border transition-colors duration-100 {saved
                        ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald'
                        : 'border-ink/25 bg-sheet text-ink-muted hover:border-ink hover:text-ink'}"
                    >
                      <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                        {saved ? 'bookmark_added' : 'bookmark_add'}
                      </span>
                    </button>
                  {/if}
                  <button
                    type="button"
                    onclick={() => onInspectRace(row.race, row.category)}
                    class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted hover:text-ink"
                  >
                    STATS
                  </button>
                  <button
                    type="button"
                    onclick={() => onPlanRace(row.race, row.category)}
                    class="rounded-[2px] bg-ink px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950"
                  >
                    PLAN
                  </button>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <!-- Mobile fallback always uses cards -->
  <div class="md:hidden space-y-6">
    {#each groupedMonths as group (group.monthKey)}
      <section>
        <div
          class="sticky top-[91px] z-20 -mx-4 mb-3 flex items-center justify-between border-b border-ink border-t-0 bg-sheet-alt px-4 py-2"
        >
          <h2 class="font-display text-xl font-extrabold uppercase tracking-wide text-ink">
            {group.monthLabel}
          </h2>
          <span class="font-mono text-xs font-semibold tabular-nums text-ink-muted">
            {group.races.length} {group.races.length === 1 ? 'EVENT' : 'EVENTS'}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-4">
          {#each group.races as entry (entry.race.id)}
            {@render roadbookCard(entry)}
          {/each}
        </div>
      </section>
    {/each}
  </div>
{:else if sortKey !== 'date' || sortDirection !== 'asc'}
  <div class="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
    {#each flatSortedEntries as entry (entry.race.id)}
      {@render roadbookCard(entry)}
    {/each}
  </div>
{:else}
  <div class="space-y-6 md:space-y-8">
    {#each groupedMonths as group (group.monthKey)}
      <section>
        <div
          class="sticky top-[91px] z-20 -mx-4 mb-3 flex items-center justify-between border-b border-ink border-t-0 bg-sheet-alt px-4 py-2 md:-mx-6 md:px-6"
        >
          <h2 class="font-display text-xl md:text-2xl font-extrabold uppercase tracking-wide text-ink">
            {group.monthLabel}
          </h2>
          <span class="font-mono text-xs font-semibold tabular-nums text-ink-muted">
            {group.races.length} {group.races.length === 1 ? 'EVENT' : 'EVENTS'}
          </span>
        </div>

        <div class="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
          {#each group.races as entry (entry.race.id)}
            {@render roadbookCard(entry)}
          {/each}
        </div>
      </section>
    {/each}
  </div>
{/if}
