<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    PacePlan,
    Race,
    RaceCategory,
    RacePriority,
    RunnerProfile,
    SeasonRace,
    TrailArcBackup,
  } from '../../types/domain.ts';
  import {
    buildRaceIcs,
    computeSeasonSummary,
    downloadTextFile,
    formatCurrency,
    formatElevation,
    formatMetric,
    parseTrailArcBackup,
    seedTargetSecondsForCategory,
    serializeTrailArcBackup,
    type RacePreloadPayload,
    type RunnerReadinessProfile,
  } from '../../engine/index.ts';

  interface Props {
    seasonRaces: SeasonRace[];
    profile: RunnerReadinessProfile | null;
    backupProfile: RunnerProfile;
    activePlan: PacePlan | null;
    onUpdateSeasonRaces: (next: SeasonRace[]) => void;
    onImportBackup: (backup: TrailArcBackup) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
  }

  let {
    seasonRaces,
    profile,
    backupProfile,
    activePlan,
    onUpdateSeasonRaces,
    onImportBackup,
    onPlanRace,
  }: Props = $props();

  const MONTHS = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  let catalog = $state<Race[]>([]);
  let isLoading = $state(true);
  let backupMessage = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Quick Add Race form state
  let selectedRaceId = $state('');
  let selectedCategoryId = $state('');
  let selectedPriority = $state<RacePriority>('A');

  const summary = $derived(computeSeasonSummary(seasonRaces, catalog));

  const selectedRaceObj = $derived(catalog.find((r) => r.id === selectedRaceId) ?? null);

  $effect(() => {
    if (selectedRaceObj && !selectedRaceObj.categories.some((c) => c.id === selectedCategoryId)) {
      selectedCategoryId = selectedRaceObj.categories[0]?.id ?? '';
    }
  });

  function priorityPillClasses(p: RacePriority): string {
    switch (p) {
      case 'A':
        return 'bg-tertiary text-white dark:text-[#060E20]';
      case 'B':
        return 'bg-primary text-primary-on';
      case 'C':
        return 'bg-surface-container-highest text-on-surface';
    }
  }

  function addSelectedToSeason(e: Event) {
    e.preventDefault();
    if (!selectedRaceId || !selectedCategoryId) return;
    const exists = seasonRaces.some(
      (sr) => sr.raceId === selectedRaceId && sr.categoryId === selectedCategoryId,
    );
    if (exists) {
      backupMessage = { kind: 'error', text: 'That race category is already in your Season Arc.' };
      return;
    }
    onUpdateSeasonRaces([
      ...seasonRaces,
      { raceId: selectedRaceId, categoryId: selectedCategoryId, priority: selectedPriority },
    ]);
    backupMessage = null;
  }

  function changePriority(raceId: string, categoryId: string, priority: RacePriority) {
    onUpdateSeasonRaces(
      seasonRaces.map((sr) =>
        sr.raceId === raceId && sr.categoryId === categoryId ? { ...sr, priority } : sr,
      ),
    );
  }

  function removeEntry(raceId: string, categoryId: string) {
    onUpdateSeasonRaces(
      seasonRaces.filter((sr) => !(sr.raceId === raceId && sr.categoryId === categoryId)),
    );
  }

  function exportTrailArcJson() {
    const backup: TrailArcBackup = {
      version: 2,
      runnerProfile: $state.snapshot(backupProfile),
      activePlan: activePlan ? $state.snapshot(activePlan) : null,
      seasonRaces: $state.snapshot(seasonRaces),
    };
    const json = serializeTrailArcBackup(backup);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`trailarc-season-${stamp}.trailarc.json`, json, 'application/json;charset=utf-8');
    backupMessage = { kind: 'ok', text: 'Exported portable .trailarc.json backup.' };
  }

  async function importTrailArcJson(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const backup = parseTrailArcBackup(text);
      onImportBackup(backup);
      backupMessage = {
        kind: 'ok',
        text: `Imported ${backup.seasonRaces.length} season races and runner profile from ${file.name}.`,
      };
    } catch (err) {
      backupMessage = {
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to parse .trailarc.json file.',
      };
    } finally {
      input.value = '';
    }
  }

  function downloadIcs(race: Race, category: RaceCategory) {
    const ics = buildRaceIcs(race, category);
    downloadTextFile(`${race.id}-${category.label.toLowerCase().replace(/\s+/g, '-')}.ics`, ics, 'text/calendar;charset=utf-8');
  }

  function loadStarterSeason() {
    onUpdateSeasonRaces([
      { raceId: 'tahura-trail-2027', categoryId: 'tahura-trail-2027-42k', priority: 'B' },
      { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-36k', priority: 'A' },
      { raceId: 'merbabu-skyrace-2027', categoryId: 'merbabu-skyrace-2027-20k', priority: 'B' },
      { raceId: 'dieng-caldera-race-2027', categoryId: 'dieng-2027-45k', priority: 'A' },
    ]);
  }

  onMount(async () => {
    try {
      const res = await fetch('./data/races.json');
      if (res.ok) {
        catalog = (await res.json()) as Race[];
        if (catalog.length > 0) {
          selectedRaceId = catalog[0]!.id;
          selectedCategoryId = catalog[0]!.categories[0]?.id ?? '';
        }
      }
    } finally {
      isLoading = false;
    }
  });
</script>

<div class="space-y-5">
  <!-- Header + Portable .trailarc.json Actions -->
  <div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div>
      <div class="flex items-center gap-2">
        <span
          class="rounded-sm bg-secondary-container px-2 py-0.5 text-label-sm uppercase text-secondary-on-container"
        >
          12-Month Season Arc
        </span>
        <span class="telemetry text-metric-sm text-on-surface-variant">
          A:{summary.priorityCounts.A} · B:{summary.priorityCounts.B} · C:{summary.priorityCounts.C}
        </span>
      </div>
      <h1 class="mt-1 text-headline-lg text-on-surface">Personal Yearly Trail Season</h1>
      <p class="text-body-sm text-on-surface-variant">
        Plot A/B/C target races, monitor recovery gaps, track cumulative Effort-KM &amp; budget, and back up locally as <code class="text-on-surface">.trailarc.json</code>.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-gutter-sm">
      <label
        class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3.5 py-2 text-label-lg text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">upload</span>
        <span>Load Plan</span>
        <input type="file" accept=".json,.trailarc.json,application/json" onchange={importTrailArcJson} class="hidden" />
      </label>

      <button
        type="button"
        onclick={exportTrailArcJson}
        class="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">save</span>
        <span>Save .trailarc.json</span>
      </button>
    </div>
  </div>

  {#if backupMessage}
    <div
      role="status"
      class="flex items-center justify-between rounded-md border px-4 py-2.5 text-body-sm {backupMessage.kind === 'ok'
        ? 'border-status-safe bg-status-safe-bg text-status-safe'
        : 'border-status-danger bg-status-danger-bg text-status-danger'}"
    >
      <span>{backupMessage.text}</span>
      <button type="button" onclick={() => (backupMessage = null)} class="underline">Dismiss</button>
    </div>
  {/if}

  <!-- Yearly KPI Summary Strip -->
  <section class="grid grid-cols-2 gap-gutter-md lg:grid-cols-5">
    <div class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4">
      <div class="text-label-sm uppercase text-on-surface-variant">Yearly Effort-KM</div>
      <div class="mt-1 telemetry text-metric-lg text-primary">
        {formatMetric(summary.totalEffortKm, 1)}
      </div>
      <div class="mt-0.5 telemetry text-body-sm text-on-surface-variant">
        {formatMetric(summary.totalDistanceKm, 0, ' km')} · {formatElevation(summary.totalElevationGainM, { signed: true })}
      </div>
    </div>

    <div class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4">
      <div class="text-label-sm uppercase text-on-surface-variant">Target Races</div>
      <div class="mt-1 telemetry text-metric-lg text-telemetry-ink">
        {summary.raceCount}
      </div>
      <div class="mt-0.5 text-body-sm text-on-surface-variant">
        {summary.priorityCounts.A} A-Goal · {summary.priorityCounts.B} B-Build · {summary.priorityCounts.C} C-Fun
      </div>
    </div>

    <div class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4">
      <div class="text-label-sm uppercase text-on-surface-variant">Recovery Spacing</div>
      <div
        class="mt-1 telemetry text-metric-lg {summary.tightRecoveryCount > 0
          ? 'text-status-caution'
          : 'text-status-safe'}"
      >
        {summary.raceCount < 2
          ? '—'
          : summary.tightRecoveryCount > 0
            ? `${summary.tightRecoveryCount} Tight`
            : 'Balanced'}
      </div>
      <div class="mt-0.5 text-body-sm text-on-surface-variant">
        Checks 2–4 wk ultra recovery windows
      </div>
    </div>

    <div class="col-span-2 rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4">
      <div class="text-label-sm uppercase text-on-surface-variant">Estimated Registration Budget</div>
      <div class="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {#if summary.budgetsByCurrency.length > 0}
          {#each summary.budgetsByCurrency as b (b.currency)}
            <span class="telemetry text-metric-lg text-telemetry-ink">
              {formatCurrency(b.amount, b.currency, true)}
            </span>
          {/each}
        {:else}
          <span class="telemetry text-metric-lg text-on-surface-variant">—</span>
        {/if}
      </div>
      <div class="mt-0.5 text-body-sm text-on-surface-variant">
        Multi-currency sum from bookmarked categories
      </div>
    </div>
  </section>

  <!-- Horizontal 12-Month Timeline Grid -->
  <section
    class="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
  >
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
      <div>
        <h2 class="text-title-md text-on-surface">12-Month Race Timeline</h2>
        <p class="text-body-sm text-on-surface-variant">
          Visual distribution of A-priority peaks, B-races, and C-tuneups across the calendar year
        </p>
      </div>
      <div class="flex items-center gap-3 text-label-sm">
        <span class="inline-flex items-center gap-1">
          <span class="h-2.5 w-2.5 rounded-sm bg-tertiary"></span> A-Peak
        </span>
        <span class="inline-flex items-center gap-1">
          <span class="h-2.5 w-2.5 rounded-sm bg-primary"></span> B-Build
        </span>
        <span class="inline-flex items-center gap-1">
          <span class="h-2.5 w-2.5 rounded-sm bg-surface-container-highest border border-outline-variant"></span> C-Fun
        </span>
      </div>
    </div>

    <div class="p-3.5 md:p-4">
      <div class="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
        {#each MONTHS as label, mIdx (label)}
          {@const monthEntries = summary.entries.filter((e) => e.monthIndex === mIdx)}
          <div
            class="flex min-h-[104px] lg:min-h-[124px] flex-col rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-2"
          >
            <div class="mb-2 flex items-center justify-between border-b border-outline-variant/60 pb-1">
              <span class="text-label-sm uppercase text-on-surface-variant">{label}</span>
              {#if monthEntries.length > 0}
                <span class="telemetry text-[11px] font-semibold text-primary">
                  {monthEntries.length}
                </span>
              {/if}
            </div>
            <div class="space-y-1.5">
              {#each monthEntries as entry (`${entry.race.id}-${entry.category.id}`)}
                <div
                  class="rounded-sm border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high p-1.5"
                >
                  <div class="flex items-center justify-between gap-1">
                    <span
                      class="rounded-sm px-1 py-0.5 text-[10px] font-bold {priorityPillClasses(entry.seasonRace.priority)}"
                    >
                      {entry.seasonRace.priority}
                    </span>
                    <span class="telemetry text-[11px] text-on-surface-variant">
                      {entry.category.label}
                    </span>
                  </div>
                  <div class="mt-1 truncate text-[11px] font-medium text-on-surface" title={entry.race.name}>
                    {entry.race.name}
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- Quick Add Race Bar -->
  <form
    onsubmit={addSelectedToSeason}
    class="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4 md:flex-row md:items-end"
  >
    <div class="flex-1">
      <label for="season-race-select" class="block text-label-sm uppercase text-on-surface-variant">
        Add Race from Catalog
      </label>
      <select
        id="season-race-select"
        bind:value={selectedRaceId}
        disabled={isLoading || catalog.length === 0}
        class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        {#each catalog as r (r.id)}
          <option value={r.id}>{r.startDate} — {r.name} ({r.province})</option>
        {/each}
      </select>
    </div>

    <div class="w-full md:w-44">
      <label for="season-cat-select" class="block text-label-sm uppercase text-on-surface-variant">
        Category
      </label>
      <select
        id="season-cat-select"
        bind:value={selectedCategoryId}
        class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        {#if selectedRaceObj}
          {#each selectedRaceObj.categories as c (c.id)}
            <option value={c.id}>{c.label} ({formatMetric(c.distanceKm, 0, ' km')})</option>
          {/each}
        {/if}
      </select>
    </div>

    <div class="w-full md:w-32">
      <label for="season-prio-select" class="block text-label-sm uppercase text-on-surface-variant">
        Priority
      </label>
      <select
        id="season-prio-select"
        bind:value={selectedPriority}
        class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
      >
        <option value="A">A — Peak</option>
        <option value="B">B — Build</option>
        <option value="C">C — Tune-up</option>
      </select>
    </div>

    <button
      type="submit"
      class="inline-flex items-center justify-center gap-1.5 rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
    >
      <span class="material-symbols-outlined text-[18px]">add</span>
      Add to Season
    </button>
  </form>

  <!-- Chronological Race Cards with Recovery Gap Badges -->
  {#if summary.entries.length === 0}
    <section
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-8 text-center"
    >
      <span class="material-symbols-outlined text-[36px] text-primary">timeline</span>
      <h3 class="mt-2 text-title-md text-on-surface">Your Season Arc is empty</h3>
      <p class="mt-1 text-body-md text-on-surface-variant">
        Add target races above, bookmark events from the Race Calendar, or load a sample 2027 Indonesian trail season.
      </p>
      <button
        type="button"
        onclick={loadStarterSeason}
        class="mt-4 inline-flex items-center gap-1.5 rounded border border-primary px-4 py-2 text-label-lg text-primary hover:bg-secondary-container/40"
      >
        <span class="material-symbols-outlined text-[18px]">auto_awesome</span>
        Load Sample 2027 Season (4 Races)
      </button>
    </section>
  {:else}
    <div class="space-y-3">
      {#each summary.entries as entry (`${entry.race.id}-${entry.category.id}`)}
        {#if entry.recoveryDaysFromPrev !== null}
          <div class="flex items-center justify-center">
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 telemetry text-metric-sm {entry.recoveryStatus === 'tight'
                ? 'border-status-caution bg-status-caution-bg text-status-caution'
                : 'border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface-variant'}"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                {entry.recoveryStatus === 'tight' ? 'warning' : 'schedule'}
              </span>
              {entry.recoveryWeeksFromPrev} wks ({entry.recoveryDaysFromPrev}d) recovery gap
              {entry.recoveryStatus === 'tight' ? '· TIGHT TURNAROUND' : ''}
            </span>
          </div>
        {/if}

        <article
          class="flex flex-col gap-4 rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4 md:flex-row md:items-center md:justify-between"
        >
          <div class="flex items-start gap-3">
            <div class="flex flex-col gap-1">
              {#each ['A', 'B', 'C'] as p (p)}
                <button
                  type="button"
                  onclick={() =>
                    changePriority(entry.race.id, entry.category.id, p as RacePriority)}
                  aria-label={`Set priority ${p}`}
                  class="h-6 w-7 rounded-sm text-label-sm font-bold transition-colors duration-state-change {entry.seasonRace.priority === p
                    ? priorityPillClasses(p as RacePriority)
                    : 'border border-outline-variant bg-surface-container-low dark:bg-surface-container text-on-surface-variant hover:text-on-surface'}"
                >
                  {p}
                </button>
              {/each}
            </div>

            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="telemetry text-metric-sm font-bold text-primary">
                  {entry.race.startDate}
                </span>
                <span class="rounded-sm bg-secondary-container px-2 py-0.5 telemetry text-metric-sm text-secondary-on-container">
                  {entry.category.label}
                </span>
              </div>
              <h3 class="mt-0.5 text-title-md text-on-surface">{entry.race.name}</h3>
              <p class="text-body-sm text-on-surface-variant">
                {entry.race.location} · {formatMetric(entry.category.distanceKm, 1, ' km')} · {formatElevation(entry.category.elevationGainM, { signed: true })} · Eff-KM {formatMetric(entry.metrics.effortKm, 1)} · {formatCurrency(entry.category.fee, entry.race.currency, true)}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onclick={() => downloadIcs(entry.race, entry.category)}
              class="inline-flex items-center gap-1 rounded border border-outline-variant px-2.5 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
              title="Export .ics calendar reminder"
            >
              <span class="material-symbols-outlined text-[16px]">event</span>
              <span>.ICS</span>
            </button>

            <button
              type="button"
              onclick={() =>
                onPlanRace({
                  race: entry.race,
                  category: entry.category,
                  seededTargetSec: seedTargetSecondsForCategory(entry.category, profile),
                })}
              class="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-label-md text-primary-on hover:bg-primary-hover"
            >
              <span class="material-symbols-outlined text-[16px]">route</span>
              <span>Plan Race</span>
            </button>

            <button
              type="button"
              onclick={() => removeEntry(entry.race.id, entry.category.id)}
              aria-label={`Remove ${entry.race.name} from season`}
              class="rounded border border-outline-variant p-1.5 text-on-surface-variant hover:border-status-danger hover:text-status-danger"
            >
              <span class="material-symbols-outlined text-[18px]">delete</span>
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
