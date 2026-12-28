<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    Race,
    SavedPacePlan,
    SeasonRace,
  } from '../types/domain.ts';
  import {
    computeCountdownDays,
    computeSeasonSummary,
    computeTrailMetrics,
    formatCountdown,
    formatDuration,
    formatElevation,
    formatMetric,
    seedTargetSecondsForCategory,
    type RacePreloadPayload,
    type RunnerReadinessProfile,
  } from '../engine/index.ts';
  import { savedPlansStore } from '../stores/savedPlans.svelte.ts';
  import RaceDetailDrawer from './calendar/RaceDetailDrawer.svelte';
  import type { GpxProfileMap } from './calendar/sparkline.ts';

  interface Props {
    profile: RunnerReadinessProfile | null;
    seasonRaces: SeasonRace[];
    onNavigate: (tab: 'home' | 'calendar' | 'studio' | 'season') => void;
    onOpenReadiness: () => void;
    onToggleSeasonRace: (raceId: string, categoryId: string) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
    onResumeSavedPlan: (plan: SavedPacePlan) => void;
  }

  let {
    profile,
    seasonRaces,
    onNavigate,
    onOpenReadiness,
    onToggleSeasonRace,
    onPlanRace,
    onResumeSavedPlan,
  }: Props = $props();

  let catalog = $state<Race[]>([]);
  let gpxProfiles = $state<GpxProfileMap>({});
  let detailRace = $state<Race | null>(null);
  let detailCategoryId = $state<string | null>(null);

  const savedPlans = $derived(savedPlansStore.plans);
  const latestSavedPlan = $derived(savedPlans[0] ?? null);

  const seasonSummary = $derived(computeSeasonSummary(seasonRaces, catalog, 'all'));

  const nextSeasonEntry = $derived.by(() => {
    const upcoming = seasonSummary.entries.filter(
      (e) => computeCountdownDays(e.race.startDate) >= 0,
    );
    return upcoming[0] ?? seasonSummary.entries[0] ?? null;
  });

  const featuredUpcomingRaces = $derived.by(() => {
    return catalog
      .filter((r) => {
        if (r.status === 'done' || r.status === 'canceled') return false;
        if (computeCountdownDays(r.startDate) < 0) return false;
        return r.categories.some((c) => Boolean(c.gpxUrl));
      })
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .slice(0, 3);
  });

  const catalogGpxCount = $derived.by(() => {
    let count = 0;
    for (const r of catalog) {
      for (const c of r.categories) {
        if (c.gpxUrl) count++;
      }
    }
    return count;
  });

  function formatRelativeTime(iso: string): string {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return '—';
    const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60_000));
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.round(diffHr / 24);
    if (diffDay < 14) return `${diffDay}d ago`;
    return iso.slice(0, 10);
  }

  function openRaceDetail(race: Race, categoryId: string | null = null) {
    detailRace = race;
    detailCategoryId = categoryId ?? race.categories[0]?.id ?? null;
  }

  onMount(async () => {
    try {
      const [racesRes, profilesRes] = await Promise.all([
        fetch('./data/races.json'),
        fetch('./data/gpx-profiles.json').catch(() => null),
      ]);
      if (racesRes.ok) {
        catalog = (await racesRes.json()) as Race[];
      }
      if (profilesRes && profilesRes.ok) {
        gpxProfiles = (await profilesRes.json()) as GpxProfileMap;
      }
    } catch {
      // keep empty catalog gracefully
    }
  });
</script>

<div class="space-y-6">
  <!-- Hero Section -->
  <section class="rounded-[2px] border border-ink bg-sheet p-5 sm:p-7 md:p-8">
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="rounded-[2px] border border-ink bg-sheet-alt px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink"
      >
        Zero-Account Trail Field Guide
      </span>
      <span class="font-mono text-[11px] tabular-nums text-ink-muted">
        {catalog.length > 0 ? `${catalog.length} Races · ${catalogGpxCount} Official GPX` : 'Indonesia & Asia Trail Catalog'}
      </span>
    </div>

    <div class="mt-3 max-w-3xl">
      <h1 class="font-display text-3xl sm:text-4xl md:text-5xl font-extrabold uppercase tracking-tight leading-[1.02] text-ink">
        Plan Ultramarathons With Real GPX Telemetry
      </h1>
      <p class="mt-2.5 font-sans text-sm text-ink-muted leading-relaxed">
        Discover Indonesia &amp; Asia trail races, build grade-adjusted pace &amp; cutoff roadbooks on real GPX profiles, plan fueling &amp; crew handoffs, and organize your yearly A/B/C race season — 100% private and offline-ready in your browser.
      </p>
    </div>

    <div class="mt-5 flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onclick={() => onNavigate('calendar')}
        class="inline-flex h-10 items-center gap-2 rounded-[2px] bg-ink px-4 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[17px]" aria-hidden="true">calendar_month</span>
        <span>Explore Race Calendar</span>
      </button>

      <button
        type="button"
        onclick={() => onNavigate('studio')}
        class="inline-flex h-10 items-center gap-2 rounded-[2px] border border-ink bg-sheet-alt px-4 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[17px]" aria-hidden="true">route</span>
        <span>Open GPX Pace Studio</span>
      </button>
    </div>
  </section>

  <!-- Live Personal Snapshot (3 cards from localStorage) -->
  <section class="grid grid-cols-1 gap-3 md:grid-cols-3">
    <!-- 1. Runner Readiness -->
    <div class="flex flex-col justify-between rounded-[2px] border border-ink bg-sheet p-4">
      <div>
        <div class="flex items-center justify-between gap-2">
          <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Runner Readiness
          </span>
          <span class="material-symbols-outlined text-[17px] text-trail-emerald" aria-hidden="true">
            verified_user
          </span>
        </div>
        {#if profile}
          <div class="mt-1.5 flex items-baseline gap-2">
            <span class="font-mono text-2xl font-bold tabular-nums text-trail-emerald">
              PI {profile.itraIndex}
            </span>
            <span class="font-mono text-xs tabular-nums text-ink-muted">
              {profile.baseEffortKmPerHr.toFixed(1)} Eff-km/h
            </span>
          </div>
          <p class="mt-1 font-sans text-xs text-ink-muted">
            Used to calibrate race readiness verdicts and seed finish targets in Pace Studio.
          </p>
        {:else}
          <div class="mt-1.5 font-display text-xl font-bold uppercase text-ink">
            Not Calibrated Yet
          </div>
          <p class="mt-1 font-sans text-xs text-ink-muted">
            Enter your ITRA score or a 10K/HM/FM road PR to unlock personalized finish estimates.
          </p>
        {/if}
      </div>
      <div class="mt-3 pt-2 border-t border-ink/15">
        <button
          type="button"
          onclick={onOpenReadiness}
          class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-trail-emerald hover:underline"
        >
          <span>{profile ? 'Edit Readiness Profile' : 'Run Reality Check'}</span>
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">arrow_forward</span>
        </button>
      </div>
    </div>

    <!-- 2. Continue Last GPX Plan -->
    <div class="flex flex-col justify-between rounded-[2px] border border-ink bg-sheet p-4">
      <div>
        <div class="flex items-center justify-between gap-2">
          <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Continue Planning
          </span>
          <span class="font-mono text-[11px] tabular-nums text-ink-muted">
            {savedPlans.length} saved
          </span>
        </div>
        {#if latestSavedPlan}
          <div class="mt-1.5 font-display text-xl font-bold uppercase tracking-tight text-ink truncate" title={latestSavedPlan.planName}>
            {latestSavedPlan.planName}
          </div>
          <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-ink-muted">
            <span class="font-semibold text-trail-emerald">
              {formatDuration(latestSavedPlan.targetTotalSec, { compact: true })}
            </span>
            {#if latestSavedPlan.distanceKm !== null}
              <span>· {formatMetric(latestSavedPlan.distanceKm, 1, ' km')}</span>
            {/if}
            <span>· {formatRelativeTime(latestSavedPlan.updatedAt)}</span>
          </div>
        {:else}
          <div class="mt-1.5 font-display text-xl font-bold uppercase text-ink">
            No Saved GPX Plans
          </div>
          <p class="mt-1 font-sans text-xs text-ink-muted">
            Load an official race GPX or drop your own track — edits auto-save locally.
          </p>
        {/if}
      </div>
      <div class="mt-3 pt-2 border-t border-ink/15 flex items-center justify-between gap-2">
        {#if latestSavedPlan}
          <button
            type="button"
            onclick={() => onResumeSavedPlan(latestSavedPlan)}
            class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-trail-emerald hover:underline"
          >
            <span>Resume in Studio</span>
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">play_arrow</span>
          </button>
          <button
            type="button"
            onclick={() => onNavigate('season')}
            class="font-sans text-xs font-semibold text-ink-muted hover:text-ink"
          >
            All Plans
          </button>
        {:else}
          <button
            type="button"
            onclick={() => onNavigate('studio')}
            class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-trail-emerald hover:underline"
          >
            <span>Open Pace Studio</span>
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">arrow_forward</span>
          </button>
        {/if}
      </div>
    </div>

    <!-- 3. Next Season Race -->
    <div class="flex flex-col justify-between rounded-[2px] border border-ink bg-sheet p-4">
      <div>
        <div class="flex items-center justify-between gap-2">
          <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Next Season Race
          </span>
          <span class="font-mono text-[11px] tabular-nums text-ink-muted">
            {seasonRaces.length} in arc
          </span>
        </div>
        {#if nextSeasonEntry}
          {@const days = computeCountdownDays(nextSeasonEntry.race.startDate)}
          <div class="mt-1.5 flex items-center gap-1.5">
            <span class="rounded-[2px] bg-summit-orange px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {nextSeasonEntry.seasonRace.priority}
            </span>
            <span class="font-mono text-xs font-semibold tabular-nums text-ink">
              {formatCountdown(days, nextSeasonEntry.race.status)}
            </span>
            <span class="font-mono text-[11px] tabular-nums text-ink-muted">
              · {nextSeasonEntry.category.label}
            </span>
          </div>
          <div class="mt-1 font-display text-xl font-bold uppercase tracking-tight text-ink truncate" title={nextSeasonEntry.race.name}>
            {nextSeasonEntry.race.name}
          </div>
        {:else}
          <div class="mt-1.5 font-display text-xl font-bold uppercase text-ink">
            Empty Season Arc
          </div>
          <p class="mt-1 font-sans text-xs text-ink-muted">
            Plot A/B/C races, check recovery windows, and share your season via link.
          </p>
        {/if}
      </div>
      <div class="mt-3 pt-2 border-t border-ink/15">
        <button
          type="button"
          onclick={() => onNavigate('season')}
          class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-trail-emerald hover:underline"
        >
          <span>{nextSeasonEntry ? 'Open Season Hub' : 'Build Season Arc'}</span>
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">arrow_forward</span>
        </button>
      </div>
    </div>
  </section>

  <!-- 3-Module Field Guide Overview -->
  <section class="grid grid-cols-1 gap-3 md:grid-cols-3">
    <button
      type="button"
      onclick={() => onNavigate('calendar')}
      class="group rounded-[2px] border border-ink/40 bg-sheet-alt p-4 text-left hover:border-ink hover:bg-sheet transition-colors duration-100"
    >
      <div class="flex items-center justify-between">
        <span class="font-mono text-[11px] font-semibold text-trail-emerald">01 · DISCOVER</span>
        <span class="material-symbols-outlined text-[18px] text-ink-muted group-hover:text-ink" aria-hidden="true">calendar_month</span>
      </div>
      <h2 class="mt-1.5 font-display text-xl font-bold uppercase tracking-tight text-ink">
        Race Calendar
      </h2>
      <p class="mt-1 font-sans text-xs text-ink-muted">
        Filter Indonesia &amp; Asia trail races by distance, ITRA/UTMB points, status, and official GPX availability.
      </p>
    </button>

    <button
      type="button"
      onclick={() => onNavigate('studio')}
      class="group rounded-[2px] border border-ink/40 bg-sheet-alt p-4 text-left hover:border-ink hover:bg-sheet transition-colors duration-100"
    >
      <div class="flex items-center justify-between">
        <span class="font-mono text-[11px] font-semibold text-trail-emerald">02 · TELEMETRY</span>
        <span class="material-symbols-outlined text-[18px] text-ink-muted group-hover:text-ink" aria-hidden="true">route</span>
      </div>
      <h2 class="mt-1.5 font-display text-xl font-bold uppercase tracking-tight text-ink">
        GPX Pace Studio
      </h2>
      <p class="mt-1 font-sans text-xs text-ink-muted">
        Grade-adjusted splits, altitude penalty, COT margins, fueling &amp; hydration plan, plus lock-screen PNG, A4 PDF, and crew links.
      </p>
    </button>

    <button
      type="button"
      onclick={() => onNavigate('season')}
      class="group rounded-[2px] border border-ink/40 bg-sheet-alt p-4 text-left hover:border-ink hover:bg-sheet transition-colors duration-100"
    >
      <div class="flex items-center justify-between">
        <span class="font-mono text-[11px] font-semibold text-trail-emerald">03 · PLAN &amp; SYNC</span>
        <span class="material-symbols-outlined text-[18px] text-ink-muted group-hover:text-ink" aria-hidden="true">explore</span>
      </div>
      <h2 class="mt-1.5 font-display text-xl font-bold uppercase tracking-tight text-ink">
        Season Arc &amp; Saved Plans
      </h2>
      <p class="mt-1 font-sans text-xs text-ink-muted">
        Track 12-month Effort-KM, recovery gaps, and registration budgets, share your season as a link, and resume saved GPX plans.
      </p>
    </button>
  </section>

  <!-- Featured Upcoming Races with Official GPX -->
  {#if featuredUpcomingRaces.length > 0}
    <section class="rounded-[2px] border border-ink bg-sheet">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-ink bg-sheet-alt px-4 py-3">
        <div>
          <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
            Upcoming Races With Official GPX
          </h2>
          <p class="font-sans text-xs text-ink-muted">
            Click any race to inspect elevation &amp; cutoffs, or jump straight into GPX Pace Studio
          </p>
        </div>
        <button
          type="button"
          onclick={() => onNavigate('calendar')}
          class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-trail-emerald hover:underline"
        >
          <span>View All Races</span>
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">arrow_forward</span>
        </button>
      </div>

      <div class="grid grid-cols-1 divide-y divide-ink/20 md:grid-cols-3 md:divide-x md:divide-y-0">
        {#each featuredUpcomingRaces as race (race.id)}
          {@const gpxCat = race.categories.find((c) => Boolean(c.gpxUrl)) ?? race.categories[0]}
          {@const days = computeCountdownDays(race.startDate)}
          {#if gpxCat}
            {@const metrics = computeTrailMetrics(gpxCat)}
            <div class="flex flex-col justify-between p-4 gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-mono text-xs font-bold tabular-nums text-trail-emerald">
                    {race.startDate}
                  </span>
                  <span class="rounded-[2px] border border-ink/30 bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink">
                    {formatCountdown(days, race.status)}
                  </span>
                  <span class="rounded-[2px] border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold text-trail-emerald">
                    {gpxCat.label}
                  </span>
                </div>

                <h3 class="mt-1.5 font-display text-lg font-bold uppercase tracking-tight text-ink">
                  <button
                    type="button"
                    onclick={() => openRaceDetail(race, gpxCat.id)}
                    class="text-left hover:text-trail-emerald hover:underline underline-offset-2 transition-colors duration-100"
                  >
                    {race.name}
                  </button>
                </h3>
                <p class="mt-0.5 font-sans text-xs text-ink-muted">
                  {race.location} ·
                  <span class="font-mono tabular-nums text-ink">{formatMetric(gpxCat.distanceKm, 0, ' km')}</span> ·
                  <span class="font-mono tabular-nums text-ink">{formatElevation(gpxCat.elevationGainM, { signed: true })}</span> ·
                  Eff-KM <span class="font-mono tabular-nums text-ink">{formatMetric(metrics.effortKm, 0)}</span>
                </p>
              </div>

              <div class="flex items-center gap-2">
                <button
                  type="button"
                  onclick={() => openRaceDetail(race, gpxCat.id)}
                  class="inline-flex h-8 items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:border-ink"
                >
                  <span>Details</span>
                </button>
                <button
                  type="button"
                  onclick={() =>
                    onPlanRace({
                      race,
                      category: gpxCat,
                      seededTargetSec: seedTargetSecondsForCategory(gpxCat, profile),
                    })}
                  class="inline-flex h-8 items-center gap-1 rounded-[2px] bg-ink px-3 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">route</span>
                  <span>Plan GPX</span>
                </button>
              </div>
            </div>
          {/if}
        {/each}
      </div>
    </section>
  {/if}
</div>

<RaceDetailDrawer
  open={Boolean(detailRace)}
  race={detailRace}
  initialCategoryId={detailCategoryId}
  {gpxProfiles}
  {profile}
  {seasonRaces}
  {onOpenReadiness}
  {onToggleSeasonRace}
  onPlanRace={(race, category) => {
    detailRace = null;
    onPlanRace({
      race,
      category,
      seededTargetSec: seedTargetSecondsForCategory(category, profile),
    });
  }}
  onClose={() => (detailRace = null)}
/>
