<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    PacePlan,
    Race,
    SavedPacePlan,
    SeasonRace,
    TrailArcBackup,
  } from './lib/types/domain.ts';
  import {
    buildSavedPlanId,
    decodeCrewShareHash,
    decodePlanShareHash,
    decodeSeasonShareHash,
    RACE_DAY_ACTIVE_EVENT,
    readActiveRaceDaySession,
    seedTargetSecondsForCategory,
    type CrewSharePayload,
    type EditablePlanSharePayload,
    type RaceDayActiveSession,
    type RacePreloadPayload,
    type SeasonSharePayload,
  } from './lib/engine/index.ts';
  import { buildRouteUrl, parseRoute, type AppRoute, type NavTab } from './lib/router.ts';
  import { runnerProfileStore } from './lib/stores/runnerProfile.svelte.ts';
  import { savedPlansStore } from './lib/stores/savedPlans.svelte.ts';
  import { supportPromptStore } from './lib/stores/supportPromptStore.svelte.ts';
  import { pwaStore } from './lib/stores/pwaStore.svelte.ts';
  import { localeStore } from './lib/stores/locale.svelte.ts';
  import HomeLanding from './lib/components/HomeLanding.svelte';
  import RaceCalendar from './lib/components/calendar/RaceCalendar.svelte';
  import PaceStudio from './lib/components/PaceStudio.svelte';
  import SeasonArc from './lib/components/season/SeasonArc.svelte';
  import CrewShareView from './lib/components/exports/CrewShareView.svelte';
  import ReadinessModal from './lib/components/ReadinessModal.svelte';
  import SupportModal from './lib/components/support/SupportModal.svelte';
  import PostExportSupportToast from './lib/components/support/PostExportSupportToast.svelte';
  import AboutModal from './lib/components/AboutModal.svelte';
  import PwaInstallPrompt from './lib/components/PwaInstallPrompt.svelte';
  import RouteCompareView from './lib/components/RouteCompareView.svelte';
  import RaceDebriefView from './lib/components/RaceDebriefView.svelte';
  import RaceDayPage from './lib/components/RaceDayPage.svelte';

  const SEASON_STORAGE_KEY = 'trailarc-season-races';

  let activeRoute = $state<AppRoute>({ tab: 'home' });
  const activeTab = $derived<NavTab>(activeRoute.tab);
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
  let aboutModalOpen = $state(false);
  let activeRaceSession = $state<RaceDayActiveSession | null>(null);
  let activeRaceNowMs = $state(Date.now());

  let cachedCatalogRaces: Race[] | null = null;
  let studioResolveSeq = 0;

  async function loadCatalogRacesOnce(): Promise<Race[]> {
    if (cachedCatalogRaces) return cachedCatalogRaces;
    const res = await fetch('/data/races.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Race[];
    cachedCatalogRaces = Array.isArray(data) ? data : [];
    return cachedCatalogRaces;
  }

  async function resolveStudioDeepLink(raceId: string, categoryId: string | null) {
    if (
      preloadedRace &&
      preloadedRace.race.id === raceId &&
      (!categoryId || preloadedRace.category.id === categoryId)
    ) {
      return;
    }
    const seq = ++studioResolveSeq;
    try {
      const races = await loadCatalogRacesOnce();
      if (seq !== studioResolveSeq) return;
      const matchedRace = races.find((r) => r.id === raceId);
      if (!matchedRace) return;
      const matchedCat =
        (categoryId ? matchedRace.categories.find((c) => c.id === categoryId) : undefined) ??
        matchedRace.categories[0];
      if (!matchedCat) return;
      preloadedRace = {
        race: matchedRace,
        category: matchedCat,
        seededTargetSec: seedTargetSecondsForCategory(matchedCat, runnerProfileStore.profile),
      };
    } catch {
      // Non-fatal: PaceStudio stays usable with course picker
    }
  }

  function navigate(
    next: AppRoute,
    options?: { replace?: boolean; preserveSearch?: boolean; preserveHash?: boolean },
  ) {
    activeRoute = next;
    if (typeof window !== 'undefined') {
      const search = options?.preserveSearch ? window.location.search : '';
      const hash = options?.preserveHash ? window.location.hash : '';
      const nextUrl = buildRouteUrl(next, { search, hash });
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextUrl !== currentUrl) {
        if (options?.replace) {
          window.history.replaceState({}, '', nextUrl);
        } else {
          window.history.pushState({}, '', nextUrl);
        }
      }
    }
    if (next.tab === 'studio' && next.raceId) {
      void resolveStudioDeepLink(next.raceId, next.categoryId);
    }
  }

  function navigateTab(tab: NavTab) {
    if (tab === 'home') {
      navigate({ tab: 'home' });
    } else if (tab === 'calendar') {
      navigate({ tab: 'calendar', raceId: null, categoryId: null });
    } else if (tab === 'compare') {
      navigate({ tab: 'compare', aKey: null, bKey: null });
    } else if (tab === 'debrief') {
      navigate({ tab: 'debrief', planId: null });
    } else if (tab === 'race-day') {
      navigate({ tab: 'race-day', planId: null });
    } else if (tab === 'studio') {
      navigate(
        preloadedRace
          ? { tab: 'studio', raceId: preloadedRace.race.id, categoryId: preloadedRace.category.id }
          : { tab: 'studio', raceId: null, categoryId: null },
      );
    } else {
      navigate({ tab: 'season' });
    }
  }

  function handleCompareRaces(aKey: string, bKey?: string) {
    navigate({ tab: 'compare', aKey, bKey: bKey ?? null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleNavClick(e: MouseEvent, tab: NavTab) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigateTab(tab);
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
    pwaStore.requestPersistentStorage();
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
    navigate({ tab: 'studio', raceId: payload.race.id, categoryId: payload.category.id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSyncRaceRoute(raceId: string | null, categoryId: string | null) {
    const replace = activeRoute.tab === 'calendar' && Boolean(activeRoute.raceId) && Boolean(raceId);
    navigate({ tab: 'calendar', raceId, categoryId }, { replace, preserveSearch: true });
  }

  function handleResumeSavedPlan(plan: SavedPacePlan) {
    preloadedRace = null;
    restoredPlanShare = null;
    resumeSavedPlan = plan;
    navigate(
      plan.raceId
        ? { tab: 'studio', raceId: plan.raceId, categoryId: plan.categoryId }
        : { tab: 'studio', raceId: null, categoryId: null },
    );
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
    navigate({ tab: 'studio', raceId: payload.raceId, categoryId: payload.categoryId });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function syncFromBrowserLocation() {
    const { pathname, search, hash } = window.location;
    let parsed = parseRoute(pathname, search, hash);

    // Normalize legacy #home / #calendar / #studio / #season hashes into clean paths
    if (hash === '#home' || hash === '#calendar' || hash === '#studio' || hash === '#season') {
      window.history.replaceState({}, '', buildRouteUrl(parsed, { search }));
    }

    const decodedSeason = decodeSeasonShareHash(hash);
    if (decodedSeason) {
      sharedCrewPlan = null;
      sharedSeasonPayload = decodedSeason;
      activeRoute = { tab: 'season' };
      return;
    }

    const decodedPlan = decodePlanShareHash(hash);
    if (decodedPlan) {
      sharedCrewPlan = null;
      preloadedRace = null;
      resumeSavedPlan = null;
      restoredPlanShare = decodedPlan;
      activeRoute = {
        tab: 'studio',
        raceId: decodedPlan.raceId ?? (parsed.tab === 'studio' ? parsed.raceId : null),
        categoryId: decodedPlan.categoryId ?? (parsed.tab === 'studio' ? parsed.categoryId : null),
      };
      return;
    }

    const decodedCrew = decodeCrewShareHash(hash);
    if (decodedCrew) {
      sharedCrewPlan = decodedCrew;
    }

    activeRoute = parsed;

    if (parsed.tab === 'studio' && parsed.raceId) {
      void resolveStudioDeepLink(parsed.raceId, parsed.categoryId);
    }
  }

  $effect(() => {
    if (typeof document === 'undefined') return;
    if (activeRoute.tab === 'studio') {
      document.title = preloadedRace
        ? `${preloadedRace.race.name} (${preloadedRace.category.label}) — Pace Studio · TrailArc`
        : 'Pace Studio · TrailArc';
    } else if (activeRoute.tab === 'calendar') {
      document.title = 'Trail Race Calendar · TrailArc';
    } else if (activeRoute.tab === 'compare') {
      document.title = 'Compare Races & GPX · TrailArc';
    } else if (activeRoute.tab === 'debrief') {
      document.title = 'Post-Race Debrief · TrailArc';
    } else if (activeRoute.tab === 'race-day') {
      document.title = 'Race-Day Mode · TrailArc';
    } else if (activeRoute.tab === 'season') {
      document.title = 'Season Arc · TrailArc';
    } else {
      document.title = 'TrailArc — Ultramarathon & Trail Race Planner';
    }
  });

  function formatActiveRaceHms(startedAtMs: number, now: number): string {
    const safe = Math.max(0, Math.floor((now - startedAtMs) / 1000));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  onMount(() => {
    isDark = document.documentElement.classList.contains('dark');
    syncFromBrowserLocation();
    window.addEventListener('popstate', syncFromBrowserLocation);
    window.addEventListener('hashchange', syncFromBrowserLocation);
    const cleanupPwa = pwaStore.init();

    const syncActiveRace = () => {
      activeRaceSession = readActiveRaceDaySession();
    };
    syncActiveRace();
    window.addEventListener(RACE_DAY_ACTIVE_EVENT, syncActiveRace);
    window.addEventListener('storage', syncActiveRace);
    const activeRaceTimer = setInterval(() => {
      if (activeRaceSession) activeRaceNowMs = Date.now();
    }, 1000);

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
      clearInterval(activeRaceTimer);
      window.removeEventListener(RACE_DAY_ACTIVE_EVENT, syncActiveRace);
      window.removeEventListener('storage', syncActiveRace);
      window.removeEventListener('popstate', syncFromBrowserLocation);
      window.removeEventListener('hashchange', syncFromBrowserLocation);
      cleanupPwa();
    };
  });
</script>

<!-- Sticky Top Navbar — Clean Athletic Telemetry (always visible across all tabs) -->
<header class="ta-no-print sticky top-0 z-30 h-14 shrink-0 border-b border-outline-variant bg-sheet">
  <div class="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-4 md:px-6">
    <a
      href="/"
      onclick={(e) => handleNavClick(e, 'home')}
      class="flex items-center gap-2.5 text-left"
    >
      <img
        src="/brand/trailarc-logo.png"
        alt="TrailArc logo"
        width="30"
        height="30"
        class="h-7 w-7 shrink-0 rounded-full dark:bg-[#F5F3EE] dark:p-0.5"
      />
      <span class="font-sans text-[18px] font-bold tracking-tight text-ink whitespace-nowrap">
        TrailArc
      </span>
    </a>

    <nav class="hidden md:flex h-full items-center gap-1 lg:gap-2" aria-label="Primary">
      {#each [
        { id: 'home' as const, href: '/', label: localeStore.t('Home', 'Beranda'), count: null },
        { id: 'calendar' as const, href: '/calendar', label: localeStore.t('Calendar', 'Kalender'), count: null },
        { id: 'studio' as const, href: '/studio', label: 'Pace Studio', count: null },
        { id: 'compare' as const, href: '/compare', label: localeStore.t('Compare', 'Bandingkan'), count: null },
        { id: 'debrief' as const, href: '/debrief', label: localeStore.t('Debrief', 'Bedah Hasil'), count: null },
        {
          id: 'season' as const,
          href: '/season',
          label: localeStore.t('Season Arc', 'Musim Lomba'),
          count: seasonRaces.length > 0 ? seasonRaces.length : null,
        },
      ] as tab (tab.id)}
        <a
          href={tab.href}
          onclick={(e) => handleNavClick(e, tab.id)}
          aria-current={activeTab === tab.id ? 'page' : undefined}
          class="relative flex h-full items-center gap-1.5 whitespace-nowrap px-3 font-sans text-[13px] font-medium transition-colors duration-100 {activeTab === tab.id
            ? 'text-ink font-semibold border-b-2 border-trail-emerald'
            : 'text-ink-muted hover:text-ink border-b-2 border-transparent'}"
        >
          <span>{tab.label}</span>
          {#if tab.count !== null}
            <span
              class="rounded-full bg-surface-container px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-muted"
            >
              {tab.count}
            </span>
          {/if}
        </a>
      {/each}
    </nav>

    <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {#if pwaStore.canInstall}
        <button
          type="button"
          onclick={() => pwaStore.promptInstall()}
          class="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md bg-trail-emerald px-2.5 font-sans text-xs font-medium text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">install_mobile</span>
          <span class="hidden sm:inline">{localeStore.t('Install', 'Pasang')}</span>
        </button>
      {/if}

      <button
        type="button"
        onclick={() => (readinessModalOpen = true)}
        class="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 sm:px-3 font-sans text-xs font-medium transition-colors duration-100 {runnerProfileStore.profile
          ? 'border-trail-emerald/35 bg-status-safe-bg text-trail-emerald hover:border-trail-emerald'
          : 'border-outline-variant bg-sheet-alt text-ink hover:border-ink/40'}"
      >
        {#if runnerProfileStore.profile}
          <span class="h-1.5 w-1.5 rounded-full bg-trail-emerald" aria-hidden="true"></span>
          <span class="font-mono font-semibold tabular-nums">PI {runnerProfileStore.profile.itraIndex}</span>
        {:else}
          <span>{localeStore.t('Readiness', 'Kesiapan')}</span>
        {/if}
      </button>

      <!-- EN / ID Language Toggle -->
      <div
        class="inline-flex h-8 items-center rounded-md border border-outline-variant bg-sheet-alt p-0.5"
        role="group"
        aria-label={localeStore.t('Language selector', 'Pilih bahasa')}
      >
        <button
          type="button"
          onclick={() => localeStore.setLocale('en')}
          aria-pressed={localeStore.lang === 'en'}
          class="h-full rounded px-1.5 font-mono text-[10.5px] font-semibold uppercase transition-colors duration-100 {localeStore.lang === 'en'
            ? 'bg-trail-emerald text-white'
            : 'text-ink-muted hover:text-ink'}"
        >
          EN
        </button>
        <button
          type="button"
          onclick={() => localeStore.setLocale('id')}
          aria-pressed={localeStore.lang === 'id'}
          class="h-full rounded px-1.5 font-mono text-[10.5px] font-semibold uppercase transition-colors duration-100 {localeStore.lang === 'id'
            ? 'bg-trail-emerald text-white'
            : 'text-ink-muted hover:text-ink'}"
        >
          ID
        </button>
      </div>

      <button
        type="button"
        onclick={toggleTheme}
        aria-label={isDark
          ? localeStore.t('Switch to light mode', 'Beralih ke mode terang')
          : localeStore.t('Switch to dark mode', 'Beralih ke mode gelap')}
        title={isDark
          ? localeStore.t('Switch to light mode', 'Beralih ke mode terang')
          : localeStore.t('Switch to dark mode', 'Beralih ke mode gelap')}
        class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[17px]" aria-hidden="true">
          {isDark ? 'light_mode' : 'dark_mode'}
        </span>
      </button>
    </div>
  </div>
</header>

<PwaInstallPrompt />

{#if activeRaceSession && activeTab !== 'race-day'}
  <div class="ta-no-print border-b border-emerald-500/40 bg-[#060E20] text-white">
    <div class="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-2 md:px-6">
      <div class="flex items-center gap-2 min-w-0">
        <span class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" aria-hidden="true"></span>
        <span class="truncate font-sans text-xs font-semibold text-white">
          {activeRaceSession.courseTitle}
        </span>
        <span class="shrink-0 font-mono text-xs font-bold tabular-nums text-emerald-300">
          {formatActiveRaceHms(activeRaceSession.startedAtMs, activeRaceNowMs)}
        </span>
      </div>
      <button
        type="button"
        onclick={() =>
          navigate({
            tab: 'race-day',
            planId: activeRaceSession?.planId ?? null,
          })}
        class="inline-flex h-7 shrink-0 items-center gap-1 rounded bg-emerald-600 px-2.5 font-mono text-[11px] font-bold text-white hover:bg-emerald-500"
      >
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">play_arrow</span>
        <span>{localeStore.t('Resume Race', 'Lanjutkan')}</span>
      </button>
    </div>
  </div>
{/if}

<main
  class="{sharedCrewPlan ? 'ta-no-print ' : ''}w-full flex-1 {activeTab === 'studio'
    ? 'p-0 pb-24 md:pb-0 lg:mx-auto lg:max-w-[1440px]'
    : 'mx-auto max-w-[1440px] px-4 pt-4 pb-24 md:px-6 md:py-6'}"
>
  {#if activeTab === 'home'}
    <div class="ta-no-print">
      <HomeLanding
        profile={runnerProfileStore.profile}
        {seasonRaces}
        onNavigate={(tab) => {
          navigateTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenReadiness={() => (readinessModalOpen = true)}
        onOpenAbout={() => (aboutModalOpen = true)}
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
        deepLinkRaceId={activeRoute.tab === 'calendar' ? activeRoute.raceId : null}
        deepLinkCategoryId={activeRoute.tab === 'calendar' ? activeRoute.categoryId : null}
        onOpenReadiness={() => (readinessModalOpen = true)}
        onToggleSeasonRace={toggleSeasonRace}
        onSyncRaceRoute={handleSyncRaceRoute}
        onCompareRaces={handleCompareRaces}
        onOpenCompare={() => navigateTab('compare')}
        onPlanRace={handlePlanRace}
      />
    </div>
  {:else if activeTab === 'compare'}
    <div class="ta-no-print">
      <RouteCompareView
        {isDark}
        initialAKey={activeRoute.tab === 'compare' ? activeRoute.aKey : null}
        initialBKey={activeRoute.tab === 'compare' ? activeRoute.bKey : null}
        profile={runnerProfileStore.profile}
        onSyncCompareRoute={(aKey, bKey) =>
          navigate({ tab: 'compare', aKey, bKey }, { replace: true })}
        onPlanRace={handlePlanRace}
      />
    </div>
  {:else if activeTab === 'debrief'}
    <div class="ta-no-print">
      <RaceDebriefView
        {isDark}
        initialPlanId={activeRoute.tab === 'debrief' ? activeRoute.planId : null}
        onSyncDebriefRoute={(planId) =>
          navigate({ tab: 'debrief', planId }, { replace: true })}
        onOpenStudio={() => navigateTab('studio')}
        onResumeSavedPlan={handleResumeSavedPlan}
      />
    </div>
  {:else if activeTab === 'race-day'}
    <div class="ta-no-print">
      <RaceDayPage
        initialPlanId={activeRoute.tab === 'race-day' ? activeRoute.planId : null}
        onOpenStudio={() => navigateTab('studio')}
        onOpenCalendar={() => navigateTab('calendar')}
        onOpenStudioRace={(raceId, categoryId) =>
          navigate({ tab: 'studio', raceId, categoryId })}
        onClearPlanParam={() => navigate({ tab: 'race-day', planId: null }, { replace: true })}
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
      globalModalOpen={readinessModalOpen || supportPromptStore.modalOpen || aboutModalOpen || Boolean(sharedCrewPlan)}
      onBackToCalendar={() => navigateTab('calendar')}
      onConsumeExportSignal={() => (exportRequestSeq = 0)}
      onConsumeRestoredPlan={() => {
        restoredPlanShare = null;
        if (window.location.hash.startsWith('#plan=')) {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }}
      onConsumeResumeSavedPlan={() => (resumeSavedPlan = null)}
      onClearPreload={() => {
        preloadedRace = null;
        navigate({ tab: 'studio', raceId: null, categoryId: null }, { replace: true });
      }}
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
        onOpenStudio={() => navigateTab('studio')}
        onOpenDebrief={(planId) => navigate({ tab: 'debrief', planId: planId ?? null })}
        onOpenRaceDay={(planId) => navigate({ tab: 'race-day', planId: planId ?? null })}
        onDismissSharedSeason={dismissSharedSeason}
      />
    </div>
  {/if}
</main>

<footer
  class="ta-no-print shrink-0 border-t border-outline-variant bg-sheet pb-20 text-xs font-sans text-ink-muted md:pb-0 {activeTab === 'studio'
    ? 'hidden lg:block'
    : 'mt-8'}"
>
  <div
    class="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6"
  >
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span class="font-mono font-medium text-ink">trailarc.run</span>
      <span aria-hidden="true">·</span>
      <span>MIT Open Source</span>
      <span aria-hidden="true">·</span>
      <span>{localeStore.t('Free & ad-free', 'Gratis & bebas iklan')}</span>
    </div>

    <div class="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onclick={() => (aboutModalOpen = true)}
        class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">info</span>
        <span>{localeStore.t('About', 'Tentang')}</span>
      </button>

      <button
        type="button"
        onclick={() => supportPromptStore.openModal()}
        class="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-medium text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
          volunteer_activism
        </span>
        <span>{localeStore.t('Support', 'Dukung')}</span>
      </button>

      <div class="flex items-center gap-1.5 border-l border-grid-line pl-2.5">
        <a
          href="https://instagram.com/trailarc"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="TrailArc Instagram (@trailarc)"
          title="Instagram @trailarc"
          class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
            <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
          </svg>
        </a>

        <a
          href="https://www.threads.net/@trailarc"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="TrailArc Threads (@trailarc)"
          title="Threads @trailarc"
          class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221Z" />
          </svg>
        </a>

        <a
          href="mailto:trailarcrun@gmail.com"
          aria-label="Email trailarcrun@gmail.com"
          title="trailarcrun@gmail.com"
          class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">mail</span>
        </a>

        <a
          href="https://github.com/rizafu"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Developer GitHub (@rizafu)"
          title="Developer GitHub (@rizafu)"
          class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
          </svg>
        </a>
      </div>
    </div>
  </div>
</footer>

<!-- Fixed 4-Tab Mobile Bottom Navigation Bar (< md, always visible including Pace Studio) -->
<nav
  aria-label="Mobile navigation"
  class="ta-no-print md:hidden fixed bottom-0 inset-x-0 z-30 grid min-h-16 grid-cols-4 border-t border-outline-variant bg-sheet/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
>
  <a
    href="/"
    onclick={(e) => handleNavClick(e, 'home')}
    aria-current={activeTab === 'home' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'home'
      ? 'text-trail-emerald font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">home</span>
    <span class="text-[10px] font-medium leading-tight">{localeStore.t('Home', 'Beranda')}</span>
  </a>

  <a
    href="/calendar"
    onclick={(e) => handleNavClick(e, 'calendar')}
    aria-current={activeTab === 'calendar' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'calendar'
      ? 'text-trail-emerald font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">calendar_month</span>
    <span class="text-[10px] font-medium leading-tight">{localeStore.t('Calendar', 'Kalender')}</span>
  </a>

  <a
    href="/studio"
    onclick={(e) => handleNavClick(e, 'studio')}
    aria-current={activeTab === 'studio' ? 'page' : undefined}
    class="flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'studio'
      ? 'text-trail-emerald font-semibold'
      : 'text-ink-muted'}"
  >
    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">route</span>
    <span class="text-[10px] font-medium leading-tight">Studio</span>
  </a>

  <a
    href="/season"
    onclick={(e) => handleNavClick(e, 'season')}
    aria-current={activeTab === 'season' ? 'page' : undefined}
    class="relative flex flex-col items-center justify-center gap-0.5 transition-colors duration-100 {activeTab === 'season'
      ? 'text-trail-emerald font-semibold'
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
    <span class="text-[10px] font-medium leading-tight">{localeStore.t('Season', 'Musim')}</span>
  </a>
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
    pwaStore.requestPersistentStorage();
    readinessModalOpen = false;
  }}
  onClear={() => {
    runnerProfileStore.setProfile(null);
    readinessModalOpen = false;
  }}
  onClose={() => (readinessModalOpen = false)}
/>

<AboutModal
  open={aboutModalOpen}
  onClose={() => (aboutModalOpen = false)}
/>

<SupportModal
  open={supportPromptStore.modalOpen}
  onClose={() => supportPromptStore.closeModal()}
/>
<PostExportSupportToast />
