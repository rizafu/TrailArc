<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    Race,
    RaceCategory,
    RaceRegion,
    SeasonRace,
    UtmbIndexBucket,
  } from '../../types/domain.ts';
  import {
    computeMonthBuckets,
    computeYearBuckets,
    DEFAULT_CALENDAR_FILTERS,
    enrichRaceCategories,
    filterRaceCategories,
    seedTargetSecondsForCategory,
    type AnalyticsSortKey,
    type CalendarFilters,
    type RacePreloadPayload,
    type ReadinessFilter,
    type RelativeTimeFilter,
    type RunnerReadinessProfile,
    type SortDirection,
  } from '../../engine/index.ts';
  import type { GpxProfileMap } from './sparkline.ts';
  import { utmbIndexDotColor, utmbIndexPillClasses } from './calendarBadges.ts';
  import RaceCardFeed from './RaceCardFeed.svelte';
  import RaceDetailDrawer from './RaceDetailDrawer.svelte';

  interface Props {
    profile: RunnerReadinessProfile | null;
    seasonRaces?: SeasonRace[];
    onOpenReadiness?: () => void;
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
  }

  let {
    profile,
    seasonRaces = [],
    onOpenReadiness,
    onToggleSeasonRace,
    onPlanRace,
  }: Props = $props();

  type DistanceChipId = 'all' | UtmbIndexBucket;
  type CalendarViewMode = 'cards' | 'table';

  let races = $state<Race[]>([]);
  let gpxProfiles = $state<GpxProfileMap>({});
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);

  let filters = $state<CalendarFilters>({ ...DEFAULT_CALENDAR_FILTERS });
  let sortKey = $state<AnalyticsSortKey>('date');
  let sortDirection = $state<SortDirection>('asc');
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

  const latestDataUpdatedLabel = $derived.by(() => {
    let latestIso = '';
    for (const r of races) {
      if (r.lastVerifiedAt && r.lastVerifiedAt > latestIso) {
        latestIso = r.lastVerifiedAt;
      }
    }
    if (!latestIso) return null;
    const [y, m, d] = latestIso.split('-').map(Number);
    if (!y || !m || !d) return latestIso;
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
  });

  const enrichedRows = $derived(enrichRaceCategories(races, profile));

  // Sync month scrubber counts to ALL active non-month filters so counts never disagree or dead-end
  const rowsForMonthScrubber = $derived(
    filterRaceCategories(enrichedRows, { ...filters, monthKey: 'all' }),
  );

  const scopedRacesForMonths = $derived.by(() => {
    const unique = new Map<string, Race>();
    for (const row of rowsForMonthScrubber) {
      if (!unique.has(row.race.id)) {
        unique.set(row.race.id, row.race);
      }
    }
    return [...unique.values()];
  });

  const monthBuckets = $derived(computeMonthBuckets(scopedRacesForMonths));

  // Auto-reset monthKey if the active month drops out due to tightening another filter
  $effect(() => {
    if (
      filters.monthKey !== 'all' &&
      !monthBuckets.some((b) => b.monthKey === filters.monthKey)
    ) {
      filters = { ...filters, monthKey: 'all' };
    }
  });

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
      Boolean(filters.onlyWithGpx) ||
      filters.relativeTime !== DEFAULT_CALENDAR_FILTERS.relativeTime ||
      filters.monthKey !== 'all' ||
      sortKey !== 'date' ||
      sortDirection !== 'asc',
  );

  function selectDistanceChip(id: DistanceChipId) {
    filters = { ...filters, utmbBucket: id };
  }

  function toggleOpenOnly() {
    filters = { ...filters, status: filters.status === 'open' ? 'all' : 'open' };
  }

  function toggleGpxOnly() {
    filters = { ...filters, onlyWithGpx: !filters.onlyWithGpx };
  }

  function handleSortSelect(nextKey: AnalyticsSortKey) {
    sortKey = nextKey;
    sortDirection = nextKey === 'date' || nextKey === 'name' ? 'asc' : 'desc';
  }

  function handleTableColumnSort(nextKey: AnalyticsSortKey) {
    if (sortKey === nextKey) {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      sortKey = nextKey;
      sortDirection = nextKey === 'date' || nextKey === 'name' ? 'asc' : 'desc';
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
    sortDirection = 'asc';
  }

  let urlHydrated = $state(false);

  function hydrateFiltersFromUrl() {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const next: CalendarFilters = { ...DEFAULT_CALENDAR_FILTERS };

    const q = params.get('q');
    if (q) next.query = q;

    const bucket = params.get('bucket');
    if (bucket === '20K' || bucket === '50K' || bucket === '100K' || bucket === '100M') {
      next.utmbBucket = bucket;
    }

    if (params.get('open') === '1') next.status = 'open';
    if (params.get('gpx') === '1') next.onlyWithGpx = true;

    const time = params.get('time');
    if (time === 'all' || time === 'done' || time === 'upcoming') {
      next.relativeTime = time;
    }

    const year = params.get('year');
    if (year && /^\d{4}$/.test(year)) next.year = year;

    const region = params.get('region');
    if (region === 'indonesia' || region === 'asia_utmb' || region === 'asia_regional') {
      next.region = region;
    }

    const prov = params.get('prov');
    if (prov) next.province = prov;

    const itra = params.get('itra');
    if (itra && Number.isFinite(Number(itra)) && Number(itra) > 0) {
      next.minItra = Number(itra);
    }

    const mt = params.get('mt');
    if (mt && Number.isFinite(Number(mt)) && Number(mt) > 0) {
      next.minMtLevel = Number(mt);
    }

    const ready = params.get('ready');
    if (ready === 'ready' || ready === 'stretch') {
      next.readiness = ready;
    }

    const month = params.get('month');
    if (month && /^\d{4}-\d{2}$/.test(month)) next.monthKey = month;

    const sortParam = params.get('sort');
    if (sortParam) {
      const [k, dir] = sortParam.split(':');
      const allowedKeys: AnalyticsSortKey[] = [
        'date',
        'name',
        'distanceKm',
        'elevationGainM',
        'effortKm',
        'effortPerHr',
        'cotMinutes',
        'itraPoints',
      ];
      if (allowedKeys.includes(k as AnalyticsSortKey)) {
        sortKey = k as AnalyticsSortKey;
        sortDirection = dir === 'desc' ? 'desc' : 'asc';
      }
    }

    filters = next;
  }

  function syncUrlQueryParams(raceIdOverride?: string | null, catIdOverride?: string | null) {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const sp = url.searchParams;

      const setOrDel = (key: string, value: string | null | undefined) => {
        if (value) sp.set(key, value);
        else sp.delete(key);
      };

      setOrDel('q', filters.query.trim() || null);
      setOrDel('bucket', filters.utmbBucket !== 'all' ? filters.utmbBucket : null);
      setOrDel('open', filters.status === 'open' ? '1' : null);
      setOrDel('gpx', filters.onlyWithGpx ? '1' : null);
      setOrDel(
        'time',
        filters.relativeTime !== DEFAULT_CALENDAR_FILTERS.relativeTime ? filters.relativeTime : null,
      );
      setOrDel('year', filters.year !== 'all' ? filters.year : null);
      setOrDel('region', filters.region !== 'all' ? filters.region : null);
      setOrDel('prov', filters.province !== 'all' ? filters.province : null);
      setOrDel('itra', filters.minItra !== null ? String(filters.minItra) : null);
      setOrDel('mt', filters.minMtLevel !== null ? String(filters.minMtLevel) : null);
      setOrDel('ready', filters.readiness !== 'all' ? filters.readiness : null);
      setOrDel('month', filters.monthKey !== 'all' ? filters.monthKey : null);
      setOrDel(
        'sort',
        sortKey !== 'date' || sortDirection !== 'asc' ? `${sortKey}:${sortDirection}` : null,
      );

      if (raceIdOverride !== undefined) {
        setOrDel('race', raceIdOverride);
        setOrDel('cat', raceIdOverride ? catIdOverride ?? null : null);
      }

      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore history API restrictions
    }
  }

  // Persist active filter & sort changes into URL query params cleanly after initial hydration
  $effect(() => {
    if (!urlHydrated) return;
    void filters;
    void sortKey;
    void sortDirection;
    syncUrlQueryParams();
  });

  function openDetail(race: Race, category: RaceCategory) {
    drawerRace = race;
    drawerCategoryId = category.id;
    drawerOpen = true;
    syncUrlQueryParams(race.id, category.id);
  }

  function closeDetail() {
    drawerOpen = false;
    syncUrlQueryParams(null, null);
  }

  function triggerPlanRace(race: Race, category: RaceCategory) {
    drawerOpen = false;
    syncUrlQueryParams(null, null);
    onPlanRace({
      race,
      category,
      seededTargetSec: seedTargetSecondsForCategory(category, profile),
    });
  }

  onMount(async () => {
    hydrateFiltersFromUrl();
    isLoading = true;
    loadError = null;
    try {
      const [racesRes, profilesRes] = await Promise.all([
        fetch('./data/races.json'),
        fetch('./data/gpx-profiles.json').catch(() => null),
      ]);
      if (!racesRes.ok) throw new Error(`HTTP ${racesRes.status}`);
      races = (await racesRes.json()) as Race[];
      if (profilesRes && profilesRes.ok) {
        gpxProfiles = (await profilesRes.json()) as GpxProfileMap;
      }

      // Open RaceDetailDrawer automatically when arriving via a ?race=<id>&cat=<catId> deep-link
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const targetRaceId = params.get('race');
        const targetCatId = params.get('cat');
        if (targetRaceId) {
          const matchedRace = races.find((r) => r.id === targetRaceId);
          if (matchedRace) {
            const matchedCat =
              matchedRace.categories.find((c) => c.id === targetCatId) ??
              matchedRace.categories[0];
            if (matchedCat) {
              drawerRace = matchedRace;
              drawerCategoryId = matchedCat.id;
              drawerOpen = true;
            }
          }
        }
      }
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Unable to load race directory.';
    } finally {
      isLoading = false;
      urlHydrated = true;
    }
  });
</script>

<div class="space-y-3 md:space-y-4">
  <!-- Clean Cartographic Field Guide Header -->
  <div class="flex items-baseline justify-between gap-x-2">
    <h1 class="min-w-0 truncate font-display text-2xl sm:text-3xl md:text-4xl font-extrabold uppercase tracking-tight text-ink">
      Trail Race Calendar
    </h1>
    {#if latestDataUpdatedLabel}
      <span class="shrink-0 whitespace-nowrap font-mono text-[10px] sm:text-[11px] font-medium tabular-nums text-ink-muted">
        Updated {latestDataUpdatedLabel}
      </span>
    {/if}
  </div>

  <!-- Slim Cartographic Filter Box (keeps Race #1 visible above the fold on 375px mobile) -->
  <section class="space-y-2.5 rounded-[2px] border border-ink bg-sheet p-3 md:p-3.5">
    <!-- Row 1: Independent Toggles (OPEN, GPX) | Distance Bucket Group (ALL, 20K, 50K, 100K, 100M) -->
    <div class="relative -mx-3 md:mx-0">
      <div
        class="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 pr-9 md:flex-wrap md:overflow-visible md:px-0"
        role="group"
        aria-label="Quick race filters"
      >
        <button
          type="button"
          onclick={toggleOpenOnly}
          aria-pressed={filters.status === 'open'}
          class="inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-2 py-1 font-mono text-xs font-semibold uppercase transition-colors duration-100 {filters.status === 'open'
            ? 'border-trail-emerald bg-trail-emerald text-white'
            : 'border-ink bg-sheet text-ink hover:border-trail-emerald hover:text-trail-emerald'}"
        >
          <span
            class="h-1.5 w-1.5 rounded-full {filters.status === 'open'
              ? 'bg-white'
              : 'bg-trail-emerald'}"
            aria-hidden="true"
          ></span>
          <span>OPEN</span>
        </button>

        <button
          type="button"
          onclick={toggleGpxOnly}
          aria-pressed={Boolean(filters.onlyWithGpx)}
          class="inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-2 py-1 font-mono text-xs font-semibold uppercase transition-colors duration-100 {filters.onlyWithGpx
            ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
            : 'border-ink bg-sheet text-ink hover:bg-sheet-alt'}"
        >
          <span class="material-symbols-outlined text-[13px]" aria-hidden="true">route</span>
          <span>GPX</span>
        </button>

        <span class="mx-0.5 h-4 w-px shrink-0 bg-ink/25" aria-hidden="true"></span>

        <button
          type="button"
          onclick={() => selectDistanceChip('all')}
          aria-pressed={filters.utmbBucket === 'all'}
          class="inline-flex shrink-0 items-center rounded-[2px] border px-2 py-1 font-mono text-xs font-semibold uppercase transition-colors duration-100 {filters.utmbBucket === 'all'
            ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
            : 'border-ink bg-sheet text-ink hover:bg-sheet-alt'}"
        >
          ALL
        </button>

        {#each [
          { id: '20K', label: '20K' },
          { id: '50K', label: '50K' },
          { id: '100K', label: '100K' },
          { id: '100M', label: '100M' },
        ] as tab (tab.id)}
          {@const isSelected = filters.utmbBucket === tab.id}
          <button
            type="button"
            onclick={() => selectDistanceChip(tab.id as DistanceChipId)}
            aria-pressed={isSelected}
            class="inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-2 py-1 font-mono text-xs font-semibold uppercase transition-colors duration-100 {isSelected
              ? utmbIndexPillClasses(tab.id as UtmbIndexBucket)
              : 'border-ink bg-sheet text-ink hover:bg-sheet-alt'}"
          >
            {#if !isSelected}
              <span
                class="h-2 w-2 rounded-full"
                style="background-color: {utmbIndexDotColor(tab.id as UtmbIndexBucket)};"
                aria-hidden="true"
              ></span>
            {/if}
            <span>{tab.label}</span>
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
          value={sortKey}
          onchange={(e) => handleSortSelect((e.currentTarget as HTMLSelectElement).value as AnalyticsSortKey)}
          class="w-full sm:w-auto rounded-[2px] border border-ink bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink focus:border-trail-emerald focus:outline-none"
        >
          <option value="date">Sort: Date</option>
          <option value="distanceKm">Sort: Distance</option>
          <option value="elevationGainM">Sort: Elevation</option>
          <option value="effortKm">Sort: Effort-KM</option>
          <option value="effortPerHr">Sort: COT Rate</option>
          <option value="cotMinutes">Sort: COT</option>
          <option value="itraPoints">Sort: ITRA</option>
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
              { id: 'stretch', label: 'STRETCH' },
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
            <option value="asia_regional">Asia Trail (Non-UTMB)</option>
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
            value={filters.minItra !== null ? String(filters.minItra) : ''}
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
            value={filters.minMtLevel !== null ? String(filters.minMtLevel) : ''}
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
    </div>
  </section>

  <!-- Sticky Race & Category Results Count Strip (docks flush beneath the 56px navbar) -->
  {#if !isLoading && !loadError}
    <div
      class="sticky top-[55px] z-[25] -mx-4 flex h-9 items-center justify-between border-y border-ink bg-sheet px-4 md:-mx-6 md:px-6"
    >
      <span class="font-mono text-xs font-semibold tabular-nums text-ink">
        {uniqueRaceCount} {uniqueRaceCount === 1 ? 'race' : 'races'} · {filteredRows.length} {filteredRows.length === 1 ? 'category' : 'categories'}
      </span>

      {#if hasActiveFilters}
        <button
          type="button"
          onclick={resetFilters}
          class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:text-danger-red transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">filter_alt_off</span>
          <span>Reset</span>
        </button>
      {/if}
    </div>
  {/if}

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
      {gpxProfiles}
      {seasonRaces}
      {sortKey}
      {sortDirection}
      {viewMode}
      onSortChange={handleTableColumnSort}
      {onToggleSeasonRace}
      onResetFilters={hasActiveFilters ? resetFilters : undefined}
      onInspectRace={openDetail}
      onPlanRace={triggerPlanRace}
    />
  {/if}
</div>

<RaceDetailDrawer
  open={drawerOpen}
  race={drawerRace}
  initialCategoryId={drawerCategoryId}
  {gpxProfiles}
  {profile}
  {seasonRaces}
  {onOpenReadiness}
  {onToggleSeasonRace}
  onCategoryChange={(catId) => {
    drawerCategoryId = catId;
    if (drawerRace) syncUrlQueryParams(drawerRace.id, catId);
  }}
  onPlanRace={triggerPlanRace}
  onClose={closeDetail}
/>
