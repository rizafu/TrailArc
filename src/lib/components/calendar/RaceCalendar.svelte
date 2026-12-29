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
  import { localeStore } from '../../stores/locale.svelte.ts';

  interface Props {
    profile: RunnerReadinessProfile | null;
    seasonRaces?: SeasonRace[];
    deepLinkRaceId?: string | null;
    deepLinkCategoryId?: string | null;
    onOpenReadiness?: () => void;
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onSyncRaceRoute?: (raceId: string | null, categoryId: string | null) => void;
    onCompareRaces?: (aKey: string, bKey?: string) => void;
    onOpenCompare?: () => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
  }

  let {
    profile,
    seasonRaces = [],
    deepLinkRaceId = null,
    deepLinkCategoryId = null,
    onOpenReadiness,
    onToggleSeasonRace,
    onSyncRaceRoute,
    onCompareRaces,
    onOpenCompare,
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

  function syncUrlQueryParams() {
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
      sp.delete('race');
      sp.delete('cat');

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

  // Reactively sync Event Detail Drawer with clean /race/:id/:cat deep-links & browser Back/Forward
  $effect(() => {
    if (races.length === 0) return;
    if (!deepLinkRaceId) {
      if (drawerOpen) drawerOpen = false;
      return;
    }
    const matchedRace = races.find((r) => r.id === deepLinkRaceId);
    if (!matchedRace) return;
    const matchedCat =
      matchedRace.categories.find((c) => c.id === deepLinkCategoryId) ??
      matchedRace.categories[0];
    if (matchedCat) {
      drawerRace = matchedRace;
      drawerCategoryId = matchedCat.id;
      drawerOpen = true;
    }
  });

  function openDetail(race: Race, category: RaceCategory) {
    drawerRace = race;
    drawerCategoryId = category.id;
    drawerOpen = true;
    onSyncRaceRoute?.(race.id, category.id);
  }

  function closeDetail() {
    drawerOpen = false;
    onSyncRaceRoute?.(null, null);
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
    hydrateFiltersFromUrl();
    isLoading = true;
    loadError = null;
    try {
      const [racesRes, profilesRes] = await Promise.all([
        fetch('/data/races.json'),
        fetch('/data/gpx-profiles.json').catch(() => null),
      ]);
      if (!racesRes.ok) throw new Error(`HTTP ${racesRes.status}`);
      races = (await racesRes.json()) as Race[];
      if (profilesRes && profilesRes.ok) {
        gpxProfiles = (await profilesRes.json()) as GpxProfileMap;
      }
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Unable to load race directory.';
    } finally {
      isLoading = false;
      urlHydrated = true;
    }
  });
</script>

<div class="space-y-4">
  <!-- Clean Editorial Header -->
  <div class="flex items-center justify-between gap-x-2">
    <h1 class="min-w-0 truncate font-sans text-2xl sm:text-[28px] font-bold tracking-tight text-ink">
      {localeStore.t('Trail Race Calendar', 'Kalender Lomba Trail')}
    </h1>
    <div class="flex shrink-0 items-center gap-2">
      {#if latestDataUpdatedLabel}
        <span class="hidden sm:inline whitespace-nowrap font-mono text-[11px] font-medium tabular-nums text-ink-muted">
          {localeStore.t('Updated', 'Diperbarui')} {latestDataUpdatedLabel}
        </span>
      {/if}
      {#if onOpenCompare}
        <button
          type="button"
          onclick={onOpenCompare}
          class="inline-flex h-8 items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">compare_arrows</span>
          <span>{localeStore.t('Compare', 'Bandingkan')}</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- Calm Hairline Filter Bar (keeps Race #1 visible above the fold on 375px mobile) -->
  <section class="space-y-3 rounded-lg border border-outline-variant bg-sheet p-3.5 md:p-4">
    <!-- Row 1: Independent Toggles (OPEN, GPX) | Distance Bucket Group (ALL, 20K, 50K, 100K, 100M) -->
    <div class="relative -mx-3.5 md:mx-0">
      <div
        class="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3.5 pr-9 md:flex-wrap md:overflow-visible md:px-0"
        role="group"
        aria-label={localeStore.t('Quick race filters', 'Filter lomba cepat')}
      >
        <button
          type="button"
          onclick={toggleOpenOnly}
          aria-pressed={filters.status === 'open'}
          class="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-sans text-xs font-medium transition-colors duration-100 {filters.status === 'open'
            ? 'border-trail-emerald bg-trail-emerald text-white'
            : 'border-outline-variant bg-sheet text-ink hover:border-trail-emerald hover:text-trail-emerald'}"
        >
          <span
            class="h-1.5 w-1.5 rounded-full {filters.status === 'open'
              ? 'bg-white'
              : 'bg-trail-emerald'}"
            aria-hidden="true"
          ></span>
          <span>{localeStore.t('Open', 'Buka')}</span>
        </button>

        <button
          type="button"
          onclick={toggleGpxOnly}
          aria-pressed={Boolean(filters.onlyWithGpx)}
          class="inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 font-sans text-xs font-medium transition-colors duration-100 {filters.onlyWithGpx
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
            : 'border-outline-variant bg-sheet text-ink hover:border-ink/40'}"
        >
          <span class="material-symbols-outlined text-[14px]" aria-hidden="true">route</span>
          <span>GPX</span>
        </button>

        <span class="mx-0.5 h-4 w-px shrink-0 bg-outline-variant" aria-hidden="true"></span>

        <button
          type="button"
          onclick={() => selectDistanceChip('all')}
          aria-pressed={filters.utmbBucket === 'all'}
          class="inline-flex shrink-0 items-center rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors duration-100 {filters.utmbBucket === 'all'
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
            : 'border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink'}"
        >
          {localeStore.t('All', 'Semua')}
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
            class="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors duration-100 {isSelected
              ? utmbIndexPillClasses(tab.id as UtmbIndexBucket)
              : 'border-outline-variant bg-sheet text-ink hover:border-ink/40'}"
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
      <label for="cal-search" class="sr-only">{localeStore.t('Search races', 'Cari lomba')}</label>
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
          placeholder={localeStore.t('Search race, mountain, city…', 'Cari lomba, gunung, kota…')}
          bind:value={filters.query}
          class="w-full rounded-md border border-outline-variant bg-sheet py-1.5 pl-9 pr-3 font-sans text-sm text-ink placeholder:text-ink-muted focus:border-trail-emerald focus:outline-none"
        />
      </div>

      <div class="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
        <select
          aria-label={localeStore.t('Sort races', 'Urutkan lomba')}
          value={sortKey}
          onchange={(e) => handleSortSelect((e.currentTarget as HTMLSelectElement).value as AnalyticsSortKey)}
          class="w-full sm:w-auto rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs font-medium text-ink focus:border-trail-emerald focus:outline-none"
        >
          <option value="date">{localeStore.t('Sort: Date', 'Urut: Tanggal')}</option>
          <option value="distanceKm">{localeStore.t('Sort: Distance', 'Urut: Jarak')}</option>
          <option value="elevationGainM">{localeStore.t('Sort: Elevation', 'Urut: Elevasi')}</option>
          <option value="effortKm">{localeStore.t('Sort: Effort-KM', 'Urut: Effort-KM')}</option>
          <option value="effortPerHr">{localeStore.t('Sort: COT Rate', 'Urut: Laju COT')}</option>
          <option value="cotMinutes">{localeStore.t('Sort: COT', 'Urut: COT')}</option>
          <option value="itraPoints">{localeStore.t('Sort: ITRA', 'Urut: ITRA')}</option>
        </select>

        <!-- Desktop-only CARDS | TABLE view switcher -->
        <div
          class="hidden md:inline-flex items-center rounded-md border border-outline-variant bg-surface-container p-0.5"
          role="group"
          aria-label={localeStore.t('Calendar view mode', 'Mode tampilan kalender')}
        >
          <button
            type="button"
            onclick={() => (viewMode = 'cards')}
            aria-pressed={viewMode === 'cards'}
            class="rounded-sm px-2.5 py-1 font-sans text-xs font-medium transition-colors duration-100 {viewMode === 'cards'
              ? 'bg-sheet text-ink font-semibold'
              : 'text-ink-muted hover:text-ink'}"
          >
            {localeStore.t('Cards', 'Kartu')}
          </button>
          <button
            type="button"
            onclick={() => (viewMode = 'table')}
            aria-pressed={viewMode === 'table'}
            class="rounded-sm px-2.5 py-1 font-sans text-xs font-medium transition-colors duration-100 {viewMode === 'table'
              ? 'bg-sheet text-ink font-semibold'
              : 'text-ink-muted hover:text-ink'}"
          >
            {localeStore.t('Table', 'Tabel')}
          </button>
        </div>

        <!-- Unified Collapsible Secondary Filters Toggle (Mobile + Desktop) -->
        <button
          id="secondary-filters-toggle"
          type="button"
          aria-expanded={secondaryFiltersOpen}
          onclick={() => (secondaryFiltersOpen = !secondaryFiltersOpen)}
          class="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 font-sans text-xs font-medium transition-colors duration-100 {secondaryFiltersOpen || activeSecondaryFilterCount > 0
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
            : 'border-outline-variant bg-sheet text-ink hover:border-ink/40'}"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">tune</span>
          <span>{localeStore.t('Filters', 'Filter')}</span>
          {#if activeSecondaryFilterCount > 0}
            <span
              class="rounded-full bg-trail-emerald px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-white"
            >
              {activeSecondaryFilterCount}
            </span>
          {/if}
        </button>
      </div>
    </div>

    <!-- Collapsible Secondary Dropdowns (Years, Regions, Provinces, ITRA Pts, MT Level + optional Readiness filter) -->
    {#if secondaryFiltersOpen}
      <div class="space-y-2.5 border-t border-grid-line pt-3">
        {#if profile}
          <div
            class="grid w-full grid-cols-3 gap-1.5"
            role="group"
            aria-label={localeStore.t('Filter by personal readiness', 'Filter berdasarkan kesiapan')}
          >
            {#each [
              { id: 'all', label: localeStore.t('All Races', 'Semua Lomba') },
              { id: 'ready', label: localeStore.t('Ready', 'Siap') },
              { id: 'stretch', label: localeStore.t('Stretch', 'Menantang') },
            ] as opt (opt.id)}
              <button
                type="button"
                onclick={() => (filters = { ...filters, readiness: opt.id as ReadinessFilter })}
                class="w-full rounded-md border px-2 py-1 text-center font-sans text-xs font-medium transition-colors duration-100 {filters.readiness === opt.id
                  ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
                  : 'border-outline-variant bg-sheet text-ink-muted hover:text-ink'}"
              >
                {opt.label}
              </button>
            {/each}
          </div>
        {/if}

        <div class="grid w-full grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <!-- Year -->
          <select
            aria-label={localeStore.t('Filter by year', 'Filter tahun')}
            value={filters.year}
            onchange={(e) => selectYear((e.currentTarget as HTMLSelectElement).value)}
            class="w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
          >
            <option value="all">{localeStore.t('All Years', 'Semua Tahun')}</option>
            {#each yearBuckets as yb (yb.year)}
              <option value={yb.year}>{yb.year} ({yb.raceCount})</option>
            {/each}
          </select>

          <!-- Region -->
          <select
            aria-label={localeStore.t('Filter by region', 'Filter wilayah')}
            value={filters.region}
            onchange={(e) =>
              (filters = {
                ...filters,
                region: (e.currentTarget as HTMLSelectElement).value as 'all' | RaceRegion,
                province: 'all',
              })}
            class="w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
          >
            <option value="all">{localeStore.t('All Regions', 'Semua Wilayah')}</option>
            <option value="indonesia">Indonesia</option>
            <option value="asia_utmb">Asia UTMB</option>
            <option value="asia_regional">Asia Trail (Non-UTMB)</option>
          </select>

          <!-- Province / Country -->
          <select
            aria-label={localeStore.t('Filter by province or country', 'Filter provinsi atau negara')}
            bind:value={filters.province}
            class="col-span-2 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none sm:col-span-1"
          >
            <option value="all">{localeStore.t('All Provinces / Countries', 'Semua Provinsi / Negara')}</option>
            {#each provinces as prov (prov)}
              <option value={prov}>{prov}</option>
            {/each}
          </select>

          <!-- Min ITRA Points -->
          <select
            aria-label={localeStore.t('Minimum ITRA points', 'Poin ITRA minimum')}
            value={filters.minItra !== null ? String(filters.minItra) : ''}
            onchange={(e) => {
              const val = (e.currentTarget as HTMLSelectElement).value;
              filters = { ...filters, minItra: val === '' ? null : Number(val) };
            }}
            class="w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
          >
            <option value="">{localeStore.t('ITRA Pts: Any', 'Poin ITRA: Semua')}</option>
            <option value="1">ITRA 1+</option>
            <option value="2">ITRA 2+</option>
            <option value="3">ITRA 3+</option>
            <option value="4">ITRA 4+</option>
            <option value="5">ITRA 5+</option>
          </select>

          <!-- Min Mountain Level -->
          <select
            aria-label={localeStore.t('Minimum Mountain Level', 'Level Gunung minimum')}
            value={filters.minMtLevel !== null ? String(filters.minMtLevel) : ''}
            onchange={(e) => {
              const val = (e.currentTarget as HTMLSelectElement).value;
              filters = { ...filters, minMtLevel: val === '' ? null : Number(val) };
            }}
            class="w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
          >
            <option value="">{localeStore.t('MT Level: Any', 'Level MT: Semua')}</option>
            <option value="5">MT 5+</option>
            <option value="8">MT 8+</option>
            <option value="10">MT 10+</option>
            <option value="11">MT 11–12</option>
          </select>
        </div>
      </div>
    {/if}

    <!-- Row 3: Compact Date Window (Upcoming | Done | All) + Edge-to-Edge Month Pill Scrubber -->
    <div class="space-y-2 border-t border-grid-line pt-3">
      <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div
          class="grid w-full grid-cols-3 rounded-md border border-outline-variant bg-surface-container p-0.5 md:w-64 md:shrink-0"
          role="group"
          aria-label={localeStore.t('Date window', 'Rentang waktu')}
        >
          {#each [
            { id: 'upcoming', label: localeStore.t('Upcoming', 'Mendatang') },
            { id: 'done', label: localeStore.t('Done', 'Selesai') },
            { id: 'all', label: localeStore.t('All', 'Semua') },
          ] as win (win.id)}
            <button
              type="button"
              onclick={() => selectRelativeTime(win.id as RelativeTimeFilter)}
              class="w-full rounded-sm px-2 py-1 text-center font-sans text-xs font-medium transition-colors duration-100 {filters.relativeTime === win.id
                ? 'bg-sheet text-ink font-semibold'
                : 'text-ink-muted hover:text-ink'}"
            >
              {win.label}
            </button>
          {/each}
        </div>

        <!-- Edge-to-Edge Scrollable Month Scrubber with Subtle Right-Edge Fade Mask -->
        {#if monthBuckets.length > 0}
          <div class="relative -mx-3.5 md:mx-0 md:min-w-0 md:flex-1">
            <div
              class="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3.5 pr-8 md:px-0 md:pr-8"
            >
              <button
                type="button"
                onclick={() => (filters = { ...filters, monthKey: 'all' })}
                class="shrink-0 rounded-full border px-3 py-1 font-sans text-xs font-medium transition-colors duration-100 {filters.monthKey === 'all'
                  ? 'border-trail-emerald bg-trail-emerald text-white'
                  : 'border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink'}"
              >
                {localeStore.t('All', 'Semua')} <span class="font-mono text-[11px] tabular-nums opacity-85">({scopedRacesForMonths.length})</span>
              </button>

              {#each monthBuckets as bucket (bucket.monthKey)}
                <button
                  type="button"
                  onclick={() => (filters = { ...filters, monthKey: bucket.monthKey })}
                  class="shrink-0 rounded-full border px-3 py-1 font-sans text-xs font-medium transition-colors duration-100 {filters.monthKey === bucket.monthKey
                    ? 'border-trail-emerald bg-trail-emerald text-white'
                    : 'border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink'}"
                >
                  {bucket.shortLabel} <span class="font-mono text-[11px] tabular-nums opacity-85">({bucket.raceCount})</span>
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
      class="sticky top-[55px] z-[25] -mx-4 flex h-9 items-center justify-between border-y border-outline-variant bg-sheet/95 px-4 backdrop-blur md:-mx-6 md:px-6"
    >
      <span class="font-mono text-xs font-medium tabular-nums text-ink-muted">
        <strong class="text-ink">{uniqueRaceCount}</strong> {localeStore.t(uniqueRaceCount === 1 ? 'race' : 'races', 'lomba')} · {filteredRows.length} {localeStore.t(filteredRows.length === 1 ? 'category' : 'categories', 'kategori')}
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
      class="rounded-lg border border-outline-variant bg-sheet p-10 text-center font-sans text-sm text-ink-muted"
    >
      {localeStore.t('Loading trail race directory…', 'Memuat katalog lomba trail…')}
    </div>
  {:else if loadError}
    <div
      role="alert"
      class="rounded-lg border border-danger-red/40 bg-status-danger-bg px-4 py-3 font-sans text-sm text-danger-red"
    >
      {localeStore.t('Failed to load race directory:', 'Gagal memuat katalog lomba:')} {loadError}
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
  allRaces={races}
  {gpxProfiles}
  {profile}
  {seasonRaces}
  {onOpenReadiness}
  {onToggleSeasonRace}
  onInspectSimilar={openDetail}
  onCompareRaces={onCompareRaces
    ? (aKey, bKey) => {
        drawerOpen = false;
        onCompareRaces(aKey, bKey);
      }
    : undefined}
  onCategoryChange={(catId) => {
    drawerCategoryId = catId;
    if (drawerRace) onSyncRaceRoute?.(drawerRace.id, catId);
  }}
  onPlanRace={triggerPlanRace}
  onClose={closeDetail}
/>
