<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    Race,
    RaceCategory,
    RaceRegion,
    SeasonRace,
  } from '../../types/domain.ts';
  import {
    computeCountdownDays,
    computeMonthBuckets,
    computeYearBuckets,
    DEFAULT_CALENDAR_FILTERS,
    enrichRaceCategories,
    filterRaceCategories,
    seedTargetSecondsForCategory,
    type CalendarFilters,
    type RacePreloadPayload,
    type ReadinessFilter,
    type RelativeTimeFilter,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';
  import RaceCardFeed from './RaceCardFeed.svelte';
  import RaceDetailDrawer from './RaceDetailDrawer.svelte';

  interface Props {
    profile: RunnerReadinessProfile | null;
    seasonRaces?: SeasonRace[];
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
  }

  let {
    profile,
    seasonRaces = [],
    onToggleSeasonRace,
    onPlanRace,
  }: Props = $props();

  type QuickFilterId = 'all' | '20K' | '50K' | '100K' | '100M' | 'open';
  type CardSortKey = 'date' | 'distanceKm' | 'elevationGainM' | 'effortKm' | 'effortPerHr';
  type CalendarViewMode = 'cards' | 'table';

  let races = $state<Race[]>([]);
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);

  let filters = $state<CalendarFilters>({ ...DEFAULT_CALENDAR_FILTERS });
  let sortKey = $state<CardSortKey>('date');
  let viewMode = $state<CalendarViewMode>('cards');
  let secondaryFiltersOpen = $state(false);

  // Reset readiness filter if user clears profile via navbar Reality Check modal
  $effect(() => {
    if (!profile && filters.readiness !== 'all') {
      filters = { ...filters, readiness: 'all' };
    }
  });

  let drawerOpen = $state(false);
  let drawerRace = $state<Race | null>(null);
  let drawerCategoryId = $state<string | null>(null);

  const provinces = $derived.by(() => {
    const set = new Set<string>();
    for (const r of races) {
      if (filters.region === 'all' || r.region === filters.region) {
        set.add(r.province);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  });

  const yearBuckets = $derived(computeYearBuckets(races));

  // Scope month scrubber to the active year + relativeTime window
  const scopedRacesForMonths = $derived.by(() => {
    return races.filter((race) => {
      if (filters.year !== 'all' && !race.startDate.startsWith(filters.year)) return false;
      const days = computeCountdownDays(race.startDate);
      if (filters.relativeTime === 'upcoming' && days < 0) return false;
      if (filters.relativeTime === 'done' && days >= 0 && race.status !== 'done') return false;
      if (filters.relativeTime === 'next_30d' && (days < 0 || days > 30)) return false;
      if (filters.relativeTime === 'next_3m' && (days < 0 || days > 92)) return false;
      return true;
    });
  });

  const monthBuckets = $derived(computeMonthBuckets(scopedRacesForMonths));

  const enrichedRows = $derived(enrichRaceCategories(races, profile));
  const filteredRows = $derived(filterRaceCategories(enrichedRows, filters));

  const uniqueRaceCount = $derived(new Set(filteredRows.map((r) => r.race.id)).size);

  const activeSecondaryFilterCount = $derived(
    Number(filters.year !== 'all') +
      Number(filters.region !== 'all') +
      Number(filters.province !== 'all') +
      Number(filters.minItra !== null) +
      Number(filters.minMtLevel !== null) +
      Number(filters.readiness !== 'all'),
  );

  const hasActiveFilters = $derived(
    filters.query.trim() !== '' ||
      activeSecondaryFilterCount > 0 ||
      filters.utmbBucket !== 'all' ||
      filters.status !== 'all' ||
      filters.relativeTime !== DEFAULT_CALENDAR_FILTERS.relativeTime ||
      filters.monthKey !== 'all' ||
      sortKey !== 'date',
  );

  const activeQuickTab = $derived.by<QuickFilterId>(() => {
    if (filters.status === 'open' && filters.utmbBucket === 'all') return 'open';
    if (filters.utmbBucket !== 'all' && filters.status === 'all') return filters.utmbBucket;
    return 'all';
  });

  function selectQuickTab(id: QuickFilterId) {
    if (id === 'all') {
      filters = { ...filters, utmbBucket: 'all', status: 'all' };
    } else if (id === 'open') {
      filters = { ...filters, status: 'open', utmbBucket: 'all' };
    } else {
      filters = { ...filters, utmbBucket: id, status: 'all' };
    }
  }

  function selectYear(year: string) {
    const currentYear = new Date().getFullYear();
    const numericYear = Number(year);
    const nextRelativeTime: RelativeTimeFilter =
      year !== 'all' && Number.isFinite(numericYear) && numericYear <= currentYear && filters.relativeTime === 'upcoming'
        ? 'all'
        : filters.relativeTime;
    filters = {
      ...filters,
      year,
      relativeTime: nextRelativeTime,
      monthKey: 'all',
    };
  }

  function selectRelativeTime(relativeTime: RelativeTimeFilter) {
    filters = {
      ...filters,
      relativeTime,
      monthKey: 'all',
    };
  }

  function resetFilters() {
    filters = { ...DEFAULT_CALENDAR_FILTERS };
    sortKey = 'date';
  }

  function openDetail(race: Race, category: RaceCategory) {
    drawerRace = race;
    drawerCategoryId = category.id;
    drawerOpen = true;
  }

  function triggerPlanRace(race: Race, category: RaceCategory) {
    drawerOpen = false;
    onPlanRace({
      race,
      category,
      seededTargetSec: seedTargetSecondsForCategory(category, profile),
    });
  }

  onMount(async () => {
    isLoading = true;
    loadError = null;
    try {
      const res = await fetch('./data/races.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      races = (await res.json()) as Race[];
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Unable to load race directory.';
    } finally {
      isLoading = false;
    }
  });
</script>

<div class="space-y-3 md:space-y-4">
  <!-- Clean Cartographic Field Guide Header -->
  <div class="flex items-baseline justify-between gap-3">
    <h1 class="font-display text-2xl sm:text-3xl md:text-4xl font-extrabold uppercase tracking-tight text-ink">
      Trail Race Calendar
    </h1>
    <span class="shrink-0 font-mono text-xs font-medium tabular-nums text-ink-muted">
      {uniqueRaceCount} {uniqueRaceCount === 1 ? 'race' : 'races'} · {filteredRows.length} {filteredRows.length === 1 ? 'category' : 'categories'}
    </span>
  </div>

  <!-- Slim Cartographic Filter Box (keeps Race #1 visible above the fold on 375px mobile) -->
  <section class="space-y-2.5 rounded-[2px] border border-ink bg-sheet p-3 md:p-3.5">
    <!-- Row 1: Quick Filter Chips (single horizontal row on mobile with right fade) -->
    <div class="relative -mx-3 md:mx-0">
      <div
        class="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 pr-7 md:flex-wrap md:overflow-visible md:px-0"
        role="group"
        aria-label="Quick race filters"
      >
        {#each [
          { id: 'all', label: 'ALL' },
          { id: '20K', label: '20K' },
          { id: '50K', label: '50K' },
          { id: '100K', label: '100K' },
          { id: '100M', label: '100M' },
          { id: 'open', label: 'OPEN' },
        ] as tab (tab.id)}
          <button
            type="button"
            onclick={() => selectQuickTab(tab.id as QuickFilterId)}
            class="shrink-0 rounded-[2px] border border-ink px-2.5 py-1 font-mono text-xs font-semibold uppercase transition-colors duration-100 {activeQuickTab === tab.id
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink hover:bg-sheet-alt'}"
          >
            {tab.label}
          </button>
        {/each}
      </div>
      <div
        class="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-sheet to-transparent md:hidden"
        aria-hidden="true"
      ></div>
    </div>

    <!-- Row 2: Search + Sort + Desktop CARDS|TABLE Toggle + Collapsible FILTERS Toggle -->
    <div class="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
      <label for="cal-search" class="sr-only">Search races</label>
      <div class="relative w-full min-w-0 sm:flex-1">
        <span
          class="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[17px] text-ink-muted"
          aria-hidden="true"
        >
          search
        </span>
        <input
          id="cal-search"
          type="search"
          placeholder="Search race, mountain, city…"
          bind:value={filters.query}
          class="w-full rounded-[2px] border border-ink bg-sheet py-1.5 pl-9 pr-3 font-sans text-sm text-ink placeholder:text-ink-muted focus:border-trail-emerald focus:outline-none"
        />
      </div>

      <div class="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
        <select
          aria-label="Sort races"
          bind:value={sortKey}
          class="w-full sm:w-auto rounded-[2px] border border-ink bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink focus:border-trail-emerald focus:outline-none"
        >
          <option value="date">Sort: Date</option>
          <option value="distanceKm">Sort: Distance</option>
          <option value="elevationGainM">Sort: Elevation</option>
          <option value="effortKm">Sort: Effort-KM</option>
          <option value="effortPerHr">Sort: COT Rate</option>
        </select>

        <!-- Desktop-only CARDS | TABLE view switcher -->
        <div
          class="hidden md:inline-flex items-center divide-x divide-ink rounded-[2px] border border-ink bg-sheet"
          role="group"
          aria-label="Calendar view mode"
        >
          <button
            type="button"
            onclick={() => (viewMode = 'cards')}
            aria-pressed={viewMode === 'cards'}
            class="px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {viewMode === 'cards'
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink-muted hover:text-ink'}"
          >
            CARDS
          </button>
          <button
            type="button"
            onclick={() => (viewMode = 'table')}
            aria-pressed={viewMode === 'table'}
            class="px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {viewMode === 'table'
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink-muted hover:text-ink'}"
          >
            TABLE
          </button>
        </div>

        <!-- Unified Collapsible Secondary Filters Toggle (Mobile + Desktop) -->
        <button
          id="secondary-filters-toggle"
          type="button"
          aria-expanded={secondaryFiltersOpen}
          onclick={() => (secondaryFiltersOpen = !secondaryFiltersOpen)}
          class="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-[2px] border border-ink px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {secondaryFiltersOpen || activeSecondaryFilterCount > 0
            ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'bg-sheet text-ink hover:bg-sheet-alt'}"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">tune</span>
          <span>FILTERS</span>
          {#if activeSecondaryFilterCount > 0}
            <span
              class="rounded-[2px] bg-summit-orange px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-white"
            >
              {activeSecondaryFilterCount}
            </span>
          {/if}
        </button>
      </div>
    </div>

    <!-- Collapsible Secondary Dropdowns (Years, Regions, Provinces, ITRA Pts, MT Level + optional Readiness filter) -->
    {#if secondaryFiltersOpen}
      <div class="space-y-2.5 border-t border-dashed border-ink/25 pt-2.5">
        {#if profile}
          <div
            class="grid w-full grid-cols-3 gap-1"
            role="group"
            aria-label="Filter by personal readiness"
          >
            {#each [
              { id: 'all', label: 'ALL RACES' },
              { id: 'ready', label: 'READY' },
              { id: 'ready_or_stretch', label: 'READY + STRETCH' },
            ] as opt (opt.id)}
              <button
                type="button"
                onclick={() => (filters = { ...filters, readiness: opt.id as ReadinessFilter })}
                class="w-full rounded-[2px] border border-ink px-2 py-1 text-center font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {filters.readiness === opt.id
                  ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                  : 'bg-sheet text-ink hover:bg-sheet-alt'}"
              >
                {opt.label}
              </button>
            {/each}
          </div>
        {/if}

        <div class="grid w-full grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <!-- Year -->
          <select
            aria-label="Filter by year"
            value={filters.year}
            onchange={(e) => selectYear((e.currentTarget as HTMLSelectElement).value)}
            class="w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
          >
            <option value="all">All Years</option>
            {#each yearBuckets as yb (yb.year)}
              <option value={yb.year}>{yb.year} ({yb.raceCount})</option>
            {/each}
          </select>

          <!-- Region -->
          <select
            aria-label="Filter by region"
            value={filters.region}
            onchange={(e) =>
              (filters = {
                ...filters,
                region: (e.currentTarget as HTMLSelectElement).value as 'all' | RaceRegion,
                province: 'all',
              })}
            class="w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
          >
            <option value="all">All Regions</option>
            <option value="indonesia">Indonesia</option>
            <option value="asia_utmb">Asia UTMB</option>
          </select>

          <!-- Province / Country -->
          <select
            aria-label="Filter by province or country"
            bind:value={filters.province}
            class="col-span-2 w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none sm:col-span-1"
          >
            <option value="all">All Provinces / Countries</option>
            {#each provinces as prov (prov)}
              <option value={prov}>{prov}</option>
            {/each}
          </select>

          <!-- Min ITRA Points -->
          <select
            aria-label="Minimum ITRA points"
            value={filters.minItra ?? ''}
            onchange={(e) => {
              const val = (e.currentTarget as HTMLSelectElement).value;
              filters = { ...filters, minItra: val === '' ? null : Number(val) };
            }}
            class="w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
          >
            <option value="">ITRA Pts: Any</option>
            <option value="1">ITRA 1+</option>
            <option value="2">ITRA 2+</option>
            <option value="3">ITRA 3+</option>
            <option value="4">ITRA 4+</option>
            <option value="5">ITRA 5+</option>
          </select>

          <!-- Min Mountain Level -->
          <select
            aria-label="Minimum Mountain Level"
            value={filters.minMtLevel ?? ''}
            onchange={(e) => {
              const val = (e.currentTarget as HTMLSelectElement).value;
              filters = { ...filters, minMtLevel: val === '' ? null : Number(val) };
            }}
            class="w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
          >
            <option value="">MT Level: Any</option>
            <option value="5">MT 5+</option>
            <option value="8">MT 8+</option>
            <option value="10">MT 10+</option>
            <option value="11">MT 11–12</option>
          </select>
        </div>
      </div>
    {/if}

    <!-- Row 3: Compact Date Window (UPCOMING | DONE | ALL) + Edge-to-Edge Month Pill Scrubber -->
    <div class="space-y-2 border-t border-dashed border-ink/25 pt-2.5">
      <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div
          class="grid w-full grid-cols-3 divide-x divide-ink rounded-[2px] border border-ink md:w-64 md:shrink-0"
          role="group"
          aria-label="Date window"
        >
          {#each [
            { id: 'upcoming', label: 'UPCOMING' },
            { id: 'done', label: 'DONE' },
            { id: 'all', label: 'ALL' },
          ] as win (win.id)}
            <button
              type="button"
              onclick={() => selectRelativeTime(win.id as RelativeTimeFilter)}
              class="w-full px-2 py-1 text-center font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {filters.relativeTime === win.id
                ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                : 'bg-sheet text-ink-muted hover:text-ink'}"
            >
              {win.label}
            </button>
          {/each}
        </div>

        <!-- Edge-to-Edge Scrollable Month Scrubber with Subtle Right-Edge Fade Mask -->
        {#if monthBuckets.length > 0}
          <div class="relative -mx-3 md:mx-0 md:min-w-0 md:flex-1">
            <div
              class="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 pr-8 md:px-0 md:pr-8"
            >
              <button
                type="button"
                onclick={() => (filters = { ...filters, monthKey: 'all' })}
                class="shrink-0 rounded-[2px] border px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {filters.monthKey === 'all'
                  ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
                  : 'border-ink/40 bg-sheet text-ink-muted hover:border-ink hover:text-ink'}"
              >
                All <span class="font-mono tabular-nums">({scopedRacesForMonths.length})</span>
              </button>

              {#each monthBuckets as bucket (bucket.monthKey)}
                <button
                  type="button"
                  onclick={() => (filters = { ...filters, monthKey: bucket.monthKey })}
                  class="shrink-0 rounded-[2px] border px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {filters.monthKey === bucket.monthKey
                    ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
                    : 'border-ink/40 bg-sheet text-ink-muted hover:border-ink hover:text-ink'}"
                >
                  {bucket.shortLabel} <span class="font-mono tabular-nums">({bucket.raceCount})</span>
                </button>
              {/each}
            </div>
            <div
              class="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-sheet to-transparent"
              aria-hidden="true"
            ></div>
          </div>
        {/if}
      </div>

      {#if hasActiveFilters}
        <div class="flex w-full justify-end">
          <button
            type="button"
            onclick={resetFilters}
            class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:text-danger-red transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">filter_alt_off</span>
            <span>Reset</span>
          </button>
        </div>
      {/if}
    </div>
  </section>

  <!-- Main Calendar Body (Chronological Roadbook Card Feed or Desktop Comparison Table) -->
  {#if isLoading}
    <div
      class="rounded-[2px] border border-ink bg-sheet p-10 text-center font-sans text-sm text-ink-muted"
    >
      Loading trail race directory…
    </div>
  {:else if loadError}
    <div
      role="alert"
      class="rounded-[2px] border border-danger-red bg-status-danger-bg px-4 py-3 font-sans text-sm text-danger-red"
    >
      Failed to load race directory: {loadError}
    </div>
  {:else}
    <RaceCardFeed
      rows={filteredRows}
      {sortKey}
      {viewMode}
      onInspectRace={openDetail}
      onPlanRace={triggerPlanRace}
    />
  {/if}
</div>

<RaceDetailDrawer
  open={drawerOpen}
  race={drawerRace}
  initialCategoryId={drawerCategoryId}
  {profile}
  {seasonRaces}
  {onToggleSeasonRace}
  onPlanRace={triggerPlanRace}
  onClose={() => (drawerOpen = false)}
/>
