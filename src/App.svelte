<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    PacePlan,
    SavedPacePlan,
    SeasonRace,
    TrailArcBackup,
  } from './lib/types/domain.ts';
  import {
    buildSavedPlanId,
    decodeCrewShareHash,
    decodePlanShareHash,
    decodeSeasonShareHash,
    type CrewSharePayload,
    type EditablePlanSharePayload,
    type RacePreloadPayload,
    type SeasonSharePayload,
  } from './lib/engine/index.ts';
  import { runnerProfileStore } from './lib/stores/runnerProfile.svelte.ts';
  import { savedPlansStore } from './lib/stores/savedPlans.svelte.ts';
  import { supportPromptStore } from './lib/stores/supportPromptStore.svelte.ts';
  import { pwaStore } from './lib/stores/pwaStore.svelte.ts';
  import HomeLanding from './lib/components/HomeLanding.svelte';
  import RaceCalendar from './lib/components/calendar/RaceCalendar.svelte';
  import PaceStudio from './lib/components/PaceStudio.svelte';
  import SeasonArc from './lib/components/season/SeasonArc.svelte';
  import CrewShareView from './lib/components/exports/CrewShareView.svelte';
  import ReadinessModal from './lib/components/ReadinessModal.svelte';
  import SupportModal from './lib/components/support/SupportModal.svelte';
  import PostExportSupportToast from './lib/components/support/PostExportSupportToast.svelte';

  type NavTab = 'home' | 'calendar' | 'studio' | 'season';

  const SEASON_STORAGE_KEY = 'trailarc-season-races';

  let activeTab = $state<NavTab>('home');
  let isDark = $state(false);
  let seasonRaces = $state<SeasonRace[]>([]);
  let activePlanSnapshot = $state<PacePlan | null>(null);
  let preloadedRace = $state<RacePreloadPayload | null>(null);
  let restoredPlanShare = $state<EditablePlanSharePayload | null>(null);
  let resumeSavedPlan = $state<SavedPacePlan | null>(null);
  let sharedSeasonPayload = $state<SeasonSharePayload | null>(null);
  let sharedCrewPlan = $state<CrewSharePayload | null>(null);
  let exportRequestSeq = $state(0);
  let readinessModalOpen = $state(false);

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
    if (backup.savedPlans && backup.savedPlans.length > 0) {
      savedPlansStore.importMany(backup.savedPlans);
    }
    if (backup.activePlan) {
      activePlanSnapshot = backup.activePlan;
      const p = backup.activePlan;
      const flagOffMatch = p.startTimeISO?.match(/T(\d{2}:\d{2})/);
      const dateMatch = p.startTimeISO?.match(/^(\d{4}-\d{2}-\d{2})/);
      const planId = buildSavedPlanId({
        raceId: p.raceId,
        categoryId: p.categoryId,
        gpxFileName: null,
        planName: p.planName,
      });
      savedPlansStore.upsert({
        id: planId,
        source: p.raceId && p.categoryId ? 'hosted' : 'custom',
        raceId: p.raceId,
        categoryId: p.categoryId,
        planName: p.planName,
        gpxFileName: null,
        distanceKm: null,
        elevationGainM: null,
        raceDateISO: dateMatch ? dateMatch[1]! : null,
        flagOffTime: flagOffMatch ? flagOffMatch[1]! : '00:00',
        targetTotalSec: Math.round(p.targetTotalSec),
        fatigueDrift: p.fatigueDrift,
        altitudeAcclimatization:
          p.altitudeAcclimatization ?? runnerProfileStore.altitudeAcclimatization,
        nutritionTargets: p.nutritionTargets,
        waypoints: p.waypoints,
        segmentOverrides: p.segmentOverrides,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  function handlePlanRace(payload: RacePreloadPayload) {
    preloadedRace = payload;
    restoredPlanShare = null;
    resumeSavedPlan = null;
    activeTab = 'studio';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleResumeSavedPlan(plan: SavedPacePlan) {
    preloadedRace = null;
    restoredPlanShare = null;
    resumeSavedPlan = plan;
    activeTab = 'studio';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function dismissCrewView() {
    sharedCrewPlan = null;
    if (window.location.hash.startsWith('#crew=')) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  function dismissSharedSeason() {
    sharedSeasonPayload = null;
    if (window.location.hash.startsWith('#season=')) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  function openCrewPlanInStudio(payload: CrewSharePayload) {
    if (!payload.raceId || !payload.categoryId) return;
    const flagOffMatch = payload.startTimeISO.match(/T(\d{2}:\d{2})/);
    const dateMatch = payload.startTimeISO.match(/^(\d{4}-\d{2}-\d{2})/);
    restoredPlanShare = {
      v: 1,
      raceId: payload.raceId,
      categoryId: payload.categoryId,
      planName: payload.planName,
      raceDateISO: dateMatch ? dateMatch[1]! : null,
      flagOffTime: flagOffMatch ? flagOffMatch[1]! : '00:00',
      targetTotalSec: payload.targetTotalSec,
      fatigueDrift: 0.08,
      altitudeAcclimatization: runnerProfileStore.altitudeAcclimatization,
      nutritionTargets: payload.nutritionTargets,
      waypoints: payload.legs.map((leg, idx) => ({
        id: `crew-wp-${idx + 1}`,
        name: leg.name,
        km: leg.km,
        type: idx === payload.legs.length - 1 ? 'checkpoint' : 'aid',
        restSec: leg.restSec,
        cotMin: leg.cotSec !== null ? Math.round(leg.cotSec / 60) : null,
        note: leg.note,
      })),
      segmentOverrides: [],
    };
    dismissCrewView();
    activeTab = 'studio';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleLocationHash() {
    const hash = window.location.hash;
    if (hash === '#home' || hash === '#calendar' || hash === '#studio' || hash === '#season') {
      activeTab = hash.slice(1) as NavTab;
      return;
    }
    const decodedSeason = decodeSeasonShareHash(hash);
    if (decodedSeason) {
      sharedCrewPlan = null;
      sharedSeasonPayload = decodedSeason;
      activeTab = 'season';
      return;
    }
    const decodedPlan = decodePlanShareHash(hash);
    if (decodedPlan) {
      sharedCrewPlan = null;
      preloadedRace = null;
      resumeSavedPlan = null;
      restoredPlanShare = decodedPlan;
      activeTab = 'studio';
      return;
    }
    const decodedCrew = decodeCrewShareHash(hash);
    if (decodedCrew) {
      sharedCrewPlan = decodedCrew;
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.has('race')) {
      activeTab = 'calendar';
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

<!-- Sticky Top Navbar — Cartographic Field Guide (always visible across all tabs) -->
<header class="ta-no-print sticky top-0 z-30 h-14 border-b border-ink bg-sheet-alt">
  <div class="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-4 md:px-6">
    <button
      type="button"
      onclick={() => (activeTab = 'home')}
      class="flex items-center gap-2.5 text-left"
    >
      <img
        src="./brand/trailarc-logo.png"
        alt="TrailArc logo"
        width="32"
        height="32"
        class="h-8 w-8 shrink-0 rounded-full dark:bg-[#F5F3EE] dark:p-0.5"
      />
      <span class="font-display text-[23px] font-extrabold tracking-tight text-ink whitespace-nowrap">
        TrailArc
      </span>
    </button>

    <nav class="hidden md:flex h-full items-center gap-0.5 lg:gap-1" aria-label="Primary">
      {#each [
        { id: 'home', label: 'HOME', count: null },
        { id: 'calendar', label: 'CALENDAR', count: null },
        { id: 'studio', label: 'PACE STUDIO', count: null },
        {
          id: 'season',
          label: 'SEASON ARC',
          count: seasonRaces.length > 0 ? seasonRaces.length : null,
        },
      ] as tab (tab.id)}
        <button
          type="button"
          onclick={() => (activeTab = tab.id as NavTab)}
          class="relative flex h-full items-center gap-1.5 whitespace-nowrap px-2.5 lg:px-3.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {activeTab === tab.id
            ? 'text-ink border-b-2 border-ink'
            : 'text-ink-muted hover:text-ink border-b-2 border-transparent'}"
        >
          <span>{tab.label}</span>
          {#if tab.count !== null}
            <span
              class="rounded-[2px] border border-ink bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink"
            >
              {tab.count}
            </span>
          {/if}
        </button>
      {/each}
    </nav>

    <div class="flex shrink-0 items-center gap-2">
      {#if pwaStore.canInstall}
        <button
          type="button"
          onclick={() => pwaStore.promptInstall()}
          class="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[2px] bg-trail-emerald px-2.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">install_mobile</span>
          <span class="hidden sm:inline">Install</span>
        </button>
      {/if}

      <button
        type="button"
        onclick={() => (readinessModalOpen = true)}
        class="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2.5 font-sans text-xs font-semibold uppercase tracking-wider transition-colors duration-100 {runnerProfileStore.profile
          ? 'border-trail-emerald bg-status-safe-bg text-trail-emerald hover:bg-trail-emerald hover:text-white'
          : 'border-ink bg-sheet text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950'}"
      >
        {#if runnerProfileStore.profile}
          <span class="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true"></span>
          <span class="font-mono tabular-nums">PI {runnerProfileStore.profile.itraIndex}</span>
          <span aria-hidden="true">·</span>
          <span>EDIT</span>
        {:else}
          <span>REALITY CHECK</span>
        {/if}
      </button>

      <button
        type="button"
        onclick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        class="inline-flex h-8 w-8 items-center justify-center rounded-[2px] border border-ink/40 bg-sheet text-ink hover:border-ink transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[17px]" aria-hidden="true">
          {isDark ? 'light_mode' : 'dark_mode'}
        </span>
      </button>
    </div>
  </div>
</header>

<main
  class="{sharedCrewPlan ? 'ta-no-print ' : ''}{activeTab === 'studio'
    ? 'w-full p-0 pb-24 md:pb-0 lg:mx-auto lg:max-w-[1440px]'
    : 'mx-auto max-w-[1440px] px-4 pt-3 pb-24 md:px-6 md:py-6'}"
>
  {#if activeTab === 'home'}
    <div class="ta-no-print">
      <HomeLanding
        profile={runnerProfileStore.profile}
        {seasonRaces}
        onNavigate={(tab) => {
          activeTab = tab;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenReadiness={() => (readinessModalOpen = true)}
        onToggleSeasonRace={toggleSeasonRace}
        onPlanRace={handlePlanRace}
        onResumeSavedPlan={handleResumeSavedPlan}
      />
    </div>
  {:else if activeTab === 'calendar'}
    <div class="ta-no-print">
      <RaceCalendar
        profile={runnerProfileStore.profile}
        {seasonRaces}
        onOpenReadiness={() => (readinessModalOpen = true)}
        onToggleSeasonRace={toggleSeasonRace}
        onPlanRace={handlePlanRace}
      />
    </div>
  {:else if activeTab === 'studio'}
    <PaceStudio
      {isDark}
      {preloadedRace}
      {restoredPlanShare}
      {resumeSavedPlan}
      profile={runnerProfileStore.profile}
      openExportSignal={exportRequestSeq}
      globalModalOpen={readinessModalOpen || supportPromptStore.modalOpen || Boolean(sharedCrewPlan)}
      onBackToCalendar={() => (activeTab = 'calendar')}
      onConsumeExportSignal={() => (exportRequestSeq = 0)}
      onConsumeRestoredPlan={() => {
        restoredPlanShare = null;
        if (window.location.hash.startsWith('#plan=')) {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }}
      onConsumeResumeSavedPlan={() => (resumeSavedPlan = null)}
      onClearPreload={() => (preloadedRace = null)}
      onSyncActivePlan={(plan) => (activePlanSnapshot = plan)}
    />
  {:else}
    <div class="ta-no-print">
      <SeasonArc
        {seasonRaces}
        profile={runnerProfileStore.profile}
        backupProfile={runnerProfileStore.backupProfile}
        activePlan={activePlanSnapshot}
        {sharedSeasonPayload}
        onOpenReadiness={() => (readinessModalOpen = true)}
        onToggleSeasonRace={toggleSeasonRace}
        onUpdateSeasonRaces={updateSeasonRaces}
        onImportBackup={handleImportBackup}
        onPlanRace={handlePlanRace}
        onResumeSavedPlan={handleResumeSavedPlan}
        onOpenStudio={() => (activeTab = 'studio')}
        onDismissSharedSeason={dismissSharedSeason}
      />
    </div>
  {/if}
</main>

<footer
  class="ta-no-print border-t border-ink bg-sheet-alt pb-20 text-xs font-sans text-ink-muted md:pb-0 {activeTab === 'studio'
    ? 'hidden lg:block'
    : 'mt-6'}"
>
  <div
    class="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6"
  >
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span class="font-mono font-medium text-ink">trailarc.run</span>
      <span aria-hidden="true">·</span>
      <span>MIT Open Source</span>
      <span aria-hidden="true">·</span>
      <span>Free &amp; ad-free</span>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onclick={() => supportPromptStore.openModal()}
        class="inline-flex items-center gap-1.5 rounded-[2px] border border-ink bg-sheet px-2.5 py-1 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
          volunteer_activism
        </span>
        <span>Support TrailArc</span>
      </button>

      <a
        href="https://github.com/rizafu/TrailArc"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted hover:text-ink transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">code</span>
        <span>GitHub</span>
      </a>
    </div>
  </div>
</footer>

<!-- Fixed 4-Tab Mobile Bottom Navigation Bar (< md, always visible including Pace Studio) -->
<nav
  aria-label="Mobile navigation"
  class="ta-no-print md:hidden fixed bottom-0 inset-x-0 z-30 grid min-h-16 grid-cols-4 border-t border-ink bg-sheet-alt/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
>
  <button
    type="button"
    onclick={() => (activeTab = 'home')}
    aria-current={activeTab === 'home' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'home'
      ? 'text-ink font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">home</span>
    <span class="text-[10px] font-semibold uppercase tracking-wider leading-tight">Home</span>
  </button>

  <button
    type="button"
    onclick={() => (activeTab = 'calendar')}
    aria-current={activeTab === 'calendar' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'calendar'
      ? 'text-ink font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">calendar_month</span>
    <span class="text-[10px] font-semibold uppercase tracking-wider leading-tight">Calendar</span>
  </button>

  <button
    type="button"
    onclick={() => (activeTab = 'studio')}
    aria-current={activeTab === 'studio' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'studio'
      ? 'text-ink font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">route</span>
    <span class="text-[10px] font-semibold uppercase tracking-wider leading-tight">Studio</span>
  </button>

  <button
    type="button"
    onclick={() => (activeTab = 'season')}
    aria-current={activeTab === 'season' ? 'page' : undefined}
    class="relative flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'season'
      ? 'text-ink font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="relative inline-flex">
      <span class="material-symbols-outlined text-[20px]" aria-hidden="true">explore</span>
      {#if seasonRaces.length > 0}
        <span
          class="absolute -right-2.5 -top-1 rounded-full bg-summit-orange px-1 font-mono text-[9px] font-semibold tabular-nums text-white"
        >
          {seasonRaces.length}
        </span>
      {/if}
    </span>
    <span class="text-[10px] font-semibold uppercase tracking-wider leading-tight">Season</span>
  </button>
</nav>

{#if sharedCrewPlan}
  <CrewShareView
    payload={sharedCrewPlan}
    onDismiss={dismissCrewView}
    onOpenInStudio={sharedCrewPlan.raceId && sharedCrewPlan.categoryId
      ? () => openCrewPlanInStudio(sharedCrewPlan!)
      : undefined}
  />
{/if}

<ReadinessModal
  open={readinessModalOpen}
  initialProfile={runnerProfileStore.profile}
  onSave={(next) => {
    runnerProfileStore.setProfile(next);
    readinessModalOpen = false;
  }}
  onClear={() => {
    runnerProfileStore.setProfile(null);
    readinessModalOpen = false;
  }}
  onClose={() => (readinessModalOpen = false)}
/>

<SupportModal
  open={supportPromptStore.modalOpen}
  onClose={() => supportPromptStore.closeModal()}
/>
<PostExportSupportToast />
