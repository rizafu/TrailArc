<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    PacePlan,
    SeasonRace,
    TrailArcBackup,
  } from './lib/types/domain.ts';
  import {
    decodeCrewShareHash,
    type CrewSharePayload,
    type RacePreloadPayload,
  } from './lib/engine/index.ts';
  import { runnerProfileStore } from './lib/stores/runnerProfile.svelte.ts';
  import { supportPromptStore } from './lib/stores/supportPromptStore.svelte.ts';
  import { pwaStore } from './lib/stores/pwaStore.svelte.ts';
  import RaceCalendar from './lib/components/calendar/RaceCalendar.svelte';
  import PaceStudio from './lib/components/PaceStudio.svelte';
  import SeasonArc from './lib/components/season/SeasonArc.svelte';
  import CrewShareView from './lib/components/exports/CrewShareView.svelte';
  import SupportModal from './lib/components/support/SupportModal.svelte';
  import PostExportSupportToast from './lib/components/support/PostExportSupportToast.svelte';

  type NavTab = 'calendar' | 'studio' | 'season';

  const SEASON_STORAGE_KEY = 'trailarc-season-races';

  let activeTab = $state<NavTab>('calendar');
  let isDark = $state(false);
  let seasonRaces = $state<SeasonRace[]>([]);
  let activePlanSnapshot = $state<PacePlan | null>(null);
  let preloadedRace = $state<RacePreloadPayload | null>(null);
  let sharedCrewPlan = $state<CrewSharePayload | null>(null);
  let exportRequestSeq = $state(0);

  function openPrintStudio() {
    activeTab = 'studio';
    exportRequestSeq += 1;
  }

  function toggleTheme() {
    isDark = !isDark;
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('trailarc-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }

  function updateSeasonRaces(next: SeasonRace[]) {
    seasonRaces = next;
    try {
      localStorage.setItem(SEASON_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function toggleSeasonRace(raceId: string, categoryId: string) {
    const exists = seasonRaces.some(
      (sr) => sr.raceId === raceId && sr.categoryId === categoryId,
    );
    if (exists) {
      updateSeasonRaces(
        seasonRaces.filter((sr) => !(sr.raceId === raceId && sr.categoryId === categoryId)),
      );
    } else {
      updateSeasonRaces([...seasonRaces, { raceId, categoryId, priority: 'A' }]);
    }
  }

  function handleImportBackup(backup: TrailArcBackup) {
    runnerProfileStore.importFromBackup(backup.runnerProfile);
    updateSeasonRaces(backup.seasonRaces);
    if (backup.activePlan) {
      activePlanSnapshot = backup.activePlan;
    }
  }

  function handlePlanRace(payload: RacePreloadPayload) {
    preloadedRace = payload;
    activeTab = 'studio';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function dismissCrewView() {
    sharedCrewPlan = null;
    if (window.location.hash.startsWith('#crew=')) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  function handleLocationHash() {
    const hash = window.location.hash;
    if (hash === '#calendar' || hash === '#studio' || hash === '#season') {
      activeTab = hash.slice(1) as NavTab;
      return;
    }
    const decoded = decodeCrewShareHash(hash);
    if (decoded) {
      sharedCrewPlan = decoded;
    }
  }

  onMount(() => {
    isDark = document.documentElement.classList.contains('dark');
    handleLocationHash();
    window.addEventListener('hashchange', handleLocationHash);
    const cleanupPwa = pwaStore.init();

    try {
      const savedSeason = localStorage.getItem(SEASON_STORAGE_KEY);
      if (savedSeason) {
        const parsed = JSON.parse(savedSeason) as SeasonRace[];
        if (Array.isArray(parsed)) {
          seasonRaces = parsed;
        }
      }
    } catch {
      // ignore invalid saved state
    }

    return () => {
      window.removeEventListener('hashchange', handleLocationHash);
      cleanupPwa();
    };
  });
</script>

<!-- Sticky 56px Top Navigation Bar (DESIGN.md Section 4) -->
<header
  class="ta-no-print sticky top-0 z-30 h-14 border-b border-outline-variant bg-surface-container-lowest"
>
  <div class="mx-auto flex h-full max-w-[1440px] items-center justify-between px-4 md:px-page-margin">
    <button
      type="button"
      onclick={() => (activeTab = 'calendar')}
      class="flex items-center gap-gutter-sm text-left"
    >
      <img
        src="./brand/trailarc-logo.png"
        alt="TrailArc logo"
        width="32"
        height="32"
        class="h-8 w-8 shrink-0 rounded-full"
      />
      <div class="flex items-baseline gap-gutter-sm">
        <span class="font-body text-title-md tracking-tight text-on-surface">TrailArc</span>
        <span class="hidden sm:inline font-body text-body-sm text-on-surface-variant">
          trailarc.run
        </span>
      </div>
    </button>

    <nav class="hidden md:flex h-full items-center gap-gutter-sm" aria-label="Primary">
      {#each [
        { id: 'calendar', label: 'Race Calendar', icon: 'calendar_month', count: null },
        { id: 'studio', label: 'GPX Pace Studio', icon: 'route', count: null },
        {
          id: 'season',
          label: 'Season Arc',
          icon: 'timeline',
          count: seasonRaces.length > 0 ? seasonRaces.length : null,
        },
      ] as tab (tab.id)}
        <button
          type="button"
          onclick={() => (activeTab = tab.id as NavTab)}
          class="relative flex h-full items-center gap-1.5 px-3 text-label-lg transition-colors duration-state-change {activeTab === tab.id
            ? 'text-primary font-semibold'
            : 'text-on-surface-variant hover:text-on-surface'}"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">{tab.icon}</span>
          <span>{tab.label}</span>
          {#if tab.count !== null}
            <span
              class="rounded-sm bg-secondary-container px-1.5 py-0.5 telemetry text-[11px] font-bold text-secondary-on-container"
            >
              {tab.count}
            </span>
          {/if}
          {#if activeTab === tab.id}
            <span class="absolute bottom-0 left-2 right-2 h-[2px] bg-primary"></span>
          {/if}
        </button>
      {/each}
    </nav>

    <div class="flex items-center gap-gutter-sm">
      {#if pwaStore.canInstall}
        <button
          type="button"
          onclick={() => pwaStore.promptInstall()}
          class="flex h-9 items-center gap-1.5 rounded bg-primary px-3 text-label-md text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">install_mobile</span>
          <span class="hidden sm:inline">Install App</span>
          <span class="sm:hidden">Install</span>
        </button>
      {/if}

      <button
        type="button"
        onclick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        class="flex h-9 items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 text-label-md text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
          {isDark ? 'light_mode' : 'dark_mode'}
        </span>
        <span class="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
      </button>
    </div>
  </div>
</header>

<main class="mx-auto max-w-[1440px] px-4 pt-5 pb-24 md:px-page-margin md:py-6">
  {#if sharedCrewPlan}
    <CrewShareView payload={sharedCrewPlan} onDismiss={dismissCrewView} />
  {/if}

  {#if activeTab === 'calendar'}
    <RaceCalendar
      profile={runnerProfileStore.profile}
      {seasonRaces}
      onUpdateProfile={(next) => runnerProfileStore.setProfile(next)}
      onToggleSeasonRace={toggleSeasonRace}
      onPlanRace={handlePlanRace}
    />
  {:else if activeTab === 'studio'}
    <PaceStudio
      {isDark}
      {preloadedRace}
      openExportSignal={exportRequestSeq}
      onConsumeExportSignal={() => (exportRequestSeq = 0)}
      onClearPreload={() => (preloadedRace = null)}
      onSyncActivePlan={(plan) => (activePlanSnapshot = plan)}
    />
  {:else}
    <SeasonArc
      {seasonRaces}
      profile={runnerProfileStore.profile}
      backupProfile={runnerProfileStore.backupProfile}
      activePlan={activePlanSnapshot}
      onUpdateSeasonRaces={updateSeasonRaces}
      onImportBackup={handleImportBackup}
      onPlanRace={handlePlanRace}
    />
  {/if}
</main>

<footer class="mt-4 border-t border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low pb-20 md:mt-8 md:pb-0">
  <div
    class="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-5 text-body-sm text-on-surface-variant sm:flex-row sm:items-center sm:justify-between md:px-page-margin"
  >
    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span class="font-medium text-on-surface">TrailArc</span>
      <span aria-hidden="true">·</span>
      <span>100% Free &amp; Open-Source (MIT)</span>
      <span aria-hidden="true">·</span>
      <span>Maps: OpenTopoMap &amp; AWS Terrarium · Weather: Open-Meteo</span>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <a
        href="https://github.com/rizafu/TrailArc"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 text-label-md text-on-surface-variant hover:text-on-surface transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">code</span>
        <span>GitHub</span>
      </a>

      <button
        type="button"
        onclick={() => supportPromptStore.openModal()}
        class="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container px-3 py-1.5 text-label-md font-medium text-primary hover:border-primary hover:bg-secondary-container/40 transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
          volunteer_activism
        </span>
        <span>Support TrailArc</span>
      </button>
    </div>
  </div>
</footer>

<!-- Fixed 4-Tab Mobile Bottom Navigation Bar (< md) -->
<nav
  aria-label="Mobile navigation"
  class="ta-no-print md:hidden fixed bottom-0 inset-x-0 z-30 grid min-h-16 grid-cols-4 border-t border-outline-variant bg-surface-container-lowest/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
>
  <button
    type="button"
    onclick={() => (activeTab = 'calendar')}
    aria-current={activeTab === 'calendar' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-state-change {activeTab === 'calendar'
      ? 'text-primary font-semibold'
      : 'text-on-surface-variant'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">calendar_month</span>
    <span class="text-[11px] leading-tight">Calendar</span>
  </button>

  <button
    type="button"
    onclick={() => (activeTab = 'studio')}
    aria-current={activeTab === 'studio' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-state-change {activeTab === 'studio'
      ? 'text-primary font-semibold'
      : 'text-on-surface-variant'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">timeline</span>
    <span class="text-[11px] leading-tight">Studio</span>
  </button>

  <button
    type="button"
    onclick={() => (activeTab = 'season')}
    aria-current={activeTab === 'season' ? 'page' : undefined}
    class="relative flex flex-col items-center justify-center gap-0.5 transition-colors duration-state-change {activeTab === 'season'
      ? 'text-primary font-semibold'
      : 'text-on-surface-variant'}"
  >
    <span class="relative inline-flex">
      <span class="material-symbols-outlined text-[20px]" aria-hidden="true">event_note</span>
      {#if seasonRaces.length > 0}
        <span
          class="absolute -right-2.5 -top-1 rounded-full bg-primary px-1 telemetry text-[9px] font-bold text-primary-on"
        >
          {seasonRaces.length}
        </span>
      {/if}
    </span>
    <span class="text-[11px] leading-tight">Season</span>
  </button>

  <button
    type="button"
    onclick={openPrintStudio}
    class="flex flex-col items-center justify-center gap-0.5 text-on-surface-variant hover:text-primary transition-colors duration-state-change"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">print</span>
    <span class="text-[11px] leading-tight">Print</span>
  </button>
</nav>

<SupportModal
  open={supportPromptStore.modalOpen}
  onClose={() => supportPromptStore.closeModal()}
/>
<PostExportSupportToast />
