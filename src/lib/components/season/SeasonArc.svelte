<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    PacePlan,
    Race,
    RaceCategory,
    RacePriority,
    RunnerProfile,
    SavedPacePlan,
    SeasonRace,
    TrailArcBackup,
  } from '../../types/domain.ts';
  import {
    assessRaceReadiness,
    buildRaceIcs,
    buildSeasonIcs,
    computeSeasonSummary,
    downloadTextFile,
    encodePlanShareHash,
    encodeSeasonShareHash,
    formatCurrency,
    formatDuration,
    formatElevation,
    formatMetric,
    parseTrailArcBackup,
    savedPlanToSharePayload,
    seedTargetSecondsForCategory,
    serializeTrailArcBackup,
    type RacePreloadPayload,
    type RunnerReadinessProfile,
    type SeasonSharePayload,
  } from '../../engine/index.ts';
  import { savedPlansStore } from '../../stores/savedPlans.svelte.ts';
  import RaceDetailDrawer from '../calendar/RaceDetailDrawer.svelte';
  import type { GpxProfileMap } from '../calendar/sparkline.ts';

  interface Props {
    seasonRaces: SeasonRace[];
    profile: RunnerReadinessProfile | null;
    backupProfile: RunnerProfile;
    activePlan: PacePlan | null;
    sharedSeasonPayload?: SeasonSharePayload | null;
    onOpenReadiness?: () => void;
    onToggleSeasonRace?: (raceId: string, categoryId: string) => void;
    onUpdateSeasonRaces: (next: SeasonRace[]) => void;
    onImportBackup: (backup: TrailArcBackup) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
    onResumeSavedPlan: (plan: SavedPacePlan) => void;
    onOpenStudio: () => void;
    onDismissSharedSeason?: () => void;
  }

  let {
    seasonRaces,
    profile,
    backupProfile,
    activePlan,
    sharedSeasonPayload = null,
    onOpenReadiness,
    onToggleSeasonRace,
    onUpdateSeasonRaces,
    onImportBackup,
    onPlanRace,
    onResumeSavedPlan,
    onOpenStudio,
    onDismissSharedSeason,
  }: Props = $props();

  const MONTHS = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  type HubSubTab = 'season' | 'plans';

  let activeSubTab = $state<HubSubTab>('season');
  let catalog = $state<Race[]>([]);
  let gpxProfiles = $state<GpxProfileMap>({});
  let detailRace = $state<Race | null>(null);
  let detailCategoryId = $state<string | null>(null);
  let isLoading = $state(true);
  let statusMessage = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
  let yearFilter = $state<number | 'all'>('all');
  let highlightedKey = $state<string | null>(null);
  let confirmClearSeason = $state(false);
  let copiedPlanId = $state<string | null>(null);
  let shareLinkPreview = $state<string | null>(null);

  // Quick Add Race form state
  let raceSearch = $state('');
  let selectedRaceId = $state('');
  let selectedCategoryId = $state('');
  let selectedPriority = $state<RacePriority>('A');

  const summary = $derived(computeSeasonSummary(seasonRaces, catalog, yearFilter));
  const savedPlans = $derived(savedPlansStore.plans);

  const savedPlanByRaceCat = $derived.by(() => {
    const map = new Map<string, SavedPacePlan>();
    for (const p of savedPlans) {
      if (p.raceId && p.categoryId) {
        map.set(`${p.raceId}:${p.categoryId}`, p);
      }
    }
    return map;
  });

  const filteredCatalog = $derived.by(() => {
    const q = raceSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.province.toLowerCase().includes(q) ||
        r.startDate.includes(q),
    );
  });

  const selectedRaceObj = $derived(
    filteredCatalog.find((r) => r.id === selectedRaceId) ??
      catalog.find((r) => r.id === selectedRaceId) ??
      null,
  );

  // Keep selectedRaceId synced when search narrows catalog
  $effect(() => {
    if (filteredCatalog.length > 0 && !filteredCatalog.some((r) => r.id === selectedRaceId)) {
      selectedRaceId = filteredCatalog[0]!.id;
    }
  });

  $effect(() => {
    if (selectedRaceObj && !selectedRaceObj.categories.some((c) => c.id === selectedCategoryId)) {
      selectedCategoryId = selectedRaceObj.categories[0]?.id ?? '';
    }
  });

  // Reset yearFilter to 'all' if the chosen year no longer has entries
  $effect(() => {
    if (yearFilter !== 'all' && !summary.availableYears.includes(yearFilter)) {
      yearFilter = 'all';
    }
  });

  // Preview resolved races when a #season= share link is opened
  const sharedPreviewEntries = $derived.by(() => {
    if (!sharedSeasonPayload || catalog.length === 0) return [];
    return computeSeasonSummary(sharedSeasonPayload.races, catalog, 'all').entries;
  });

  const seasonShareUrl = $derived.by(() => {
    if (typeof window === 'undefined' || summary.entries.length === 0) return '';
    const racesToShare = summary.entries.map((e) => e.seasonRace);
    const hash = encodeSeasonShareHash({
      v: 1,
      year: yearFilter === 'all' ? null : yearFilter,
      races: racesToShare,
    });
    return `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
  });

  function priorityPillClasses(p: RacePriority): string {
    switch (p) {
      case 'A':
        return 'bg-summit-orange text-white';
      case 'B':
        return 'bg-trail-emerald text-white';
      case 'C':
        return 'bg-ink/15 text-ink dark:bg-white/15';
    }
  }

  function readinessBadgeClasses(level: 'ready' | 'stretch' | 'high-risk' | 'unknown'): string {
    switch (level) {
      case 'ready':
        return 'border-trail-emerald bg-status-safe-bg text-trail-emerald';
      case 'stretch':
        return 'border-status-caution bg-status-caution-bg text-status-caution';
      case 'high-risk':
        return 'border-status-danger bg-status-danger-bg text-status-danger';
      default:
        return 'border-ink/25 bg-sheet-alt text-ink-muted';
    }
  }

  function readinessLabel(level: 'ready' | 'stretch' | 'high-risk' | 'unknown'): string {
    switch (level) {
      case 'ready':
        return 'READY';
      case 'stretch':
        return 'STRETCH';
      case 'high-risk':
        return 'HIGH RISK';
      default:
        return '—';
    }
  }

  function formatCountdown(isoDate: string): { label: string; isPast: boolean } | null {
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return null;
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const raceUtc = Date.UTC(y, m - 1, d);
    const diffDays = Math.round((raceUtc - todayUtc) / 86_400_000);
    if (diffDays < 0) return { label: 'DONE', isPast: true };
    if (diffDays === 0) return { label: 'TODAY', isPast: false };
    return { label: `IN ${diffDays}D`, isPast: false };
  }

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

  function addSelectedToSeason(e: Event) {
    e.preventDefault();
    if (!selectedRaceId || !selectedCategoryId) return;
    const exists = seasonRaces.some(
      (sr) => sr.raceId === selectedRaceId && sr.categoryId === selectedCategoryId,
    );
    if (exists) {
      statusMessage = { kind: 'error', text: 'That race category is already in your Season Arc.' };
      return;
    }
    onUpdateSeasonRaces([
      ...seasonRaces,
      { raceId: selectedRaceId, categoryId: selectedCategoryId, priority: selectedPriority },
    ]);
    statusMessage = null;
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

  function scrollToRaceCard(key: string) {
    highlightedKey = key;
    const el = document.getElementById(`season-card-${key}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      if (highlightedKey === key) highlightedKey = null;
    }, 1800);
  }

  async function shareSeasonLink() {
    if (!seasonShareUrl) {
      statusMessage = { kind: 'error', text: 'Add at least one race to generate a shareable season link.' };
      return;
    }
    shareLinkPreview = seasonShareUrl;
    try {
      if (typeof navigator !== 'undefined' && navigator.share && window.innerWidth < 768) {
        await navigator.share({
          title: `TrailArc Season Arc (${summary.raceCount} races)`,
          text: `My trail season plan on TrailArc (${summary.raceCount} races · ${formatMetric(summary.totalEffortKm, 0)} Eff-KM)`,
          url: seasonShareUrl,
        });
        statusMessage = { kind: 'ok', text: 'Season link shared.' };
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(seasonShareUrl);
        statusMessage = {
          kind: 'ok',
          text: `Copied shareable #season= link (${summary.raceCount} races, ${seasonShareUrl.length} chars).`,
        };
      }
    } catch {
      statusMessage = { kind: 'ok', text: 'Season link ready below — copy it manually to share.' };
    }
  }

  function applySharedSeason(mode: 'replace' | 'merge') {
    if (!sharedSeasonPayload) return;
    if (mode === 'replace') {
      onUpdateSeasonRaces(sharedSeasonPayload.races);
      if (sharedSeasonPayload.year) yearFilter = sharedSeasonPayload.year;
      statusMessage = {
        kind: 'ok',
        text: `Loaded ${sharedSeasonPayload.races.length} races from shared Season link.`,
      };
    } else {
      const existingKeys = new Set(seasonRaces.map((r) => `${r.raceId}:${r.categoryId}`));
      const added = sharedSeasonPayload.races.filter(
        (r) => !existingKeys.has(`${r.raceId}:${r.categoryId}`),
      );
      onUpdateSeasonRaces([...seasonRaces, ...added]);
      statusMessage = {
        kind: 'ok',
        text: `Merged ${added.length} new races into your Season Arc (${sharedSeasonPayload.races.length - added.length} already present).`,
      };
    }
    onDismissSharedSeason?.();
  }

  async function copySavedPlanLink(plan: SavedPacePlan) {
    if (typeof window === 'undefined') return;
    const hash = encodePlanShareHash(savedPlanToSharePayload(plan));
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      copiedPlanId = plan.id;
      statusMessage = { kind: 'ok', text: `Copied editable #plan= link for ${plan.planName}.` };
      setTimeout(() => {
        if (copiedPlanId === plan.id) copiedPlanId = null;
      }, 2200);
    } catch {
      statusMessage = { kind: 'error', text: 'Could not copy link automatically.' };
    }
  }

  function exportTrailArcJson() {
    const backup: TrailArcBackup = {
      version: 2,
      runnerProfile: $state.snapshot(backupProfile),
      activePlan: activePlan ? $state.snapshot(activePlan) : null,
      seasonRaces: $state.snapshot(seasonRaces),
      savedPlans: $state.snapshot(savedPlans),
    };
    const json = serializeTrailArcBackup(backup);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`trailarc-backup-${stamp}.trailarc.json`, json, 'application/json;charset=utf-8');
    statusMessage = {
      kind: 'ok',
      text: `Exported .trailarc.json (${seasonRaces.length} season races, ${savedPlans.length} saved GPX plans).`,
    };
  }

  async function importTrailArcJson(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const backup = parseTrailArcBackup(text);
      onImportBackup(backup);
      const plansCount = backup.savedPlans?.length ?? (backup.activePlan ? 1 : 0);
      statusMessage = {
        kind: 'ok',
        text: `Imported ${backup.seasonRaces.length} season races${plansCount > 0 ? `, ${plansCount} saved plan${plansCount === 1 ? '' : 's'}` : ''}, and runner profile from ${file.name}.`,
      };
    } catch (err) {
      statusMessage = {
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

  function downloadFullSeasonIcs() {
    if (summary.entries.length === 0) return;
    const ics = buildSeasonIcs(
      summary.entries.map((e) => ({
        race: e.race,
        category: e.category,
        priority: e.seasonRace.priority,
      })),
    );
    const suffix = yearFilter === 'all' ? 'all' : String(yearFilter);
    downloadTextFile(`trailarc-season-${suffix}.ics`, ics, 'text/calendar;charset=utf-8');
    statusMessage = {
      kind: 'ok',
      text: `Exported ${summary.entries.length} races into trailarc-season-${suffix}.ics.`,
    };
  }

  function loadStarterSeason() {
    onUpdateSeasonRaces([
      { raceId: 'tahura-trail-2027', categoryId: 'tahura-trail-2027-42k', priority: 'B' },
      { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-36k', priority: 'A' },
      { raceId: 'merbabu-skyrace-2027', categoryId: 'merbabu-skyrace-2027-20k', priority: 'B' },
      { raceId: 'dieng-caldera-race-2027', categoryId: 'dieng-2027-45k', priority: 'A' },
    ]);
    yearFilter = 2027;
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
        if (catalog.length > 0) {
          selectedRaceId = catalog[0]?.id ?? '';
          selectedCategoryId = catalog[0]?.categories[0]?.id ?? '';
        }
      }
      if (profilesRes && profilesRes.ok) {
        gpxProfiles = (await profilesRes.json()) as GpxProfileMap;
      }
    } finally {
      isLoading = false;
    }
  });
</script>

<div class="space-y-5">
  <!-- Header + Share / Backup Actions -->
  <div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div>
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="rounded-[2px] border border-ink bg-sheet px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink"
        >
          My Season &amp; Saved Plans
        </span>
        <span class="font-mono text-xs tabular-nums text-ink-muted">
          A:{summary.priorityCounts.A} · B:{summary.priorityCounts.B} · C:{summary.priorityCounts.C}
        </span>
        {#if savedPlans.length > 0}
          <span class="font-mono text-xs tabular-nums text-trail-emerald">
            · {savedPlans.length} GPX {savedPlans.length === 1 ? 'plan' : 'plans'} saved
          </span>
        {/if}
      </div>
      <h1 class="mt-1 font-display text-3xl font-extrabold uppercase tracking-tight text-ink">
        Personal Trail Season Hub
      </h1>
      <p class="font-sans text-xs text-ink-muted">
        Plan A/B/C peaks, share your season as a link, and resume any auto-saved GPX pace plan from one place.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onclick={shareSeasonLink}
        disabled={summary.raceCount === 0}
        class="inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-3.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald disabled:opacity-45 dark:bg-white dark:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">share</span>
        <span>Share Season Link</span>
      </button>

      {#if summary.raceCount > 0}
        <button
          type="button"
          onclick={downloadFullSeasonIcs}
          class="inline-flex items-center gap-1.5 rounded-[2px] border border-ink bg-sheet px-3 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-sheet-alt transition-colors duration-100"
          title="Export all season races into one .ics calendar file"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">calendar_add_on</span>
          <span>All .ICS</span>
        </button>
      {/if}

      <label
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border border-ink/50 bg-sheet px-2.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
        title="Import .trailarc.json backup"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">upload</span>
        <span>Import</span>
        <input type="file" accept=".json,.trailarc.json,application/json" onchange={importTrailArcJson} class="hidden" />
      </label>

      <button
        type="button"
        onclick={exportTrailArcJson}
        class="inline-flex items-center gap-1.5 rounded-[2px] border border-ink/50 bg-sheet px-2.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
        title="Download full .trailarc.json backup (profile + season + all saved GPX plans)"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">download</span>
        <span>Backup</span>
      </button>
    </div>
  </div>

  <!-- Sub-Tab Switcher: Season Arc vs Saved GPX Plans -->
  <div class="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-0">
    <div class="flex items-center gap-1" role="tablist" aria-label="Season hub views">
      <button
        type="button"
        role="tab"
        aria-selected={activeSubTab === 'season'}
        onclick={() => (activeSubTab = 'season')}
        class="inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {activeSubTab === 'season'
          ? 'border-ink text-ink'
          : 'border-transparent text-ink-muted hover:text-ink'}"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">explore</span>
        <span>Season Arc</span>
        <span class="rounded-[2px] border border-ink/40 bg-sheet px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink">
          {seasonRaces.length}
        </span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeSubTab === 'plans'}
        onclick={() => (activeSubTab = 'plans')}
        class="inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {activeSubTab === 'plans'
          ? 'border-ink text-ink'
          : 'border-transparent text-ink-muted hover:text-ink'}"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">folder_open</span>
        <span>Saved GPX Plans</span>
        <span class="rounded-[2px] border border-ink/40 bg-sheet px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink">
          {savedPlans.length}
        </span>
      </button>
    </div>

    {#if activeSubTab === 'season' && summary.availableYears.length > 1}
      <div class="flex items-center gap-1 pb-2">
        <span class="mr-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Year</span>
        <button
          type="button"
          onclick={() => (yearFilter = 'all')}
          class="rounded-[2px] border px-2 py-1 font-mono text-[11px] font-semibold transition-colors {yearFilter === 'all'
            ? 'border-ink bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'border-ink/30 bg-sheet text-ink-muted hover:border-ink hover:text-ink'}"
        >
          ALL
        </button>
        {#each summary.availableYears as yr (yr)}
          <button
            type="button"
            onclick={() => (yearFilter = yr)}
            class="rounded-[2px] border px-2 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors {yearFilter === yr
              ? 'border-ink bg-ink text-white dark:bg-white dark:text-slate-950'
              : 'border-ink/30 bg-sheet text-ink-muted hover:border-ink hover:text-ink'}"
          >
            {yr}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Shared #season= Link Import Banner -->
  {#if sharedSeasonPayload}
    <section
      aria-label="Shared season link preview"
      class="rounded-[2px] border border-trail-emerald bg-status-safe-bg p-4 space-y-3"
    >
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="flex items-center gap-1.5 font-sans text-xs font-bold uppercase tracking-wider text-trail-emerald">
            <span class="material-symbols-outlined text-[17px]" aria-hidden="true">link</span>
            <span>Shared Season Arc Link ({sharedSeasonPayload.races.length} races)</span>
          </div>
          <p class="mt-0.5 font-sans text-xs text-ink">
            Choose whether to replace your current season or merge these races without overwriting your existing bookmarks.
          </p>
        </div>
        <button
          type="button"
          onclick={() => onDismissSharedSeason?.()}
          class="font-sans text-xs font-semibold text-ink-muted underline hover:text-ink"
        >
          Cancel
        </button>
      </div>

      {#if sharedPreviewEntries.length > 0}
        <div class="flex flex-wrap gap-1.5">
          {#each sharedPreviewEntries as item (`shared-${item.race.id}-${item.category.id}`)}
            <span class="inline-flex items-center gap-1 rounded-[2px] border border-ink/30 bg-sheet px-2 py-0.5 font-mono text-[11px] text-ink">
              <span class="rounded-[2px] px-1 text-[10px] font-bold {priorityPillClasses(item.seasonRace.priority)}">
                {item.seasonRace.priority}
              </span>
              <span>{item.race.startDate.slice(0, 7)}</span>
              <span class="font-sans font-medium">{item.race.name}</span>
              <span class="text-ink-muted">{item.category.label}</span>
            </span>
          {/each}
        </div>
      {/if}

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onclick={() => applySharedSeason('merge')}
          class="inline-flex items-center gap-1.5 rounded-[2px] bg-trail-emerald px-3.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-primary-hover"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">merge</span>
          <span>Merge into My Season</span>
        </button>
        <button
          type="button"
          onclick={() => applySharedSeason('replace')}
          class="inline-flex items-center gap-1.5 rounded-[2px] border border-ink bg-sheet px-3.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-sheet-alt"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">swap_horiz</span>
          <span>Replace My Season</span>
        </button>
      </div>
    </section>
  {/if}

  {#if statusMessage}
    <div
      role="status"
      class="flex items-center justify-between gap-2 rounded-[2px] border px-4 py-2.5 text-xs {statusMessage.kind === 'ok'
        ? 'border-status-safe bg-status-safe-bg text-status-safe'
        : 'border-status-danger bg-status-danger-bg text-status-danger'}"
    >
      <span>{statusMessage.text}</span>
      <button type="button" onclick={() => (statusMessage = null)} class="underline font-semibold shrink-0">Dismiss</button>
    </div>
  {/if}

  {#if shareLinkPreview}
    <div class="flex flex-col gap-2 rounded-[2px] border border-ink/40 bg-sheet-alt p-3 sm:flex-row sm:items-center">
      <div class="min-w-0 flex-1">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Shareable Season URL (no account needed)
        </div>
        <input
          type="text"
          readonly
          value={shareLinkPreview}
          onclick={(e) => (e.currentTarget as HTMLInputElement).select()}
          class="mt-1 w-full rounded-[2px] border border-ink/30 bg-sheet px-2.5 py-1 font-mono text-[11px] text-ink focus:outline-none"
        />
      </div>
      <button
        type="button"
        onclick={() => (shareLinkPreview = null)}
        class="self-start sm:self-end rounded-[2px] border border-ink/40 bg-sheet px-2.5 py-1 font-sans text-xs font-semibold text-ink hover:border-ink"
      >
        Hide
      </button>
    </div>
  {/if}

  {#if activeSubTab === 'season'}
    <!-- Yearly KPI Summary Strip -->
    <section class="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div class="rounded-[2px] border border-ink bg-sheet p-4">
        <div class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {yearFilter === 'all' ? 'Total' : yearFilter} Effort-KM
        </div>
        <div class="mt-1 font-mono text-2xl font-semibold tabular-nums text-trail-emerald">
          {formatMetric(summary.totalEffortKm, 1)}
        </div>
        <div class="mt-0.5 font-mono text-xs tabular-nums text-ink-muted">
          {formatMetric(summary.totalDistanceKm, 0, ' km')} · {formatElevation(summary.totalElevationGainM, { signed: true })}
        </div>
      </div>

      <div class="rounded-[2px] border border-ink bg-sheet p-4">
        <div class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Target Races</div>
        <div class="mt-1 flex items-baseline gap-2">
          <span class="font-mono text-2xl font-semibold tabular-nums text-ink">
            {summary.raceCount}
          </span>
          {#if summary.totalItraPoints > 0}
            <span class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-trail-emerald">
              {summary.totalItraPoints} ITRA pts
            </span>
          {/if}
        </div>
        <div class="mt-0.5 font-sans text-xs text-ink-muted">
          {summary.priorityCounts.A} A-Goal · {summary.priorityCounts.B} B-Build · {summary.priorityCounts.C} C-Fun
        </div>
      </div>

      <div class="rounded-[2px] border border-ink bg-sheet p-4">
        <div class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Recovery Spacing</div>
        <div
          class="mt-1 font-mono text-2xl font-semibold tabular-nums {summary.overlapCount > 0
            ? 'text-status-danger'
            : summary.tightRecoveryCount > 0
              ? 'text-summit-orange'
              : 'text-trail-emerald'}"
        >
          {summary.raceCount < 2
            ? '—'
            : summary.overlapCount > 0
              ? `${summary.overlapCount} Overlap`
              : summary.tightRecoveryCount > 0
                ? `${summary.tightRecoveryCount} Tight`
                : 'Balanced'}
        </div>
        <div class="mt-0.5 font-sans text-xs text-ink-muted">
          Checks 2–4 wk ultra recovery windows
        </div>
      </div>

      <div class="col-span-2 rounded-[2px] border border-ink bg-sheet p-4">
        <div class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Estimated Registration Budget</div>
        <div class="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {#if summary.budgetsByCurrency.length > 0}
            {#each summary.budgetsByCurrency as b (b.currency)}
              <span class="font-mono text-2xl font-semibold tabular-nums text-ink">
                {formatCurrency(b.amount, b.currency, true)}
              </span>
            {/each}
          {:else}
            <span class="font-mono text-2xl font-semibold tabular-nums text-ink-muted">—</span>
          {/if}
        </div>
        <div class="mt-0.5 font-sans text-xs text-ink-muted">
          Multi-currency sum from bookmarked categories
        </div>
      </div>
    </section>

    <!-- Horizontal 12-Month Timeline Grid -->
    <section class="overflow-hidden rounded-[2px] border border-ink bg-sheet">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-ink bg-sheet-alt px-4 py-3">
        <div>
          <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
            12-Month Race Timeline {yearFilter !== 'all' ? `(${yearFilter})` : ''}
          </h2>
          <p class="font-sans text-xs text-ink-muted">
            Click any race pill to jump to its card below
          </p>
        </div>
        <div class="flex items-center gap-3 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          <span class="inline-flex items-center gap-1">
            <span class="h-2.5 w-2.5 rounded-[2px] bg-summit-orange"></span> A-Peak
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="h-2.5 w-2.5 rounded-[2px] bg-trail-emerald"></span> B-Build
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="h-2.5 w-2.5 rounded-[2px] border border-ink/30 bg-ink/15 dark:bg-white/15"></span> C-Fun
          </span>
        </div>
      </div>

      <div class="p-3.5 md:p-4">
        <div class="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
          {#each MONTHS as label, mIdx (label)}
            {@const monthEntries = summary.entries.filter((e) => e.monthIndex === mIdx)}
            <div
              class="flex min-h-[104px] lg:min-h-[124px] flex-col rounded-[2px] border border-ink/25 bg-sheet-alt/60 p-2"
            >
              <div class="mb-2 flex items-center justify-between border-b border-ink/15 pb-1">
                <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">{label}</span>
                {#if monthEntries.length > 0}
                  <span class="font-mono text-[11px] font-semibold tabular-nums text-trail-emerald">
                    {monthEntries.length}
                  </span>
                {/if}
              </div>
              <div class="space-y-1.5">
                {#each monthEntries as entry (`${entry.race.id}-${entry.category.id}`)}
                  {@const entryKey = `${entry.race.id}-${entry.category.id}`}
                  <button
                    type="button"
                    onclick={() => scrollToRaceCard(entryKey)}
                    class="w-full text-left rounded-[2px] border border-ink/30 bg-sheet p-1.5 hover:border-ink transition-colors duration-100"
                    title={`${entry.race.name} (${entry.race.startDate})`}
                  >
                    <div class="flex items-center justify-between gap-1">
                      <span
                        class="rounded-[2px] px-1 py-0.5 font-mono text-[10px] font-bold {priorityPillClasses(entry.seasonRace.priority)}"
                      >
                        {entry.seasonRace.priority}
                      </span>
                      <span class="font-mono text-[10px] tabular-nums text-ink-muted">
                        {entry.category.label}
                      </span>
                    </div>
                    <div class="mt-1 truncate font-sans text-[11px] font-medium text-ink">
                      {entry.race.name}
                    </div>
                    {#if yearFilter === 'all' && summary.availableYears.length > 1}
                      <div class="font-mono text-[9px] tabular-nums text-ink-muted">
                        {entry.year}
                      </div>
                    {/if}
                  </button>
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
      class="flex flex-col gap-3 rounded-[2px] border border-ink bg-sheet p-4 lg:flex-row lg:items-end"
    >
      <div class="w-full lg:w-52">
        <label for="season-race-search" class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Filter Catalog
        </label>
        <input
          id="season-race-search"
          type="search"
          bind:value={raceSearch}
          placeholder="Search race, year, region..."
          class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet-alt px-2.5 py-2 font-sans text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
        />
      </div>

      <div class="flex-1 min-w-0">
        <label for="season-race-select" class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Add Race ({filteredCatalog.length})
        </label>
        <select
          id="season-race-select"
          bind:value={selectedRaceId}
          disabled={isLoading || filteredCatalog.length === 0}
          class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet-alt px-2.5 py-2 font-sans text-xs text-ink focus:border-ink focus:outline-none"
        >
          {#if filteredCatalog.length === 0}
            <option value="">No matching races</option>
          {:else}
            {#each filteredCatalog as r (r.id)}
              <option value={r.id}>{r.startDate} — {r.name} ({r.province})</option>
            {/each}
          {/if}
        </select>
      </div>

      <div class="w-full lg:w-44">
        <label for="season-cat-select" class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Category
        </label>
        <select
          id="season-cat-select"
          bind:value={selectedCategoryId}
          class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet-alt px-2.5 py-2 font-sans text-xs text-ink focus:border-ink focus:outline-none"
        >
          {#if selectedRaceObj}
            {#each selectedRaceObj.categories as c (c.id)}
              <option value={c.id}>{c.label} ({formatMetric(c.distanceKm, 0, ' km')})</option>
            {/each}
          {/if}
        </select>
      </div>

      <div class="w-full lg:w-32">
        <label for="season-prio-select" class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Priority
        </label>
        <select
          id="season-prio-select"
          bind:value={selectedPriority}
          class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet-alt px-2.5 py-2 font-sans text-xs text-ink focus:border-ink focus:outline-none"
        >
          <option value="A">A — Peak</option>
          <option value="B">B — Build</option>
          <option value="C">C — Tune-up</option>
        </select>
      </div>

      <button
        type="submit"
        disabled={!selectedRaceId || !selectedCategoryId}
        class="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-trail-emerald px-4 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-primary-hover disabled:opacity-45 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
        <span>Add</span>
      </button>
    </form>

    <!-- Chronological Race Cards with Recovery Gap Badges -->
    {#if summary.entries.length === 0}
      <section class="rounded-[2px] border border-ink bg-sheet p-8 text-center">
        <span class="material-symbols-outlined text-[36px] text-trail-emerald" aria-hidden="true">timeline</span>
        <h3 class="mt-2 font-display text-xl font-bold uppercase tracking-tight text-ink">
          Your Season Arc is empty
        </h3>
        <p class="mt-1 font-sans text-xs text-ink-muted">
          Add target races above, bookmark events from the Race Calendar, or load a sample 2027 Indonesian trail season.
        </p>
        <button
          type="button"
          onclick={loadStarterSeason}
          class="mt-4 inline-flex items-center gap-1.5 rounded-[2px] border border-ink bg-sheet-alt px-4 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">auto_awesome</span>
          <span>Load Sample 2027 Season (4 Races)</span>
        </button>
      </section>
    {:else}
      <div class="space-y-3">
        {#each summary.entries as entry (`${entry.race.id}-${entry.category.id}`)}
          {@const entryKey = `${entry.race.id}-${entry.category.id}`}
          {@const savedForRace = savedPlanByRaceCat.get(`${entry.race.id}:${entry.category.id}`) ?? null}
          {@const readiness = profile ? assessRaceReadiness(profile, entry.category) : null}
          {@const countdown = formatCountdown(entry.race.startDate)}

          {#if entry.recoveryDaysFromPrev !== null}
            <div class="flex items-center justify-center">
              <span
                class="inline-flex items-center gap-1.5 rounded-[2px] border px-3 py-0.5 font-mono text-[11px] tabular-nums {entry.recoveryStatus === 'overlap'
                  ? 'border-status-danger bg-status-danger-bg text-status-danger font-semibold'
                  : entry.recoveryStatus === 'tight'
                    ? 'border-status-caution bg-status-caution-bg text-status-caution font-semibold'
                    : 'border-ink/25 bg-sheet-alt text-ink-muted'}"
              >
                <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                  {entry.recoveryStatus === 'overlap'
                    ? 'error'
                    : entry.recoveryStatus === 'tight'
                      ? 'warning'
                      : 'schedule'}
                </span>
                {#if entry.recoveryStatus === 'overlap'}
                  DATE OVERLAP ({entry.recoveryDaysFromPrev}d gap)
                {:else}
                  {entry.recoveryWeeksFromPrev} wks ({entry.recoveryDaysFromPrev}d) recovery gap
                  {entry.recoveryStatus === 'tight' && entry.recommendedMinDays
                    ? `· TIGHT (rec ≥${entry.recommendedMinDays}d)`
                    : ''}
                {/if}
              </span>
            </div>
          {/if}

          <article
            id={`season-card-${entryKey}`}
            class="flex flex-col gap-4 rounded-[2px] border bg-sheet p-4 md:flex-row md:items-center md:justify-between transition-colors duration-200 {highlightedKey === entryKey
              ? 'border-trail-emerald ring-2 ring-trail-emerald/30'
              : 'border-ink'}"
          >
            <div class="flex items-start gap-3 min-w-0">
              <div class="flex flex-col gap-1 shrink-0">
                {#each ['A', 'B', 'C'] as p (p)}
                  <button
                    type="button"
                    onclick={() =>
                      changePriority(entry.race.id, entry.category.id, p as RacePriority)}
                    aria-label={`Set priority ${p}`}
                    class="h-6 w-7 rounded-[2px] font-mono text-[11px] font-bold transition-colors duration-100 {entry.seasonRace.priority === p
                      ? priorityPillClasses(p as RacePriority)
                      : 'border border-ink/25 bg-sheet-alt text-ink-muted hover:border-ink hover:text-ink'}"
                  >
                    {p}
                  </button>
                {/each}
              </div>

              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-mono text-xs font-bold tabular-nums text-trail-emerald">
                    {entry.race.startDate}
                  </span>
                  {#if countdown}
                    <span
                      class="rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums {countdown.isPast
                        ? 'border-ink/25 bg-sheet-alt text-ink-muted'
                        : 'border-ink/40 bg-sheet-alt text-ink'}"
                    >
                      {countdown.label}
                    </span>
                  {/if}
                  <span class="rounded-[2px] border border-ink/30 bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
                    {entry.category.label}
                  </span>
                  {#if entry.race.status === 'open'}
                    <span class="rounded-[2px] border border-trail-emerald/50 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald">
                      OPEN
                    </span>
                  {:else if entry.race.status === 'closed'}
                    <span class="rounded-[2px] border border-ink/25 bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink-muted">
                      CLOSED
                    </span>
                  {/if}
                  {#if entry.category.gpxUrl}
                    <span class="rounded-[2px] border border-ink/25 bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
                      GPX
                    </span>
                  {/if}
                  {#if savedForRace}
                    <span class="inline-flex items-center gap-1 rounded-[2px] border border-trail-emerald bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-trail-emerald">
                      <span class="material-symbols-outlined text-[12px]" aria-hidden="true">check_circle</span>
                      PLAN {formatDuration(savedForRace.targetTotalSec, { compact: true })}
                    </span>
                  {/if}
                </div>

                <h3 class="mt-1 font-display text-lg font-bold uppercase tracking-tight text-ink">
                  <button
                    type="button"
                    onclick={() => openRaceDetail(entry.race, entry.category.id)}
                    class="group inline-flex items-center gap-1 text-left hover:text-trail-emerald transition-colors duration-100"
                    title="View full race details"
                  >
                    <span class="group-hover:underline underline-offset-2">{entry.race.name}</span>
                    <span
                      class="material-symbols-outlined text-[16px] text-ink-muted group-hover:text-trail-emerald"
                      aria-hidden="true"
                    >
                      open_in_new
                    </span>
                  </button>
                </h3>
                <p class="font-sans text-xs text-ink-muted">
                  {entry.race.location} ·
                  <span class="font-mono tabular-nums text-ink">{formatMetric(entry.category.distanceKm, 1, ' km')}</span> ·
                  <span class="font-mono tabular-nums text-ink">{formatElevation(entry.category.elevationGainM, { signed: true })}</span> ·
                  Eff-KM <span class="font-mono tabular-nums text-ink">{formatMetric(entry.metrics.effortKm, 1)}</span>
                  {#if entry.category.itraPoints}
                    · <span class="font-mono tabular-nums text-ink">{entry.category.itraPoints} ITRA</span>
                  {/if}
                  {#if entry.category.fee}
                    · <span class="font-mono tabular-nums text-ink">{formatCurrency(entry.category.fee, entry.race.currency, true)}</span>
                  {/if}
                </p>

                {#if readiness && readiness.level !== 'unknown'}
                  <div class="mt-1.5 flex flex-wrap items-center gap-2">
                    <span
                      class="inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase {readinessBadgeClasses(readiness.level)}"
                    >
                      {readinessLabel(readiness.level)}
                    </span>
                    {#if readiness.predictedFinishSec}
                      <span class="font-mono text-[11px] tabular-nums text-ink-muted">
                        Est. {formatDuration(readiness.predictedFinishSec, { compact: true })}
                      </span>
                    {/if}
                  </div>
                {/if}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onclick={() => downloadIcs(entry.race, entry.category)}
                class="inline-flex h-8 items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:border-ink"
                title="Export .ics calendar reminder"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">event</span>
                <span>.ICS</span>
              </button>

              {#if savedForRace}
                <button
                  type="button"
                  onclick={() => onResumeSavedPlan(savedForRace)}
                  class="inline-flex h-8 items-center gap-1 rounded-[2px] bg-trail-emerald px-3 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-primary-hover"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">play_arrow</span>
                  <span>Resume Plan</span>
                </button>
              {:else}
                <button
                  type="button"
                  onclick={() =>
                    onPlanRace({
                      race: entry.race,
                      category: entry.category,
                      seededTargetSec: seedTargetSecondsForCategory(entry.category, profile),
                    })}
                  class="inline-flex h-8 items-center gap-1 rounded-[2px] bg-ink px-3 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">route</span>
                  <span>Plan Race</span>
                </button>
              {/if}

              <button
                type="button"
                onclick={() => removeEntry(entry.race.id, entry.category.id)}
                aria-label={`Remove ${entry.race.name} from season`}
                title="Remove from season"
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-ink/30 bg-sheet text-ink-muted hover:border-status-danger hover:text-status-danger"
              >
                <span class="material-symbols-outlined text-[16px] leading-none" aria-hidden="true">delete</span>
              </button>
            </div>
          </article>
        {/each}
      </div>

      <!-- Clear Season Footer -->
      <div class="flex items-center justify-end pt-1">
        {#if confirmClearSeason}
          <div class="flex items-center gap-2 font-sans text-xs">
            <span class="text-status-danger font-semibold">Clear all {seasonRaces.length} races?</span>
            <button
              type="button"
              onclick={() => {
                onUpdateSeasonRaces([]);
                confirmClearSeason = false;
                statusMessage = { kind: 'ok', text: 'Cleared Season Arc.' };
              }}
              class="rounded-[2px] bg-status-danger px-2.5 py-1 font-semibold uppercase tracking-wider text-white"
            >
              Confirm
            </button>
            <button
              type="button"
              onclick={() => (confirmClearSeason = false)}
              class="rounded-[2px] border border-ink/40 px-2.5 py-1 text-ink"
            >
              Cancel
            </button>
          </div>
        {:else}
          <button
            type="button"
            onclick={() => (confirmClearSeason = true)}
            class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted hover:text-status-danger"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">delete_sweep</span>
            <span>Clear Season</span>
          </button>
        {/if}
      </div>
    {/if}
  {:else}
    <!-- Sub-Tab 2: Saved GPX Pace Plans (auto-saved locally in localStorage + IndexedDB GPX cache) -->
    {#if savedPlans.length === 0}
      <section class="rounded-[2px] border border-ink bg-sheet p-8 text-center">
        <span class="material-symbols-outlined text-[36px] text-trail-emerald" aria-hidden="true">folder_open</span>
        <h3 class="mt-2 font-display text-xl font-bold uppercase tracking-tight text-ink">
          No saved GPX plans yet
        </h3>
        <p class="mt-1 font-sans text-xs text-ink-muted">
          Every course you edit in GPX Pace Studio (official hosted GPX or your own uploaded .GPX) is auto-saved right here so you can resume or share it anytime.
        </p>
        <button
          type="button"
          onclick={onOpenStudio}
          class="mt-4 inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-4 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">route</span>
          <span>Open GPX Pace Studio</span>
        </button>
      </section>
    {:else}
      <div class="space-y-3">
        {#each savedPlans as plan (plan.id)}
          <article class="flex flex-col gap-3 rounded-[2px] border border-ink bg-sheet p-4 md:flex-row md:items-center md:justify-between">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  class="rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase {plan.source === 'hosted'
                    ? 'border-trail-emerald/50 bg-status-safe-bg text-trail-emerald'
                    : 'border-ink/40 bg-sheet-alt text-ink'}"
                >
                  {plan.source === 'hosted' ? 'OFFICIAL GPX' : 'CUSTOM GPX'}
                </span>
                {#if plan.raceDateISO}
                  <span class="font-mono text-xs tabular-nums text-ink-muted">{plan.raceDateISO}</span>
                {/if}
                <span class="font-mono text-[11px] text-ink-muted">
                  · Saved {formatRelativeTime(plan.updatedAt)}
                </span>
              </div>

              {#if plan.raceId}
                {@const matchedRace = catalog.find((r) => r.id === plan.raceId) ?? null}
                {#if matchedRace}
                  <h3 class="font-display text-lg font-bold uppercase tracking-tight text-ink truncate">
                    <button
                      type="button"
                      onclick={() => openRaceDetail(matchedRace, plan.categoryId)}
                      class="group inline-flex max-w-full items-center gap-1 text-left hover:text-trail-emerald transition-colors duration-100"
                      title="View full race details"
                    >
                      <span class="truncate group-hover:underline underline-offset-2">{plan.planName}</span>
                      <span
                        class="material-symbols-outlined shrink-0 text-[16px] text-ink-muted group-hover:text-trail-emerald"
                        aria-hidden="true"
                      >
                        open_in_new
                      </span>
                    </button>
                  </h3>
                {:else}
                  <h3 class="font-display text-lg font-bold uppercase tracking-tight text-ink truncate">
                    {plan.planName}
                  </h3>
                {/if}
              {:else}
                <h3 class="font-display text-lg font-bold uppercase tracking-tight text-ink truncate">
                  {plan.planName}
                </h3>
              {/if}

              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-ink-muted">
                <span>
                  Target <strong class="text-trail-emerald">{formatDuration(plan.targetTotalSec, { compact: true })}</strong>
                </span>
                <span>
                  Start <strong class={plan.flagOffTime === '00:00' ? 'text-summit-orange' : 'text-ink'}>{plan.flagOffTime}{plan.flagOffTime === '00:00' ? ' (UNSET)' : ''}</strong>
                </span>
                {#if plan.distanceKm !== null}
                  <span>{formatMetric(plan.distanceKm, 1, ' km')}</span>
                {/if}
                {#if plan.elevationGainM !== null}
                  <span>{formatElevation(plan.elevationGainM, { signed: true })}</span>
                {/if}
                <span>{plan.waypoints.length} CPs</span>
                {#if plan.segmentOverrides.length > 0}
                  <span>{plan.segmentOverrides.length} overrides</span>
                {/if}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onclick={() => onResumeSavedPlan(plan)}
                class="inline-flex h-8 items-center gap-1 rounded-[2px] bg-trail-emerald px-3 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-primary-hover"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">play_arrow</span>
                <span>Open in Studio</span>
              </button>

              <button
                type="button"
                onclick={() => void copySavedPlanLink(plan)}
                class="inline-flex h-8 items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:border-ink"
                title="Copy editable #plan= link"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                  {copiedPlanId === plan.id ? 'check' : 'link'}
                </span>
                <span>{copiedPlanId === plan.id ? 'Copied' : 'Copy Link'}</span>
              </button>

              <button
                type="button"
                onclick={() => {
                  savedPlansStore.remove(plan.id);
                  statusMessage = { kind: 'ok', text: `Removed saved plan "${plan.planName}".` };
                }}
                aria-label={`Delete saved plan ${plan.planName}`}
                title="Delete saved plan"
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-ink/30 bg-sheet text-ink-muted hover:border-status-danger hover:text-status-danger"
              >
                <span class="material-symbols-outlined text-[16px] leading-none" aria-hidden="true">delete</span>
              </button>
            </div>
          </article>
        {/each}
      </div>
    {/if}

    <!-- Local Storage Info Footer -->
    <div class="rounded-[2px] border border-ink/25 bg-sheet-alt px-4 py-3 font-sans text-xs text-ink-muted">
      <strong class="text-ink">100% private &amp; local:</strong>
      Your {seasonRaces.length} season {seasonRaces.length === 1 ? 'race' : 'races'}, {savedPlans.length} saved GPX {savedPlans.length === 1 ? 'plan' : 'plans'}, and Readiness profile live in this browser's local storage. Use <strong>Share Season Link</strong>, <strong>Copy Link</strong>, or <strong>Backup (.trailarc.json)</strong> to move plans between phone and desktop.
    </div>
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
