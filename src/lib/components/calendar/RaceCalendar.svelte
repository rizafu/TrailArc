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
    computeMonthBuckets,
    DEFAULT_CALENDAR_FILTERS,
    enrichRaceCategories,
    filterRaceCategories,
    seedTargetSecondsForCategory,
    type CalendarFilters,
    type RacePreloadPayload,
    type RelativeTimeFilter,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';
  import ReadinessBar from './ReadinessBar.svelte';
  import ReadinessModal from '../ReadinessModal.svelte';
  import RaceCardFeed from './RaceCardFeed.svelte';
  import RaceAnalyticsTable from './RaceAnalyticsTable.svelte';
  import RaceCalendarMap from './RaceCalendarMap.svelte';
  import RaceDetailDrawer from './RaceDetailDrawer.svelte';

  type CalendarViewMode = 'cards' | 'table' | 'map';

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

  let races = $state<Race[]>([]);
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);

  let viewMode = $state<CalendarViewMode>('cards');
  let filters = $state<CalendarFilters>({ ...DEFAULT_CALENDAR_FILTERS });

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

  const monthBuckets = $derived(computeMonthBuckets(races));

  const enrichedRows = $derived(enrichRaceCategories(races, profile));
  const filteredRows = $derived(filterRaceCategories(enrichedRows, filters));

  const uniqueRaceCount = $derived(new Set(filteredRows.map((r) => r.race.id)).size);

  const hasActiveFilters = $derived(
    filters.query.trim() !== '' ||
      filters.region !== 'all' ||
      filters.province !== 'all' ||
      filters.utmbBucket !== 'all' ||
      filters.status !== 'all' ||
      filters.minItra !== null ||
      filters.minMtLevel !== null ||
      filters.relativeTime !== 'all' ||
      filters.monthKey !== 'all' ||
      filters.readiness !== 'all',
  );

  function resetFilters() {
    filters = { ...DEFAULT_CALENDAR_FILTERS };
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

<div class="space-y-5">
  <!-- Header & View Mode Switcher -->
  <div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div>
      <div class="flex items-center gap-2">
        <span
          class="rounded-sm bg-secondary-container px-2 py-0.5 text-label-sm uppercase text-secondary-on-container"
        >
          Indonesia &amp; Asia UTMB
        </span>
        <span class="telemetry text-metric-sm text-on-surface-variant">
          {uniqueRaceCount} races · {filteredRows.length} categories
        </span>
      </div>
      <h1 class="mt-1 text-headline-lg text-on-surface">
        Trail Race Calendar &amp; Decision Matrix
      </h1>
      <p class="text-body-sm text-on-surface-variant">
        Compare Effort-KM, COT tightness, vertical density, historical DNF%, and launch directly into GPX Pace Studio.
      </p>
    </div>

    <!-- Segmented View Toggle: Card Feed <-> Analytics Table <-> Pin Map -->
    <div
      class="inline-flex self-start rounded border border-outline-variant bg-surface-container p-1 md:self-auto"
      role="tablist"
      aria-label="Calendar view mode"
    >
      {#each [
        { id: 'cards', label: 'Card Feed', icon: 'view_agenda' },
        { id: 'table', label: 'Analytics Table', icon: 'table_chart' },
        { id: 'map', label: 'Pin Map', icon: 'pin_drop' },
      ] as tab (tab.id)}
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === tab.id}
          onclick={() => (viewMode = tab.id as CalendarViewMode)}
          class="inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-label-md transition-colors duration-state-change {viewMode === tab.id
            ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
            : 'text-on-surface-variant hover:text-on-surface'}"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">{tab.icon}</span>
          <span>{tab.label}</span>
        </button>
      {/each}
    </div>
  </div>

  <!-- "Am I Ready?" Personal Readiness Bar -->
  <ReadinessBar
    {profile}
    readinessFilter={filters.readiness}
    onOpenModal={() => (readinessModalOpen = true)}
    onClearProfile={() => {
      onUpdateProfile(null);
      filters = { ...filters, readiness: 'all' };
    }}
    onUpdateReadinessFilter={(readiness) => (filters = { ...filters, readiness })}
  />

  <!-- Multi-Axis Filters & Month Scrubber -->
  <section
    class="space-y-3 rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
  >
    <div class="grid grid-cols-1 gap-gutter-sm sm:grid-cols-2 lg:grid-cols-6">
      <!-- Search -->
      <div class="sm:col-span-2">
        <label for="cal-search" class="sr-only">Search races</label>
        <div class="relative">
          <span
            class="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant"
            aria-hidden="true"
          >
            search
          </span>
          <input
            id="cal-search"
            type="search"
            placeholder="Search race, mountain, city…"
            bind:value={filters.query}
            class="w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high py-1.5 pl-9 pr-3 text-body-md text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
      </div>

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
        class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="all">All Regions</option>
        <option value="indonesia">Indonesia</option>
        <option value="asia_utmb">Asia UTMB / Regional</option>
      </select>

      <!-- Province / Country -->
      <select
        aria-label="Filter by province or country"
        bind:value={filters.province}
        class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="all">All Provinces / Countries</option>
        {#each provinces as prov (prov)}
          <option value={prov}>{prov}</option>
        {/each}
      </select>

      <!-- UTMB / Distance Bucket -->
      <select
        aria-label="Filter by UTMB distance bucket"
        value={filters.utmbBucket}
        onchange={(e) =>
          (filters = {
            ...filters,
            utmbBucket: (e.currentTarget as HTMLSelectElement).value as 'all' | UtmbIndexBucket,
          })}
        class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="all">All Distances (20K–100M)</option>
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
        class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="all">All Statuses</option>
        <option value="open">Open</option>
        <option value="closed">Closed</option>
        <option value="done">Done</option>
        <option value="rescheduled">Rescheduled</option>
        <option value="unclear">Unclear</option>
        <option value="canceled">Canceled</option>
      </select>
    </div>

    <!-- Secondary Filter Row: ITRA, MT Level, Relative Time, Reset -->
    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/60 pt-3">
      <div class="flex flex-wrap items-center gap-2">
        <select
          aria-label="Minimum ITRA points"
          value={filters.minItra ?? ''}
          onchange={(e) => {
            const val = (e.currentTarget as HTMLSelectElement).value;
            filters = { ...filters, minItra: val === '' ? null : Number(val) };
          }}
          class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1 text-body-sm text-on-surface focus:border-primary focus:outline-none"
        >
          <option value="">ITRA: Any</option>
          <option value="1">ITRA 1+</option>
          <option value="2">ITRA 2+</option>
          <option value="3">ITRA 3+</option>
          <option value="4">ITRA 4+</option>
          <option value="5">ITRA 5+</option>
        </select>

        <select
          aria-label="Minimum Mountain Level"
          value={filters.minMtLevel ?? ''}
          onchange={(e) => {
            const val = (e.currentTarget as HTMLSelectElement).value;
            filters = { ...filters, minMtLevel: val === '' ? null : Number(val) };
          }}
          class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1 text-body-sm text-on-surface focus:border-primary focus:outline-none"
        >
          <option value="">MT Level: Any</option>
          <option value="5">MT 5+</option>
          <option value="8">MT 8+</option>
          <option value="10">MT 10+</option>
          <option value="11">MT 11–12</option>
        </select>

        <div
          class="flex items-center gap-1 rounded border border-outline-variant bg-surface-container p-0.5"
          role="group"
          aria-label="Relative date window"
        >
          {#each [
            { id: 'all', label: 'All Dates' },
            { id: 'upcoming', label: 'Upcoming' },
            { id: 'next_30d', label: 'Next 30d' },
            { id: 'next_3m', label: 'Next 3m' },
          ] as win (win.id)}
            <button
              type="button"
              onclick={() =>
                (filters = { ...filters, relativeTime: win.id as RelativeTimeFilter })}
              class="rounded-sm px-2 py-0.5 text-label-sm transition-colors duration-state-change {filters.relativeTime === win.id
                ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'}"
            >
              {win.label}
            </button>
          {/each}
        </div>
      </div>

      {#if hasActiveFilters}
        <button
          type="button"
          onclick={resetFilters}
          class="inline-flex items-center gap-1 text-label-md text-primary hover:underline"
        >
          <span class="material-symbols-outlined text-[16px]">filter_alt_off</span>
          Clear filters
        </button>
      {/if}
    </div>

    <!-- Month Scrubber with Race Counts -->
    <div class="flex items-center gap-1.5 overflow-x-auto border-t border-outline-variant/60 pt-3">
      <button
        type="button"
        onclick={() => (filters = { ...filters, monthKey: 'all' })}
        class="shrink-0 rounded-sm border px-2.5 py-1 text-label-sm transition-colors duration-state-change {filters.monthKey === 'all'
          ? 'border-primary bg-secondary-container text-secondary-on-container'
          : 'border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
      >
        All <span class="telemetry">({races.length})</span>
      </button>

      {#each monthBuckets as bucket (bucket.monthKey)}
        <button
          type="button"
          onclick={() => (filters = { ...filters, monthKey: bucket.monthKey })}
          class="shrink-0 rounded-sm border px-2.5 py-1 text-label-sm transition-colors duration-state-change {filters.monthKey === bucket.monthKey
            ? 'border-primary bg-secondary-container text-secondary-on-container'
            : 'border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
        >
          {bucket.shortLabel} <span class="telemetry">({bucket.raceCount})</span>
        </button>
      {/each}
    </div>
  </section>

  <!-- Main Calendar Body -->
  {#if isLoading}
    <div
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-10 text-center text-body-md text-on-surface-variant"
    >
      Loading trail race directory…
    </div>
  {:else if loadError}
    <div
      role="alert"
      class="rounded-md border border-status-danger bg-status-danger-bg px-4 py-3 text-body-md text-status-danger"
    >
      Failed to load race directory: {loadError}
    </div>
  {:else if viewMode === 'cards'}
    <RaceCardFeed rows={filteredRows} onInspectRace={openDetail} onPlanRace={triggerPlanRace} />
  {:else if viewMode === 'table'}
    <RaceAnalyticsTable
      rows={filteredRows}
      onInspectRace={openDetail}
      onPlanRace={triggerPlanRace}
    />
  {:else}
    <RaceCalendarMap rows={filteredRows} onInspectRace={openDetail} onPlanRace={triggerPlanRace} />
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
  onSave={(next) => {
    onUpdateProfile(next);
    readinessModalOpen = false;
  }}
  onClear={() => {
    onUpdateProfile(null);
    filters = { ...filters, readiness: 'all' };
    readinessModalOpen = false;
  }}
  onClose={() => (readinessModalOpen = false)}
/>
