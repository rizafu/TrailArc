<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    Race,
    RaceCategory,
    RaceRegion,
    RaceStatus,
    SeasonRace,
    UtmbIndexBucket,
  } from '../../types/domain.ts';
  import {
    computeCountdownDays,
    computeMonthBuckets,
    computeYearBuckets,
    DEFAULT_CALENDAR_FILTERS,
    enrichRaceCategories,
    estimateProfileFromItra,
    filterRaceCategories,
    seedTargetSecondsForCategory,
    type CalendarFilters,
    type RacePreloadPayload,
    type ReadinessFilter,
    type RelativeTimeFilter,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';
  import ReadinessModal from '../ReadinessModal.svelte';
  import RaceCardFeed from './RaceCardFeed.svelte';
  import RaceDetailDrawer from './RaceDetailDrawer.svelte';

  interface Props {
    profile: RunnerReadinessProfile | null;
    seasonRaces?: SeasonRace[];
    onUpdateProfile: (profile: RunnerReadinessProfile | null) => void;
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
  }

  let {
    profile,
    seasonRaces = [],
    onUpdateProfile,
    onToggleSeasonRace,
    onPlanRace,
  }: Props = $props();

  type QuickFilterId = 'all' | '20K' | '50K' | '100K' | '100M' | 'open';
  type CardSortKey = 'date' | 'distanceKm' | 'elevationGainM' | 'effortKm' | 'effortPerHr';

  let races = $state<Race[]>([]);
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);

  let filters = $state<CalendarFilters>({ ...DEFAULT_CALENDAR_FILTERS });
  let sortKey = $state<CardSortKey>('date');
  let mobileFiltersOpen = $state(false);

  // Inline ITRA PI input (synced when profile changes externally)
  let itraDraft = $state('');

  $effect(() => {
    if (!profile) {
      itraDraft = '';
    } else if (profile.source === 'itra') {
      itraDraft = String(profile.itraIndex);
    } else {
      itraDraft = '';
    }
  });

  let readinessModalOpen = $state(false);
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

  const activeCollapsibleFilterCount = $derived(
    Number(filters.year !== 'all') +
      Number(filters.region !== 'all') +
      Number(filters.province !== 'all') +
      Number(filters.utmbBucket !== 'all') +
      Number(filters.status !== 'all') +
      Number(filters.minItra !== null) +
      Number(filters.minMtLevel !== null),
  );

  const hasActiveFilters = $derived(
    filters.query.trim() !== '' ||
      activeCollapsibleFilterCount > 0 ||
      filters.relativeTime !== DEFAULT_CALENDAR_FILTERS.relativeTime ||
      filters.monthKey !== 'all' ||
      filters.readiness !== 'all' ||
      sortKey !== 'date',
  );

  const activeQuickTab = $derived.by<QuickFilterId>(() => {
    if (filters.status === 'open' && filters.utmbBucket === 'all') return 'open';
    if (filters.utmbBucket !== 'all' && filters.status === 'all') return filters.utmbBucket;
    if (filters.utmbBucket === 'all' && filters.status === 'all') return 'all';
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

  function handleItraInput(e: Event) {
    const raw = (e.currentTarget as HTMLInputElement).value.replace(/[^\d]/g, '').slice(0, 3);
    itraDraft = raw;
    if (raw === '') {
      onUpdateProfile(null);
      filters = { ...filters, readiness: 'all' };
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 200 && parsed <= 950) {
      onUpdateProfile(estimateProfileFromItra(parsed));
    }
  }

  function handleItraBlur() {
    if (itraDraft === '') return;
    const parsed = Number(itraDraft);
    if (!Number.isFinite(parsed) || parsed < 200) {
      const clamped = Math.max(200, Math.min(950, Number.isFinite(parsed) ? parsed : 420));
      itraDraft = String(clamped);
      onUpdateProfile(estimateProfileFromItra(clamped));
    } else if (parsed > 950) {
      itraDraft = '950';
      onUpdateProfile(estimateProfileFromItra(950));
    }
  }

  function clearProfile() {
    itraDraft = '';
    onUpdateProfile(null);
    filters = { ...filters, readiness: 'all' };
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

<div class="space-y-4">
  <!-- Clean Cartographic Field Guide Header -->
  <div class="flex items-baseline justify-between gap-3">
    <h1 class="font-display text-3xl md:text-4xl font-extrabold uppercase tracking-tight text-ink">
      Trail Race Calendar
    </h1>
    <span class="shrink-0 font-mono text-xs font-medium tabular-nums text-ink-muted">
      {uniqueRaceCount} {uniqueRaceCount === 1 ? 'race' : 'races'} · {filteredRows.length} cats
    </span>
  </div>

  <!-- Unified Readiness, Quick Tabs, Search/Sort, Collapsible Filters & Month Scrubber Sheet -->
  <section class="space-y-3 rounded-[2px] border border-ink bg-sheet p-3.5 md:p-4">
    <!-- Section 1 (Top): Readiness — Inline ITRA PI + Aligned Road PR Button -->
    <div class="space-y-2">
      <div class="flex w-full items-center justify-between gap-2">
        <label class="inline-flex items-center gap-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted">
          <span class="material-symbols-outlined text-[16px] text-trail-emerald" aria-hidden="true">
            verified_user
          </span>
          <span class="shrink-0">ITRA PI</span>
          <input
            type="text"
            inputmode="numeric"
            value={itraDraft}
            oninput={handleItraInput}
            onblur={handleItraBlur}
            placeholder={profile?.source === 'road-estimate' ? `~${profile.itraIndex}` : '420'}
            aria-label="ITRA Performance Index"
            class="w-16 rounded-[2px] border border-ink bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
          />
        </label>

        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onclick={() => (readinessModalOpen = true)}
            class="inline-flex items-center gap-1 rounded-[2px] border px-2.5 py-1 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {profile?.source === 'road-estimate'
              ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
              : 'border-ink bg-sheet text-ink hover:bg-sheet-alt'}"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">directions_run</span>
            <span>Road PR</span>
            {#if profile?.source === 'road-estimate'}
              <span class="font-mono text-[11px] tabular-nums">({profile.itraIndex})</span>
            {/if}
          </button>

          {#if profile}
            <button
              type="button"
              onclick={clearProfile}
              aria-label="Clear readiness profile"
              title="Clear ITRA / Road PR"
              class="inline-flex h-7 w-7 items-center justify-center rounded-[2px] border border-ink/40 text-ink-muted hover:border-ink hover:text-ink"
            >
              <span class="material-symbols-outlined text-[15px]">close</span>
            </button>
          {/if}
        </div>
      </div>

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
    </div>

    <!-- Section 2: Sharp Rectangular Quick Filter Tabs + Search + Sort + Mobile Filters Toggle -->
    <div class="space-y-2.5 border-t border-dashed border-ink/25 pt-3">
      <!-- Quick Filter Tabs (ALL, 20K, 50K, 100K, 100M, OPEN) -->
      <div
        class="flex flex-wrap items-center gap-1.5"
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
            class="rounded-[2px] border border-ink px-2.5 py-1 font-mono text-xs font-semibold uppercase transition-colors duration-100 {activeQuickTab === tab.id
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink hover:bg-sheet-alt'}"
          >
            {tab.label}
          </button>
        {/each}
      </div>

      <!-- Search Input + Sort Selector + Mobile Filters Button -->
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

          <button
            id="mobile-filters-toggle"
            type="button"
            aria-expanded={mobileFiltersOpen}
            onclick={() => (mobileFiltersOpen = !mobileFiltersOpen)}
            class="sm:hidden inline-flex w-full items-center justify-center gap-1 rounded-[2px] border border-ink px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {mobileFiltersOpen || activeCollapsibleFilterCount > 0
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink'}"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">tune</span>
            <span>Filters</span>
            {#if activeCollapsibleFilterCount > 0}
              <span class="font-mono text-[11px] tabular-nums">({activeCollapsibleFilterCount})</span>
            {/if}
          </button>
        </div>
      </div>

      <!-- Collapsible Popup Selectors (Justified Full-Width Grid) -->
      <div
        class="{mobileFiltersOpen ? 'grid' : 'hidden sm:grid'} w-full grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7"
      >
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

        <!-- Distance / UTMB Bucket -->
        <select
          aria-label="Filter by UTMB distance bucket"
          value={filters.utmbBucket}
          onchange={(e) =>
            (filters = {
              ...filters,
              utmbBucket: (e.currentTarget as HTMLSelectElement).value as 'all' | UtmbIndexBucket,
            })}
          class="w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
        >
          <option value="all">All Distances</option>
          <option value="20K">20K Bucket</option>
          <option value="50K">50K Bucket</option>
          <option value="100K">100K Bucket</option>
          <option value="100M">100M Bucket</option>
        </select>

        <!-- Status -->
        <select
          aria-label="Filter by registration status"
          value={filters.status}
          onchange={(e) =>
            (filters = {
              ...filters,
              status: (e.currentTarget as HTMLSelectElement).value as 'all' | RaceStatus,
            })}
          class="w-full rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-ink focus:outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="open">Open</option>
          <option value="closed">Closed</option>
          <option value="done">Done</option>
          <option value="rescheduled">Rescheduled</option>
          <option value="unclear">Unclear</option>
          <option value="canceled">Canceled</option>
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

    <!-- Section 3: Full-Width Justified Date Window (Upcoming | Done | All) -->
    <div class="border-t border-dashed border-ink/25 pt-3">
      <div
        class="grid w-full grid-cols-3 border border-ink rounded-[2px] divide-x divide-ink"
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
            class="w-full px-2.5 py-1.5 text-center font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {filters.relativeTime === win.id
              ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'bg-sheet text-ink-muted hover:text-ink'}"
          >
            {win.label}
          </button>
        {/each}
      </div>
    </div>

    <!-- Section 4: Scrollable Scoped Month Scrubber -->
    {#if monthBuckets.length > 0}
      <div class="flex items-center gap-1.5 overflow-x-auto border-t border-dashed border-ink/25 pt-2.5">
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
    {/if}

    <!-- Section 5 (Bottom-Right): Reset Filters -->
    {#if hasActiveFilters}
      <div class="flex w-full justify-end border-t border-dashed border-ink/25 pt-2.5">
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
  </section>

  <!-- Main Calendar Body (Chronological Roadbook Card Feed with Sticky Month Headers) -->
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

<ReadinessModal
  open={readinessModalOpen}
  initialProfile={profile}
  initialTab="road-estimate"
  onSave={(next) => {
    onUpdateProfile(next);
    readinessModalOpen = false;
  }}
  onClear={() => {
    clearProfile();
    readinessModalOpen = false;
  }}
  onClose={() => (readinessModalOpen = false)}
/>
