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
  import { localeStore } from '../../stores/locale.svelte.ts';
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
    onOpenDebrief?: (planId?: string | null) => void;
    onOpenRaceDay?: (planId?: string | null) => void;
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
    onOpenDebrief,
    onOpenRaceDay,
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
        fetch('/data/races.json'),
        fetch('/data/gpx-profiles.json').catch(() => null),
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
  <!-- Clean Editorial Header + Share / Backup Actions -->
  <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
    <div>
      <h1 class="font-sans text-2xl sm:text-[28px] font-bold tracking-tight text-ink">
        {localeStore.t('Season Arc', 'Musim Lomba')}
      </h1>
      <p class="mt-0.5 font-sans text-xs text-ink-muted">
        {localeStore.t(
          'Plan A/B/C peaks, share your season as a link, and resume auto-saved GPX pace plans.',
          'Susun target lomba A/B/C, bagikan rencana musim via tautan, dan lanjutkan rencana GPX tersimpan.',
        )}
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onclick={shareSeasonLink}
        disabled={summary.raceCount === 0}
        class="inline-flex h-8 items-center gap-1.5 rounded-md bg-trail-emerald px-3.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-45 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">share</span>
        <span>{localeStore.t('Share Season Link', 'Bagikan Tautan Musim')}</span>
      </button>

      {#if summary.raceCount > 0}
        <button
          type="button"
          onclick={downloadFullSeasonIcs}
          class="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-3 font-sans text-xs font-medium text-ink hover:border-ink/40 transition-colors duration-100"
          title={localeStore.t('Export all season races into one .ics calendar file', 'Ekspor semua lomba musim ke satu file kalender .ics')}
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">calendar_add_on</span>
          <span>.ICS</span>
        </button>
      {/if}

      <label
        class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        title={localeStore.t('Import .trailarc.json backup', 'Impor cadangan .trailarc.json')}
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">upload</span>
        <span>{localeStore.t('Import', 'Impor')}</span>
        <input type="file" accept=".json,.trailarc.json,application/json" onchange={importTrailArcJson} class="hidden" />
      </label>

      <button
        type="button"
        onclick={exportTrailArcJson}
        class="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        title={localeStore.t('Download full .trailarc.json backup (profile + season + all saved GPX plans)', 'Unduh cadangan lengkap .trailarc.json (profil + musim + semua rencana GPX)')}
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">download</span>
        <span>{localeStore.t('Backup', 'Cadangan')}</span>
      </button>
    </div>
  </div>

  <!-- Sub-Tab Switcher: Season Arc vs Saved GPX Plans -->
  <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-outline-variant pb-2 sm:pb-0">
    <div class="flex flex-wrap items-center gap-1" role="tablist" aria-label={localeStore.t('Season hub views', 'Tampilan musim')}>
      <button
        type="button"
        role="tab"
        aria-selected={activeSubTab === 'season'}
        onclick={() => (activeSubTab = 'season')}
        class="inline-flex items-center gap-1.5 border-b-2 px-2.5 sm:px-3 py-2 sm:py-2.5 font-sans text-[13px] font-medium transition-colors duration-100 {activeSubTab === 'season'
          ? 'border-trail-emerald text-ink font-semibold'
          : 'border-transparent text-ink-muted hover:text-ink'}"
      >
        <span>{localeStore.t('Season Arc', 'Musim Lomba')}</span>
        <span class="rounded-full bg-surface-container px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-muted">
          {seasonRaces.length}
        </span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeSubTab === 'plans'}
        onclick={() => (activeSubTab = 'plans')}
        class="inline-flex items-center gap-1.5 border-b-2 px-2.5 sm:px-3 py-2 sm:py-2.5 font-sans text-[13px] font-medium transition-colors duration-100 {activeSubTab === 'plans'
          ? 'border-trail-emerald text-ink font-semibold'
          : 'border-transparent text-ink-muted hover:text-ink'}"
      >
        <span>{localeStore.t('Saved GPX Plans', 'Rencana GPX Tersimpan')}</span>
        <span class="rounded-full bg-surface-container px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-muted">
          {savedPlans.length}
        </span>
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      {#if onOpenRaceDay}
        <button
          type="button"
          onclick={() => onOpenRaceDay(null)}
          class="inline-flex items-center gap-1 rounded-md border border-emerald-600/40 bg-[#060E20] px-2.5 py-1 font-mono text-xs font-semibold text-emerald-300 hover:bg-slate-900 transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">timer</span>
          <span>{localeStore.t('Race Day', 'Hari H')}</span>
        </button>
      {/if}

      {#if onOpenDebrief}
        <button
          type="button"
          onclick={() => onOpenDebrief(null)}
          class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">analytics</span>
          <span>{localeStore.t('Debrief', 'Bedah Hasil')}</span>
        </button>
      {/if}
    </div>

    {#if activeSubTab === 'season' && summary.availableYears.length > 1}
      <div class="flex items-center gap-1.5 pb-2">
        <button
          type="button"
          onclick={() => (yearFilter = 'all')}
          class="rounded-full border px-3 py-0.5 font-sans text-xs font-medium transition-colors {yearFilter === 'all'
            ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
            : 'border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink'}"
        >
          {localeStore.t('All', 'Semua')}
        </button>
        {#each summary.availableYears as yr (yr)}
          <button
            type="button"
            onclick={() => (yearFilter = yr)}
            class="rounded-full border px-3 py-0.5 font-mono text-xs font-medium tabular-nums transition-colors {yearFilter === yr
              ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald font-semibold'
              : 'border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink'}"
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
      aria-label={localeStore.t('Shared season link preview', 'Pratinjau tautan musim')}
      class="rounded-lg border border-trail-emerald/50 bg-status-safe-bg p-4 space-y-3"
    >
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="flex items-center gap-1.5 font-sans text-xs font-semibold text-trail-emerald">
            <span class="material-symbols-outlined text-[17px]" aria-hidden="true">link</span>
            <span>{localeStore.t('Shared Season Arc Link', 'Tautan Musim Lomba Dibagikan')} ({sharedSeasonPayload.races.length} {localeStore.t('races', 'lomba')})</span>
          </div>
          <p class="mt-0.5 font-sans text-xs text-ink">
            {localeStore.t(
              'Choose whether to replace your current season or merge these races without overwriting your existing bookmarks.',
              'Pilih untuk mengganti musim Anda saat ini atau menggabungkan lomba tanpa menimpa daftar yang sudah ada.',
            )}
          </p>
        </div>
        <button
          type="button"
          onclick={() => onDismissSharedSeason?.()}
          class="font-sans text-xs font-semibold text-ink-muted underline hover:text-ink"
        >
          {localeStore.t('Cancel', 'Batal')}
        </button>
      </div>

      {#if sharedPreviewEntries.length > 0}
        <div class="flex flex-wrap gap-1.5">
          {#each sharedPreviewEntries as item (`shared-${item.race.id}-${item.category.id}`)}
            <span class="inline-flex items-center gap-1 rounded-sm border border-outline-variant bg-sheet px-2 py-0.5 font-mono text-[11px] text-ink">
              <span class="rounded-sm px-1 text-[10px] font-bold {priorityPillClasses(item.seasonRace.priority)}">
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
          class="inline-flex h-8 items-center gap-1.5 rounded-md bg-trail-emerald px-3.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">merge</span>
          <span>{localeStore.t('Merge into My Season', 'Gabungkan ke Musim Saya')}</span>
        </button>
        <button
          type="button"
          onclick={() => applySharedSeason('replace')}
          class="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-3.5 font-sans text-xs font-medium text-ink hover:border-ink/40"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">swap_horiz</span>
          <span>{localeStore.t('Replace My Season', 'Ganti Musim Saya')}</span>
        </button>
      </div>
    </section>
  {/if}

  {#if statusMessage}
    <div
      role="status"
      class="flex items-center justify-between gap-2 rounded-md border px-4 py-2.5 text-xs {statusMessage.kind === 'ok'
        ? 'border-status-safe/40 bg-status-safe-bg text-status-safe'
        : 'border-status-danger/40 bg-status-danger-bg text-status-danger'}"
    >
      <span>{statusMessage.text}</span>
      <button type="button" onclick={() => (statusMessage = null)} class="underline font-semibold shrink-0">
        {localeStore.t('Dismiss', 'Tutup')}
      </button>
    </div>
  {/if}

  {#if shareLinkPreview}
    <div class="flex flex-col gap-2 rounded-lg border border-outline-variant bg-sheet p-3 sm:flex-row sm:items-center">
      <div class="min-w-0 flex-1">
        <div class="font-sans text-[11px] font-medium text-ink-muted">
          {localeStore.t('Shareable Season URL (no account needed)', 'Tautan Musim Lomba (tanpa akun)')}
        </div>
        <input
          type="text"
          readonly
          value={shareLinkPreview}
          onclick={(e) => (e.currentTarget as HTMLInputElement).select()}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet-alt px-2.5 py-1.5 font-mono text-[11px] text-ink focus:outline-none"
        />
      </div>
      <button
        type="button"
        onclick={() => (shareLinkPreview = null)}
        class="self-start sm:self-end rounded-md border border-outline-variant bg-sheet px-3 py-1.5 font-sans text-xs font-medium text-ink hover:border-ink/40"
      >
        {localeStore.t('Hide', 'Sembunyikan')}
      </button>
    </div>
  {/if}

  {#if activeSubTab === 'season'}
    <!-- Unified Hairline-Divided Telemetry Bar (2x2 mobile, 4-col desktop) -->
    <section class="grid grid-cols-2 lg:grid-cols-4 overflow-hidden rounded-lg border border-outline-variant bg-sheet">
      <div class="border-b border-r border-grid-line p-4 lg:border-b-0">
        <div class="font-mono text-2xl font-bold tabular-nums text-ink">
          {formatMetric(summary.totalEffortKm, 1)}
          <span class="font-sans text-xs font-medium text-ink-muted">Eff-KM</span>
        </div>
        <div class="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
          {formatMetric(summary.totalDistanceKm, 0, ' km')} · {formatElevation(summary.totalElevationGainM, { signed: true })}
        </div>
      </div>

      <div class="border-b border-grid-line p-4 lg:border-b-0 lg:border-r">
        <div class="flex items-baseline justify-between gap-2">
          <div class="font-mono text-2xl font-bold tabular-nums text-ink">
            {summary.raceCount}
            <span class="font-sans text-xs font-medium text-ink-muted">
              {localeStore.t(summary.raceCount === 1 ? 'Race' : 'Races', 'Lomba')}
            </span>
          </div>
          {#if summary.totalItraPoints > 0}
            <span class="font-mono text-[11px] font-medium tabular-nums text-trail-emerald">
              {summary.totalItraPoints} ITRA
            </span>
          {/if}
        </div>
        <div class="mt-0.5 font-sans text-xs text-ink-muted">
          A:{summary.priorityCounts.A} · B:{summary.priorityCounts.B} · C:{summary.priorityCounts.C}
        </div>
      </div>

      <div class="border-r border-grid-line p-4">
        <div class="flex items-center gap-1.5">
          {#if summary.raceCount >= 2}
            <span
              class="h-2 w-2 rounded-full {summary.overlapCount > 0
                ? 'bg-status-danger'
                : summary.tightRecoveryCount > 0
                  ? 'bg-summit-orange'
                  : 'bg-trail-emerald'}"
              aria-hidden="true"
            ></span>
          {/if}
          <span
            class="font-sans text-lg font-bold {summary.overlapCount > 0
              ? 'text-status-danger'
              : summary.tightRecoveryCount > 0
                ? 'text-summit-orange'
                : 'text-ink'}"
          >
            {summary.raceCount < 2
              ? '—'
              : summary.overlapCount > 0
                ? `${summary.overlapCount} ${localeStore.t('Overlap', 'Bentrok')}`
                : summary.tightRecoveryCount > 0
                  ? `${summary.tightRecoveryCount} ${localeStore.t('Tight', 'Rapat')}`
                  : localeStore.t('Balanced', 'Seimbang')}
          </span>
        </div>
        <div class="mt-0.5 font-sans text-xs text-ink-muted">
          {localeStore.t('Recovery spacing', 'Jarak pemulihan')}
        </div>
      </div>

      <div class="p-4">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          {#if summary.budgetsByCurrency.length > 0}
            {#each summary.budgetsByCurrency as b (b.currency)}
              <span class="font-mono text-xl font-bold tabular-nums text-ink">
                {formatCurrency(b.amount, b.currency, true)}
              </span>
            {/each}
          {:else}
            <span class="font-mono text-xl font-bold tabular-nums text-ink-muted">—</span>
          {/if}
        </div>
        <div class="mt-0.5 font-sans text-xs text-ink-muted">
          {localeStore.t('Est. registration budget', 'Est. biaya pendaftaran')}
        </div>
      </div>
    </section>

    <!-- Horizontal 12-Month Timeline Grid -->
    <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-3">
        <div>
          <h2 class="font-sans text-sm font-semibold text-ink">
            {localeStore.t('12-Month Race Timeline', 'Linimasa Lomba 12 Bulan')} {yearFilter !== 'all' ? `(${yearFilter})` : ''}
          </h2>
          <p class="font-sans text-xs text-ink-muted">
            {localeStore.t('Click any race pill to jump to its card below', 'Klik lomba mana pun untuk menuju kartunya di bawah')}
          </p>
        </div>
        <div class="flex items-center gap-3 font-sans text-xs text-ink-muted">
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-sm bg-summit-orange"></span> {localeStore.t('A-Peak', 'A-Utama')}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-sm bg-trail-emerald"></span> {localeStore.t('B-Build', 'B-Latihan')}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-sm border border-outline-variant bg-surface-container"></span> {localeStore.t('C-Fun', 'C-Santai')}
          </span>
        </div>
      </div>

      <div class="p-3.5 md:p-4">
        <div class="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
          {#each MONTHS as label, mIdx (label)}
            {@const monthEntries = summary.entries.filter((e) => e.monthIndex === mIdx)}
            <div
              class="flex min-h-[104px] lg:min-h-[120px] flex-col rounded-md border border-grid-line bg-sheet-alt/60 p-2"
            >
              <div class="mb-2 flex items-center justify-between border-b border-grid-line pb-1">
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
                    class="w-full text-left rounded-sm border border-outline-variant bg-sheet p-1.5 hover:border-trail-emerald transition-colors duration-100"
                    title={`${entry.race.name} (${entry.race.startDate})`}
                  >
                    <div class="flex items-center justify-between gap-1">
                      <span
                        class="rounded-sm px-1 py-0.5 font-mono text-[10px] font-bold {priorityPillClasses(entry.seasonRace.priority)}"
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
      class="flex flex-col gap-3 rounded-lg border border-outline-variant bg-sheet p-4 lg:flex-row lg:items-end"
    >
      <div class="w-full lg:w-52">
        <label for="season-race-search" class="block font-sans text-[11px] font-medium text-ink-muted">
          {localeStore.t('Filter Catalog', 'Cari Katalog')}
        </label>
        <input
          id="season-race-search"
          type="search"
          bind:value={raceSearch}
          placeholder={localeStore.t('Search race, year, region...', 'Cari lomba, tahun, wilayah...')}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs text-ink placeholder:text-ink-muted focus:border-trail-emerald focus:outline-none"
        />
      </div>

      <div class="flex-1 min-w-0">
        <label for="season-race-select" class="block font-sans text-[11px] font-medium text-ink-muted">
          {localeStore.t('Add Race', 'Tambah Lomba')} ({filteredCatalog.length})
        </label>
        <select
          id="season-race-select"
          bind:value={selectedRaceId}
          disabled={isLoading || filteredCatalog.length === 0}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
        >
          {#if filteredCatalog.length === 0}
            <option value="">{localeStore.t('No matching races', 'Tidak ada lomba cocok')}</option>
          {:else}
            {#each filteredCatalog as r (r.id)}
              <option value={r.id}>{r.startDate} — {r.name} ({r.province})</option>
            {/each}
          {/if}
        </select>
      </div>

      <div class="w-full lg:w-44">
        <label for="season-cat-select" class="block font-sans text-[11px] font-medium text-ink-muted">
          {localeStore.t('Category', 'Kategori')}
        </label>
        <select
          id="season-cat-select"
          bind:value={selectedCategoryId}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
        >
          {#if selectedRaceObj}
            {#each selectedRaceObj.categories as c (c.id)}
              <option value={c.id}>{c.label} ({formatMetric(c.distanceKm, 0, ' km')})</option>
            {/each}
          {/if}
        </select>
      </div>

      <div class="w-full lg:w-32">
        <label for="season-prio-select" class="block font-sans text-[11px] font-medium text-ink-muted">
          {localeStore.t('Priority', 'Prioritas')}
        </label>
        <select
          id="season-prio-select"
          bind:value={selectedPriority}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-2 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none"
        >
          <option value="A">{localeStore.t('A — Peak', 'A — Utama')}</option>
          <option value="B">{localeStore.t('B — Build', 'B — Latihan')}</option>
          <option value="C">{localeStore.t('C — Tune-up', 'C — Santai')}</option>
        </select>
      </div>

      <button
        type="submit"
        disabled={!selectedRaceId || !selectedCategoryId}
        class="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-45 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
        <span>{localeStore.t('Add', 'Tambah')}</span>
      </button>
    </form>

    <!-- Chronological Race Cards with Quiet Recovery Gap Dividers -->
    {#if summary.entries.length === 0}
      <section class="rounded-lg border border-outline-variant bg-sheet p-8 text-center">
        <span class="material-symbols-outlined text-[36px] text-trail-emerald" aria-hidden="true">timeline</span>
        <h3 class="mt-2 font-sans text-lg font-bold text-ink">
          {localeStore.t('Your Season Arc is empty', 'Musim Lomba Anda masih kosong')}
        </h3>
        <p class="mt-1 font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Add target races above, bookmark events from the Race Calendar, or load a sample 2027 Indonesian trail season.',
            'Tambahkan lomba target di atas, tandai lomba dari Kalender, atau muat contoh musim trail Indonesia 2027.',
          )}
        </p>
        <button
          type="button"
          onclick={loadStarterSeason}
          class="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">auto_awesome</span>
          <span>{localeStore.t('Load Sample 2027 Season (4 Races)', 'Muat Contoh Musim 2027 (4 Lomba)')}</span>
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
            <div class="flex items-center gap-3 py-0.5">
              <div class="h-px flex-1 bg-grid-line"></div>
              <span
                class="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-[11px] tabular-nums {entry.recoveryStatus === 'overlap'
                  ? 'border-status-danger/50 bg-status-danger-bg text-status-danger font-semibold'
                  : entry.recoveryStatus === 'tight'
                    ? 'border-status-caution/50 bg-status-caution-bg text-status-caution font-semibold'
                    : 'border-grid-line bg-sheet text-ink-muted'}"
              >
                <span class="material-symbols-outlined text-[14px]" aria-hidden="true">
                  {entry.recoveryStatus === 'overlap'
                    ? 'error'
                    : entry.recoveryStatus === 'tight'
                      ? 'warning'
                      : 'schedule'}
                </span>
                {#if entry.recoveryStatus === 'overlap'}
                  {localeStore.t('Date overlap', 'Tanggal bentrok')} ({entry.recoveryDaysFromPrev}{localeStore.t('d gap', 'h jeda')})
                {:else}
                  {entry.recoveryWeeksFromPrev} {localeStore.t('wks', 'mgg')} ({entry.recoveryDaysFromPrev}{localeStore.t('d', 'h')}) {localeStore.t('recovery', 'pemulihan')}
                  {entry.recoveryStatus === 'tight' && entry.recommendedMinDays
                    ? `· ${localeStore.t('Tight (rec', 'Rapat (saran')} ≥${entry.recommendedMinDays}${localeStore.t('d)', 'h)')}`
                    : ''}
                {/if}
              </span>
              <div class="h-px flex-1 bg-grid-line"></div>
            </div>
          {/if}

          <article
            id={`season-card-${entryKey}`}
            class="flex flex-col gap-4 rounded-lg border bg-sheet p-4 md:flex-row md:items-center md:justify-between transition-colors duration-200 {highlightedKey === entryKey
              ? 'border-trail-emerald ring-2 ring-trail-emerald/25'
              : 'border-outline-variant hover:border-ink/40'}"
          >
            <div class="flex items-start gap-3 min-w-0">
              <div class="flex flex-col gap-1 shrink-0">
                {#each ['A', 'B', 'C'] as p (p)}
                  <button
                    type="button"
                    onclick={() =>
                      changePriority(entry.race.id, entry.category.id, p as RacePriority)}
                    aria-label={`Set priority ${p}`}
                    class="h-6 w-7 rounded-sm font-mono text-[11px] font-bold transition-colors duration-100 {entry.seasonRace.priority === p
                      ? priorityPillClasses(p as RacePriority)
                      : 'border border-grid-line bg-sheet-alt text-ink-muted hover:border-ink/40 hover:text-ink'}"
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
                      class="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums {countdown.isPast
                        ? 'border-outline-variant bg-sheet-alt text-ink-muted'
                        : 'border-outline-variant bg-sheet-alt text-ink'}"
                    >
                      {countdown.label}
                    </span>
                  {/if}
                  <span class="rounded-sm border border-outline-variant bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
                    {entry.category.label}
                  </span>
                  {#if entry.race.status === 'open'}
                    <span class="rounded-sm border border-trail-emerald/50 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald">
                      {localeStore.t('OPEN', 'BUKA')}
                    </span>
                  {:else if entry.race.status === 'closed'}
                    <span class="rounded-sm border border-outline-variant bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink-muted">
                      {localeStore.t('CLOSED', 'TUTUP')}
                    </span>
                  {/if}
                  {#if entry.category.gpxUrl}
                    <span class="rounded-sm border border-outline-variant bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
                      GPX
                    </span>
                  {/if}
                  {#if savedForRace}
                    <span class="inline-flex items-center gap-1 rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-trail-emerald">
                      <span class="material-symbols-outlined text-[12px]" aria-hidden="true">check_circle</span>
                      {localeStore.t('PLAN', 'RENCANA')} {formatDuration(savedForRace.targetTotalSec, { compact: true })}
                    </span>
                  {/if}
                </div>

                <h3 class="mt-1 font-display text-lg font-bold uppercase tracking-tight text-ink">
                  <button
                    type="button"
                    onclick={() => openRaceDetail(entry.race, entry.category.id)}
                    class="group inline-flex items-center gap-1 text-left hover:text-trail-emerald transition-colors duration-100"
                    title={localeStore.t('View full race details', 'Lihat detail lengkap lomba')}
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
                      class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase {readinessBadgeClasses(readiness.level)}"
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
              {#if savedForRace}
                <button
                  type="button"
                  onclick={() => onResumeSavedPlan(savedForRace)}
                  class="inline-flex h-8 items-center gap-1 rounded-md bg-trail-emerald px-3 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">play_arrow</span>
                  <span>{localeStore.t('Resume Plan', 'Lanjutkan')}</span>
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
                  class="inline-flex h-8 items-center gap-1 rounded-md bg-trail-emerald px-3 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">route</span>
                  <span>{localeStore.t('Plan Race', 'Rencanakan')}</span>
                </button>
              {/if}

              <button
                type="button"
                onclick={() => downloadIcs(entry.race, entry.category)}
                class="inline-flex h-8 items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink hover:border-ink/40 transition-colors duration-100"
                title={localeStore.t('Export .ics calendar reminder', 'Ekspor pengingat kalender .ics')}
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">event</span>
                <span>.ICS</span>
              </button>

              <button
                type="button"
                onclick={() => removeEntry(entry.race.id, entry.category.id)}
                aria-label={localeStore.t(`Remove ${entry.race.name} from season`, `Hapus ${entry.race.name} dari musim`)}
                title={localeStore.t('Remove from season', 'Hapus dari musim')}
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-status-danger hover:text-status-danger transition-colors duration-100"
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
            <span class="text-status-danger font-semibold">
              {localeStore.t(`Clear all ${seasonRaces.length} races?`, `Hapus semua ${seasonRaces.length} lomba?`)}
            </span>
            <button
              type="button"
              onclick={() => {
                onUpdateSeasonRaces([]);
                confirmClearSeason = false;
                statusMessage = { kind: 'ok', text: localeStore.t('Cleared Season Arc.', 'Musim Lomba dikosongkan.') };
              }}
              class="rounded-md bg-status-danger px-2.5 py-1 font-semibold text-white"
            >
              {localeStore.t('Confirm', 'Ya, Hapus')}
            </button>
            <button
              type="button"
              onclick={() => (confirmClearSeason = false)}
              class="rounded-md border border-outline-variant px-2.5 py-1 text-ink"
            >
              {localeStore.t('Cancel', 'Batal')}
            </button>
          </div>
        {:else}
          <button
            type="button"
            onclick={() => (confirmClearSeason = true)}
            class="inline-flex items-center gap-1 font-sans text-xs font-medium text-ink-muted hover:text-status-danger"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">delete_sweep</span>
            <span>{localeStore.t('Clear Season', 'Kosongkan Musim')}</span>
          </button>
        {/if}
      </div>
    {/if}
  {:else}
    <!-- Sub-Tab 2: Saved GPX Pace Plans (auto-saved locally in localStorage + IndexedDB GPX cache) -->
    {#if savedPlans.length === 0}
      <section class="rounded-lg border border-outline-variant bg-sheet p-8 text-center">
        <span class="material-symbols-outlined text-[36px] text-trail-emerald" aria-hidden="true">folder_open</span>
        <h3 class="mt-2 font-sans text-lg font-bold text-ink">
          {localeStore.t('No saved GPX plans yet', 'Belum ada rencana GPX tersimpan')}
        </h3>
        <p class="mt-1 font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Every course you edit in GPX Pace Studio (official hosted GPX or your own uploaded .GPX) is auto-saved right here so you can resume or share it anytime.',
            'Setiap rute yang Anda atur di GPX Pace Studio (GPX resmi atau unggahan pribadi) otomatis tersimpan di sini agar dapat dilanjutkan atau dibagikan kapan saja.',
          )}
        </p>
        <button
          type="button"
          onclick={onOpenStudio}
          class="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">route</span>
          <span>{localeStore.t('Open GPX Pace Studio', 'Buka GPX Pace Studio')}</span>
        </button>
      </section>
    {:else}
      <div class="space-y-3">
        {#each savedPlans as plan (plan.id)}
          <article class="flex flex-col gap-3 rounded-lg border border-outline-variant bg-sheet p-4 hover:border-ink/40 md:flex-row md:items-center md:justify-between transition-colors duration-100">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  class="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase {plan.source === 'hosted'
                    ? 'border-trail-emerald/40 bg-status-safe-bg text-trail-emerald'
                    : 'border-grid-line bg-sheet-alt text-ink-muted'}"
                >
                  {plan.source === 'hosted' ? localeStore.t('Official GPX', 'GPX Resmi') : localeStore.t('Custom GPX', 'GPX Pribadi')}
                </span>
                {#if plan.raceDateISO}
                  <span class="font-mono text-xs tabular-nums text-ink-muted">{plan.raceDateISO}</span>
                {/if}
                <span class="font-mono text-[11px] text-ink-muted">
                  · {localeStore.t('Saved', 'Disimpan')} {formatRelativeTime(plan.updatedAt)}
                </span>
              </div>

              {#if plan.raceId}
                {@const matchedRace = catalog.find((r) => r.id === plan.raceId) ?? null}
                {#if matchedRace}
                  <h3 class="font-sans text-[16px] font-bold tracking-tight text-ink truncate">
                    <button
                      type="button"
                      onclick={() => openRaceDetail(matchedRace, plan.categoryId)}
                      class="group inline-flex max-w-full items-center gap-1 text-left hover:text-trail-emerald transition-colors duration-100"
                      title={localeStore.t('View full race details', 'Lihat detail lengkap lomba')}
                    >
                      <span class="truncate group-hover:underline underline-offset-2">{plan.planName}</span>
                      <span
                        class="material-symbols-outlined shrink-0 text-[15px] text-ink-muted group-hover:text-trail-emerald"
                        aria-hidden="true"
                      >
                        open_in_new
                      </span>
                    </button>
                  </h3>
                {:else}
                  <h3 class="font-sans text-[16px] font-bold tracking-tight text-ink truncate">
                    {plan.planName}
                  </h3>
                {/if}
              {:else}
                <h3 class="font-sans text-[16px] font-bold tracking-tight text-ink truncate">
                  {plan.planName}
                </h3>
              {/if}

              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-ink-muted">
                <span>
                  Target <strong class="text-trail-emerald">{formatDuration(plan.targetTotalSec, { compact: true })}</strong>
                </span>
                <span>
                  {localeStore.t('Start', 'Mulai')} <strong class={!plan.flagOffTime ? 'text-summit-orange' : 'text-ink'}>{plan.flagOffTime || '—'}{!plan.flagOffTime ? localeStore.t(' (UNSET)', ' (BELUM DIATUR)') : ''}</strong>
                </span>
                {#if plan.distanceKm !== null}
                  <span>{formatMetric(plan.distanceKm, 1, ' km')}</span>
                {/if}
                {#if plan.elevationGainM !== null}
                  <span>{formatElevation(plan.elevationGainM, { signed: true })}</span>
                {/if}
                <span>{plan.waypoints.length} CPs</span>
                {#if plan.segmentOverrides.length > 0}
                  <span>{plan.segmentOverrides.length} {localeStore.t('overrides', 'penyesuaian')}</span>
                {/if}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              {#if onOpenRaceDay}
                <button
                  type="button"
                  onclick={() => onOpenRaceDay(plan.id)}
                  class="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-600/40 bg-[#060E20] px-2.5 font-mono text-xs font-semibold text-emerald-300 hover:bg-slate-900 transition-colors duration-100"
                  title={localeStore.t('Launch directly in Offline Race-Day Mode', 'Buka langsung di Mode Hari H Offline')}
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">timer</span>
                  <span>{localeStore.t('Race Day', 'Hari H')}</span>
                </button>
              {/if}

              <button
                type="button"
                onclick={() => onResumeSavedPlan(plan)}
                class="inline-flex h-8 items-center gap-1 rounded-md bg-trail-emerald px-3 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">play_arrow</span>
                <span>{localeStore.t('Open in Studio', 'Buka di Studio')}</span>
              </button>

              <button
                type="button"
                onclick={() => void copySavedPlanLink(plan)}
                class="inline-flex h-8 items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 font-sans text-xs font-medium text-ink hover:border-ink/40 transition-colors duration-100"
                title={localeStore.t('Copy editable #plan= link', 'Salin tautan #plan= yang dapat diedit')}
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                  {copiedPlanId === plan.id ? 'check' : 'link'}
                </span>
                <span>{copiedPlanId === plan.id ? localeStore.t('Copied', 'Tersalin') : localeStore.t('Copy Link', 'Salin Tautan')}</span>
              </button>

              <button
                type="button"
                onclick={() => {
                  savedPlansStore.remove(plan.id);
                  statusMessage = {
                    kind: 'ok',
                    text: localeStore.t(
                      `Removed saved plan "${plan.planName}".`,
                      `Rencana tersimpan "${plan.planName}" dihapus.`,
                    ),
                  };
                }}
                aria-label={localeStore.t(`Delete saved plan ${plan.planName}`, `Hapus rencana ${plan.planName}`)}
                title={localeStore.t('Delete saved plan', 'Hapus rencana tersimpan')}
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-status-danger hover:text-status-danger transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[16px] leading-none" aria-hidden="true">delete</span>
              </button>
            </div>
          </article>
        {/each}
      </div>
    {/if}

    <!-- Local Storage Info Footer -->
    <div class="rounded-md border border-outline-variant bg-sheet-alt px-4 py-3 font-sans text-xs text-ink-muted">
      <strong class="text-ink">{localeStore.t('100% private & local:', '100% privat & lokal:')}</strong>
      {localeStore.t(
        `Your ${seasonRaces.length} season ${seasonRaces.length === 1 ? 'race' : 'races'}, ${savedPlans.length} saved GPX ${savedPlans.length === 1 ? 'plan' : 'plans'}, and Readiness profile live in this browser's local storage. Use Share Season Link, Copy Link, or Backup (.trailarc.json) to move plans between phone and desktop.`,
        `${seasonRaces.length} lomba musim, ${savedPlans.length} rencana GPX tersimpan, dan profil Kesiapan Anda tersimpan lokal di browser ini. Gunakan Bagikan Tautan Musim, Salin Tautan, atau Cadangan (.trailarc.json) untuk memindahkan data antar perangkat.`,
      )}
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
