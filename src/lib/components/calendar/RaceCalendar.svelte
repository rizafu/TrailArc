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
    formatDuration,
    ROAD_PR_PRESETS,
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

  let races = $state<Race[]>([]);
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);

  let filters = $state<CalendarFilters>({ ...DEFAULT_CALENDAR_FILTERS });
  let mobileFiltersOpen = $state(false);

  // Inline ITRA PI input (synced with profile when profile changes externally)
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

  const roadPrSummary = $derived.by(() => {
    if (!profile || profile.source !== 'road-estimate' || !profile.roadPr) return null;
    const preset = ROAD_PR_PRESETS.find(
      (p) => Math.abs(p.distanceKm - profile.roadPr!.distanceKm) < 0.25,
    );
    const label = preset ? preset.label : `${profile.roadPr.distanceKm}K`;
    return `${label} ${formatDuration(profile.roadPr.timeSeconds)}`;
  });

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

  // Scope month scrubber to the currently active year + relativeTime window
  const scopedRacesForMonths = $derived.by(() => {
    return races.filter((race) => {
      if (filters.year !== 'all' && !race.startDate.startsWith(filters.year)) return false;
      const days = computeCountdownDays(race.startDate);
      if (filters.relativeTime === 'upcoming' && days < 0) return false;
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
    Number(filters.region !== 'all') +
      Number(filters.province !== 'all') +
      Number(filters.utmbBucket !== 'all') +
      Number(filters.status !== 'all') +
      Number(filters.minItra !== null) +
      Number(filters.minMtLevel !== null),
  );

  const hasActiveFilters = $derived(
    filters.query.trim() !== '' ||
      activeSecondaryFilterCount > 0 ||
      filters.year !== 'all' ||
      filters.relativeTime !== DEFAULT_CALENDAR_FILTERS.relativeTime ||
      filters.monthKey !== 'all' ||
      filters.readiness !== 'all',
  );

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
    // Picking the current or a past year switches to All Dates so full-year races are visible immediately
    const nextRelativeTime: RelativeTimeFilter =
      year !== 'all' && Number.isFinite(numericYear) && numericYear <= currentYear && filters.relativeTime !== 'all'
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
  <!-- Clean Minimal Header -->
  <div class="flex items-baseline justify-between gap-3">
    <h1 class="text-headline-md md:text-headline-lg text-on-surface">Trail Race Calendar</h1>
    <span class="shrink-0 telemetry text-metric-sm text-on-surface-variant">
      {uniqueRaceCount} {uniqueRaceCount === 1 ? 'race' : 'races'} · {filteredRows.length} cats
    </span>
  </div>

  <!-- Unified Search, Readiness (Inline ITRA PI + Road PR), Time/Year & Filters Card -->
  <section
    class="space-y-3 rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-3.5 md:p-4"
  >
    <!-- Row 1: Search + Mobile Filters Toggle + Primary Dropdowns (sm+) -->
    <div class="grid grid-cols-1 gap-gutter-sm sm:grid-cols-2 lg:grid-cols-6">
      <div class="flex items-center gap-2 sm:col-span-2">
        <label for="cal-search" class="sr-only">Search races</label>
        <div class="relative flex-1">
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

        <button
          id="mobile-filters-toggle"
          type="button"
          aria-expanded={mobileFiltersOpen}
          onclick={() => (mobileFiltersOpen = !mobileFiltersOpen)}
          class="sm:hidden inline-flex shrink-0 items-center gap-1 rounded border px-2.5 py-1.5 text-label-md transition-colors duration-state-change {mobileFiltersOpen || activeSecondaryFilterCount > 0
            ? 'border-primary bg-secondary-container text-secondary-on-container'
            : 'border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface'}"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">tune</span>
          <span>Filters</span>
          {#if activeSecondaryFilterCount > 0}
            <span class="telemetry text-label-sm font-bold">({activeSecondaryFilterCount})</span>
          {/if}
        </button>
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
        class="{mobileFiltersOpen ? 'block' : 'hidden sm:block'} rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="all">All Regions</option>
        <option value="indonesia">Indonesia</option>
        <option value="asia_utmb">Asia UTMB / Regional</option>
      </select>

      <!-- Province / Country -->
      <select
        aria-label="Filter by province or country"
        bind:value={filters.province}
        class="{mobileFiltersOpen ? 'block' : 'hidden sm:block'} rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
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
        class="{mobileFiltersOpen ? 'block' : 'hidden sm:block'} rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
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
        class="{mobileFiltersOpen ? 'block' : 'hidden sm:block'} rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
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

    <!-- Collapsible Extra Dropdowns (ITRA Points & MT Level) -->
    <div class="{mobileFiltersOpen ? 'grid' : 'hidden sm:flex'} grid-cols-2 gap-2 sm:flex-wrap sm:items-center">
      <select
        aria-label="Minimum ITRA points"
        value={filters.minItra ?? ''}
        onchange={(e) => {
          const val = (e.currentTarget as HTMLSelectElement).value;
          filters = { ...filters, minItra: val === '' ? null : Number(val) };
        }}
        class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1 text-body-sm text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="">ITRA Pts: Any</option>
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
    </div>

    <!-- Row 2: Inline ITRA PI Input + Road PR Launcher + Readiness Filter -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <label class="inline-flex items-center gap-1.5 text-label-sm uppercase text-on-surface-variant">
          <span class="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
            verified_user
          </span>
          <span>ITRA PI</span>
          <input
            type="text"
            inputmode="numeric"
            value={itraDraft}
            oninput={handleItraInput}
            onblur={handleItraBlur}
            placeholder={profile?.source === 'road-estimate' ? `~${profile.itraIndex}` : '420'}
            aria-label="ITRA Performance Index"
            class="w-16 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
          />
        </label>

        <button
          type="button"
          onclick={() => (readinessModalOpen = true)}
          class="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-label-sm transition-colors duration-state-change {profile?.source === 'road-estimate'
            ? 'border-primary bg-secondary-container text-secondary-on-container'
            : 'border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface hover:border-primary hover:text-primary'}"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">directions_run</span>
          {#if roadPrSummary}
            <span class="telemetry">Est. {profile?.itraIndex} · {roadPrSummary}</span>
          {:else}
            <span>Estimate via Road PR</span>
          {/if}
        </button>

        {#if profile}
          <button
            type="button"
            onclick={clearProfile}
            aria-label="Clear readiness profile"
            class="inline-flex items-center text-on-surface-variant hover:text-on-surface"
            title="Clear ITRA / Road PR"
          >
            <span class="material-symbols-outlined text-[16px]">close</span>
          </button>
        {/if}
      </div>

      {#if profile}
        <div
          class="flex items-center gap-0.5 rounded border border-outline-variant bg-surface-container p-0.5"
          role="group"
          aria-label="Filter by personal readiness"
        >
          {#each [
            { id: 'all', label: 'All' },
            { id: 'ready', label: 'Ready' },
            { id: 'ready_or_stretch', label: 'Ready+' },
          ] as opt (opt.id)}
            <button
              type="button"
              onclick={() => (filters = { ...filters, readiness: opt.id as ReadinessFilter })}
              class="rounded-sm px-2 py-0.5 text-label-sm transition-colors duration-state-change {filters.readiness === opt.id
                ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'}"
            >
              {opt.label}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <!-- Row 3: Time Window (Upcoming Default) + Year Filter + Clear -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <!-- Relative Time Window -->
        <div
          class="flex items-center gap-0.5 rounded border border-outline-variant bg-surface-container p-0.5"
          role="group"
          aria-label="Date window"
        >
          {#each [
            { id: 'upcoming', label: 'Upcoming' },
            { id: 'next_30d', label: '30d' },
            { id: 'next_3m', label: '3m' },
            { id: 'all', label: 'All' },
          ] as win (win.id)}
            <button
              type="button"
              onclick={() => selectRelativeTime(win.id as RelativeTimeFilter)}
              class="rounded-sm px-2 py-0.5 text-label-sm transition-colors duration-state-change {filters.relativeTime === win.id
                ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'}"
            >
              {win.label}
            </button>
          {/each}
        </div>

        <!-- Year Filter -->
        {#if yearBuckets.length > 0}
          <div
            class="flex items-center gap-0.5 rounded border border-outline-variant bg-surface-container p-0.5"
            role="group"
            aria-label="Filter by year"
          >
            <button
              type="button"
              onclick={() => selectYear('all')}
              class="rounded-sm px-2 py-0.5 text-label-sm transition-colors duration-state-change {filters.year === 'all'
                ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'}"
            >
              All Yr
            </button>
            {#each yearBuckets as yb (yb.year)}
              <button
                type="button"
                onclick={() => selectYear(yb.year)}
                class="rounded-sm px-2 py-0.5 telemetry text-label-sm transition-colors duration-state-change {filters.year === yb.year
                  ? 'bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface'}"
              >
                {yb.year}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      {#if hasActiveFilters}
        <button
          type="button"
          onclick={resetFilters}
          class="inline-flex items-center gap-1 text-label-sm text-primary hover:underline"
        >
          <span class="material-symbols-outlined text-[15px]">filter_alt_off</span>
          Reset
        </button>
      {/if}
    </div>

    <!-- Row 4: Scoped Month Scrubber -->
    {#if monthBuckets.length > 0}
      <div class="flex items-center gap-1.5 overflow-x-auto border-t border-outline-variant/60 pt-2.5">
        <button
          type="button"
          onclick={() => (filters = { ...filters, monthKey: 'all' })}
          class="shrink-0 rounded-sm border px-2.5 py-1 text-label-sm transition-colors duration-state-change {filters.monthKey === 'all'
            ? 'border-primary bg-secondary-container text-secondary-on-container'
            : 'border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
        >
          All <span class="telemetry">({scopedRacesForMonths.length})</span>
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
    {/if}
  </section>

  <!-- Main Calendar Body (Chronological Card Feed with Sticky Month Headers) -->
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
  {:else}
    <RaceCardFeed rows={filteredRows} onInspectRace={openDetail} onPlanRace={triggerPlanRace} />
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
