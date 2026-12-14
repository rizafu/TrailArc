<script lang="ts">
  import { onMount } from 'svelte';
  import type { RunnerProfile } from './lib/types/domain.ts';
  import type { RacePreloadPayload } from './lib/engine/index.ts';
  import RaceCalendar from './lib/components/calendar/RaceCalendar.svelte';
  import PaceStudio from './lib/components/PaceStudio.svelte';

  type NavTab = 'calendar' | 'studio' | 'season';

  const PROFILE_STORAGE_KEY = 'trailarc-runner-profile';

  let activeTab = $state<NavTab>('calendar');
  let isDark = $state(false);
  let runnerProfile = $state<RunnerProfile>({
    itraIndex: null,
    comfortEffortPerHr: null,
  });
  let preloadedRace = $state<RacePreloadPayload | null>(null);

  function toggleTheme() {
    isDark = !isDark;
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('trailarc-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }

  function updateRunnerProfile(next: RunnerProfile) {
    runnerProfile = next;
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function handlePlanRace(payload: RacePreloadPayload) {
    preloadedRace = payload;
    activeTab = 'studio';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onMount(() => {
    isDark = document.documentElement.classList.contains('dark');
    try {
      const savedProfile = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (savedProfile) {
        const parsed = JSON.parse(savedProfile) as Partial<RunnerProfile>;
        runnerProfile = {
          itraIndex: typeof parsed.itraIndex === 'number' ? parsed.itraIndex : null,
          comfortEffortPerHr:
            typeof parsed.comfortEffortPerHr === 'number' ? parsed.comfortEffortPerHr : null,
        };
      }
    } catch {
      // ignore invalid saved profile
    }
  });
</script>

<!-- Sticky 56px Top Navigation Bar (DESIGN.md Section 4) -->
<header
  class="sticky top-0 z-30 h-14 border-b border-outline-variant bg-surface-container-lowest"
>
  <div class="mx-auto flex h-full max-w-[1440px] items-center justify-between px-4 md:px-page-margin">
    <div class="flex items-center gap-gutter-sm">
      <span class="material-symbols-outlined text-[22px] text-primary" aria-hidden="true">
        terrain
      </span>
      <div class="flex items-baseline gap-gutter-sm">
        <span class="font-body text-title-md tracking-tight text-on-surface">TrailArc</span>
        <span class="hidden sm:inline font-body text-body-sm text-on-surface-variant">
          trailarc.run
        </span>
      </div>
    </div>

    <nav class="flex h-full items-center gap-gutter-xs sm:gap-gutter-sm" aria-label="Primary">
      {#each [
        { id: 'calendar', label: 'Race Calendar', icon: 'calendar_month' },
        { id: 'studio', label: 'GPX Pace Studio', icon: 'route' },
        { id: 'season', label: 'Season Arc', icon: 'timeline' },
      ] as tab (tab.id)}
        <button
          type="button"
          onclick={() => (activeTab = tab.id as NavTab)}
          class="relative flex h-full items-center gap-1.5 px-2.5 sm:px-3 text-label-lg transition-colors duration-state-change {activeTab === tab.id
            ? 'text-primary font-semibold'
            : 'text-on-surface-variant hover:text-on-surface'}"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">{tab.icon}</span>
          <span class="hidden sm:inline">{tab.label}</span>
          {#if activeTab === tab.id}
            <span class="absolute bottom-0 left-2 right-2 h-[2px] bg-primary"></span>
          {/if}
        </button>
      {/each}
    </nav>

    <div class="flex items-center gap-gutter-sm">
      <button
        type="button"
        onclick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        class="flex h-9 items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 text-label-md text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
          {isDark ? 'light_mode' : 'dark_mode'}
        </span>
        <span class="hidden md:inline">{isDark ? 'Light' : 'Dark'}</span>
      </button>
    </div>
  </div>
</header>

<main class="mx-auto max-w-[1440px] px-4 py-6 md:px-page-margin">
  {#if activeTab === 'calendar'}
    <RaceCalendar
      profile={runnerProfile}
      onUpdateProfile={updateRunnerProfile}
      onPlanRace={handlePlanRace}
    />
  {:else if activeTab === 'studio'}
    <PaceStudio
      {isDark}
      {preloadedRace}
      onClearPreload={() => (preloadedRace = null)}
    />
  {:else}
    <section
      class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-6"
    >
      <div class="flex items-center gap-2 text-primary">
        <span class="material-symbols-outlined text-[20px]">construction</span>
        <span class="text-label-sm uppercase tracking-wider">Milestone 4</span>
      </div>
      <h1 class="mt-2 text-headline-lg text-on-surface">
        12-Month Season Arc &amp; Race-Day Exports
      </h1>
      <p class="mt-2 max-w-2xl text-body-md text-on-surface-variant">
        Scheduled for Milestone 4: 12-month A/B/C race timeline, recovery spacing, portable .trailarc.json save/import, lz-string crew share links, Lock-Screen PNG card, and Print/CSV/GPX exports.
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onclick={() => (activeTab = 'calendar')}
          class="inline-flex items-center gap-2 rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[18px]">calendar_month</span>
          Browse Race Calendar
        </button>
        <button
          type="button"
          onclick={() => (activeTab = 'studio')}
          class="inline-flex items-center gap-2 rounded border border-outline-variant px-4 py-2 text-label-lg text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
        >
          <span class="material-symbols-outlined text-[18px]">route</span>
          Open GPX Pace Studio
        </button>
      </div>
    </section>
  {/if}
</main>
