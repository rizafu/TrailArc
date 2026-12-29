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
    formatCountdown,
    formatDuration,
    formatElevation,
    formatMetric,
    getItraTierLabel,
    seedTargetSecondsForCategory,
    type RacePreloadPayload,
    type RunnerReadinessProfile,
  } from '../engine/index.ts';
  import { savedPlansStore } from '../stores/savedPlans.svelte.ts';
  import { localeStore } from '../stores/locale.svelte.ts';
  import RaceDetailDrawer from './calendar/RaceDetailDrawer.svelte';
  import type { GpxProfileMap } from './calendar/sparkline.ts';
  import LegalInfoModal, { type LegalTab } from './LegalInfoModal.svelte';

  interface Props {
    profile: RunnerReadinessProfile | null;
    seasonRaces: SeasonRace[];
    onNavigate: (tab: 'home' | 'calendar' | 'compare' | 'studio' | 'season') => void;
    onOpenReadiness: () => void;
    onOpenAbout?: () => void;
    onToggleSeasonRace: (raceId: string, categoryId: string) => void;
    onPlanRace: (payload: RacePreloadPayload) => void;
    onResumeSavedPlan: (plan: SavedPacePlan) => void;
  }

  let {
    profile,
    seasonRaces,
    onNavigate,
    onOpenReadiness,
    onOpenAbout,
    onToggleSeasonRace,
    onPlanRace,
    onResumeSavedPlan,
  }: Props = $props();

  let catalog = $state<Race[]>([]);
  let gpxProfiles = $state<GpxProfileMap>({});
  let detailRace = $state<Race | null>(null);
  let detailCategoryId = $state<string | null>(null);
  let openFaqIndex = $state<number | null>(0);
  let legalModalOpen = $state(false);
  let legalInitialTab = $state<LegalTab>('privacy');

  const savedPlans = $derived(savedPlansStore.plans);
  const latestSavedPlan = $derived(savedPlans[0] ?? null);
  const profileTierLabel = $derived(profile ? getItraTierLabel(profile.itraIndex) : null);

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

  const FAQ_ITEMS = $derived<Array<{ q: string; a: string }>>([
    {
      q: localeStore.t(
        'Do I need an account, and where is my data stored?',
        'Apakah perlu akun, dan di mana data saya disimpan?',
      ),
      a: localeStore.t(
        'No login or server exists. Your readiness PI, Season Arc, and edited GPX pace plans stay 100% locally in your browser (localStorage & IndexedDB). You can move or share plans across devices using #plan=, #crew=, or #season= URL links.',
        'Tidak ada login atau server. Profil kesiapan PI, Season Arc, dan rencana pace GPX Anda tersimpan 100% lokal di browser (localStorage & IndexedDB). Anda bisa memindahkan atau membagikan rencana lintas perangkat lewat tautan #plan=, #crew=, atau #season=.',
      ),
    },
    {
      q: localeStore.t(
        'How accurate are the predicted splits and COT margins?',
        'Seberapa akurat prediksi split dan margin COT?',
      ),
      a: localeStore.t(
        'Splits combine Minetti (2002) slope metabolic cost, Bassett (1999) >1,500m altitude hypoxia, fatigue drift, and your custom per-segment terrain overrides. Real-world mud, heat, or technical rock can still slow pace — treat COT buffers under 20 minutes as tight.',
        'Split menggabungkan model gradien Minetti (2002), penalti ketinggian Bassett (1999) >1.500m, fatigue drift, dan override medan per segmen. Lumpur, panas, atau jalur teknis tetap bisa memperlambat pace — anggap buffer COT di bawah 20 menit sebagai tipis.',
      ),
    },
    {
      q: localeStore.t(
        'Can I upload my own GPX file or edit official checkpoints?',
        'Bisakah saya unggah file GPX sendiri atau ubah checkpoint resmi?',
      ),
      a: localeStore.t(
        'Yes. Drop any .gpx file into GPX Pace Studio. Your file is parsed on-device inside a local Web Worker (never uploaded anywhere), and you can add, move, or set custom cut-offs and drop-bag notes on any checkpoint.',
        'Bisa. Masukkan file .gpx apa pun ke GPX Pace Studio. File diproses lokal di perangkat via Web Worker (tidak pernah diunggah ke server), dan Anda bebas menambah, mengedit, atau memberi catatan drop-bag dan COT pada setiap checkpoint.',
      ),
    },
    {
      q: localeStore.t(
        'Does TrailArc work offline at mountain race venues?',
        'Apakah TrailArc bisa dipakai offline di lokasi lomba gunung?',
      ),
      a: localeStore.t(
        'Yes. Core calculations, saved plans, and exported OLED Lock-Screen PNGs or printed A6 Vest Cards / Wristbands work offline. Only interactive map tiles and live Open-Meteo forecasts require signal.',
        'Ya. Perhitungan utama, rencana tersimpan, serta ekspor Lock-Screen PNG atau kartu cetak A6/Wristband bekerja offline. Hanya tile peta interaktif dan prakiraan cuaca Open-Meteo yang membutuhkan sinyal.',
      ),
    },
    {
      q: localeStore.t(
        'How do I share my race plan with my support crew or pacer?',
        'Bagaimana cara membagikan rencana lomba ke kru atau pacer?',
      ),
      a: localeStore.t(
        'In GPX Pace Studio, open Share & Exports → Links & Watch GPX. Copy a read-only #crew= link (opens a focused ETA/COT/carry sheet with WhatsApp share) or a #plan= link to resume editing on another device.',
        'Di GPX Pace Studio, buka Share & Exports → Links & Watch GPX. Salin tautan read-only #crew= (menampilkan lembar ETA/COT/bawaan siap kirim via WhatsApp) atau tautan #plan= untuk lanjut mengedit di perangkat lain.',
      ),
    },
  ]);

  function formatRelativeTime(iso: string): string {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return '—';
    const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60_000));
    if (diffMin < 1) return localeStore.t('Just now', 'Baru saja');
    if (diffMin < 60) return localeStore.t(`${diffMin}m ago`, `${diffMin}m lalu`);
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return localeStore.t(`${diffHr}h ago`, `${diffHr}j lalu`);
    const diffDay = Math.round(diffHr / 24);
    if (diffDay < 14) return localeStore.t(`${diffDay}d ago`, `${diffDay}h lalu`);
    return iso.slice(0, 10);
  }

  function openRaceDetail(race: Race, categoryId: string | null = null) {
    detailRace = race;
    detailCategoryId = categoryId ?? race.categories[0]?.id ?? null;
  }

  function openLegal(tab: LegalTab) {
    legalInitialTab = tab;
    legalModalOpen = true;
  }

  onMount(async () => {
    try {
      const [racesRes, profilesRes] = await Promise.all([
        fetch('/data/races.json'),
        fetch('/data/gpx-profiles.json').catch(() => null),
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
  <!-- 1. Asymmetric Editorial Hero + Live "Your Race Desk" -->
  <section class="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_0.95fr] lg:items-start">
    <div class="pt-1">
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-trail-emerald">
        <span>{localeStore.t('100% Free · Zero Login · Offline-First', '100% Gratis · Tanpa Login · Siap Offline')}</span>
        {#if catalog.length > 0}
          <span class="font-normal text-ink-muted tabular-nums">
            · {catalog.length} {localeStore.t('Races', 'Lomba')} · {catalogGpxCount} {localeStore.t('Official GPX', 'GPX Resmi')}
          </span>
        {/if}
      </div>

      <h1 class="mt-2 font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight leading-[0.98] text-ink">
        {#if localeStore.isId}
          Rencanakan Ultra.<br />Taklukkan Setiap COT.
        {:else}
          Plan Your Ultra.<br />Beat Every Cutoff.
        {/if}
      </h1>

      <p class="mt-3 max-w-xl font-sans text-sm sm:text-[15px] leading-relaxed text-ink-muted">
        {localeStore.t(
          'TrailArc is a client-side ultramarathon planner built for Indonesian & Asian trail runners, support crews, and first-time ultra finishers. Reality-check race cutoffs, pace real GPX tracks, and export your race-day pack — all saved locally in your browser.',
          'TrailArc adalah perencana lari trail & ultramarathon berbasis browser untuk pelari Indonesia & Asia, kru pendukung, dan finisher ultra pemula. Cek kelayakan cut-off (COT), hitung pace dari GPX asli, dan ekspor perlengkapan hari-H — semua tersimpan lokal di perangkat Anda.',
        )}
      </p>

      <div class="mt-5 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <button
          type="button"
          onclick={() => onNavigate('calendar')}
          class="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[17px]" aria-hidden="true">calendar_month</span>
          <span>{localeStore.t('Explore Race Calendar', 'Jelajahi Kalender Lomba')}</span>
        </button>

        <button
          type="button"
          onclick={() => onNavigate('studio')}
          class="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-sheet px-4 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[17px]" aria-hidden="true">route</span>
          <span>{localeStore.t('Open GPX Pace Studio', 'Buka GPX Pace Studio')}</span>
        </button>

        <button
          type="button"
          onclick={() => onNavigate('compare')}
          class="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-sheet px-4 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[17px]" aria-hidden="true">compare_arrows</span>
          <span>{localeStore.t('Compare Races', 'Bandingkan Rute')}</span>
        </button>
      </div>
    </div>

    <!-- Live Personal Snapshot: Your Race Desk -->
    <div class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
      <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
        <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Your Race Desk', 'Meja Lomba Anda')}
        </h2>
        <span class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
          {localeStore.t('Local Snapshot', 'Data Lokal')}
        </span>
      </div>

      <div class="divide-y divide-grid-line">
        <!-- Row 1: Readiness -->
        <button
          type="button"
          onclick={onOpenReadiness}
          class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-sheet-alt/70 transition-colors duration-100"
        >
          <div class="min-w-0">
            <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              {localeStore.t('Readiness Profile', 'Profil Kesiapan')}
            </div>
            {#if profile}
              <div class="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                <span class="font-mono text-sm font-bold tabular-nums text-trail-emerald">
                  PI {profile.itraIndex}
                </span>
                {#if profileTierLabel}
                  <span class="font-sans text-xs font-medium text-ink">· {profileTierLabel}</span>
                {/if}
                <span class="font-mono text-[11px] tabular-nums text-ink-muted">
                  ({profile.baseEffortKmPerHr.toFixed(1)} e-km/h)
                </span>
              </div>
            {:else}
              <div class="mt-0.5 font-sans text-sm font-semibold text-ink">
                {localeStore.t('Not Calibrated Yet', 'Belum Dikalibrasi')}
              </div>
              <div class="font-sans text-[11px] text-ink-muted">
                {localeStore.t('Enter ITRA PI or road PR to score race COT risk', 'Masukkan ITRA PI atau PR jalan raya untuk cek risiko COT')}
              </div>
            {/if}
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald">
            {profile ? localeStore.t('Edit →', 'Ubah →') : localeStore.t('Check →', 'Cek →')}
          </span>
        </button>

        <!-- Row 2: Resume Last GPX Plan -->
        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <span>{localeStore.t('Resume Last GPX Plan', 'Lanjutkan Rencana GPX')}</span>
              {#if savedPlans.length > 0}
                <span class="font-mono font-normal tabular-nums">({savedPlans.length} {localeStore.t('saved', 'tersimpan')})</span>
              {/if}
            </div>
            {#if latestSavedPlan}
              <div class="mt-0.5 truncate font-sans text-sm font-semibold text-ink" title={latestSavedPlan.planName}>
                {latestSavedPlan.planName}
              </div>
              <div class="font-mono text-[11px] tabular-nums text-ink-muted">
                <span class="font-semibold text-trail-emerald">
                  {formatDuration(latestSavedPlan.targetTotalSec, { compact: true })}
                </span>
                {#if latestSavedPlan.distanceKm !== null}
                  <span> · {formatMetric(latestSavedPlan.distanceKm, 1, ' km')}</span>
                {/if}
                <span> · {formatRelativeTime(latestSavedPlan.updatedAt)}</span>
              </div>
            {:else}
              <div class="mt-0.5 font-sans text-sm font-semibold text-ink">
                {localeStore.t('No Saved GPX Plans', 'Belum Ada Rencana GPX')}
              </div>
              <div class="font-sans text-[11px] text-ink-muted">
                {localeStore.t('Edits in Pace Studio auto-save locally', 'Edit di Pace Studio tersimpan otomatis di perangkat')}
              </div>
            {/if}
          </div>
          {#if latestSavedPlan}
            <button
              type="button"
              onclick={() => onResumeSavedPlan(latestSavedPlan)}
              class="shrink-0 font-sans text-xs font-semibold text-trail-emerald hover:underline"
            >
              {localeStore.t('Resume →', 'Lanjut →')}
            </button>
          {:else}
            <button
              type="button"
              onclick={() => onNavigate('studio')}
              class="shrink-0 font-sans text-xs font-semibold text-trail-emerald hover:underline"
            >
              {localeStore.t('Start →', 'Mulai →')}
            </button>
          {/if}
        </div>

        <!-- Row 3: Next Season Race -->
        <button
          type="button"
          onclick={() => onNavigate('season')}
          class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-sheet-alt/70 transition-colors duration-100"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <span>{localeStore.t('Next Season Race', 'Lomba Musim Berikutnya')}</span>
              <span class="font-mono font-normal tabular-nums">({seasonRaces.length} {localeStore.t('in arc', 'di musim')})</span>
            </div>
            {#if nextSeasonEntry}
              <div class="mt-0.5 flex items-center gap-1.5 min-w-0">
                <span class="shrink-0 rounded-sm bg-summit-orange px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {nextSeasonEntry.seasonRace.priority}
                </span>
                <span class="truncate font-sans text-sm font-semibold text-ink">
                  {nextSeasonEntry.race.name}
                </span>
                <span class="shrink-0 font-mono text-[11px] text-ink-muted">
                  · {nextSeasonEntry.category.label}
                </span>
              </div>
            {:else}
              <div class="mt-0.5 font-sans text-sm font-semibold text-ink">
                {localeStore.t('Empty Season Arc', 'Musim Lomba Masih Kosong')}
              </div>
              <div class="font-sans text-[11px] text-ink-muted">
                {localeStore.t('Plot A/B/C races & check recovery windows', 'Susun lomba A/B/C & cek jeda pemulihan')}
              </div>
            {/if}
          </div>
          {#if nextSeasonEntry}
            {@const days = computeCountdownDays(nextSeasonEntry.race.startDate)}
            <span class="shrink-0 font-mono text-xs font-semibold tabular-nums text-summit-orange">
              {formatCountdown(days, nextSeasonEntry.race.status)}
            </span>
          {:else}
            <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald">
              {localeStore.t('Build →', 'Susun →')}
            </span>
          {/if}
        </button>
      </div>
    </div>
  </section>

  <!-- 2. How TrailArc Works (3-Step Unified Strip) -->
  <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
      <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('How TrailArc Works', 'Cara Kerja TrailArc')}
      </h2>
      <span class="font-sans text-xs text-ink-muted">
        {localeStore.t('Three connected tools · tap any step to jump in', 'Tiga alat terhubung · ketuk langkah mana saja untuk mulai')}
      </span>
    </div>

    <div class="grid grid-cols-1 divide-y divide-grid-line md:grid-cols-3 md:divide-x md:divide-y-0">
      <button
        type="button"
        onclick={() => onNavigate('calendar')}
        class="group p-4 text-left hover:bg-sheet-alt/60 transition-colors duration-100 sm:p-5"
      >
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs font-semibold text-trail-emerald">01</span>
          <span class="material-symbols-outlined text-[18px] text-ink-muted group-hover:text-trail-emerald" aria-hidden="true">
            calendar_month
          </span>
        </div>
        <h3 class="mt-1.5 font-sans text-sm font-semibold text-ink">
          {localeStore.t('Discover & Reality-Check', 'Cari Lomba & Cek Kesiapan')}
        </h3>
        <p class="mt-1 font-sans text-xs leading-relaxed text-ink-muted">
          {localeStore.t(
            `Compare ${catalog.length > 0 ? `${catalog.length}+` : '40+'} Indonesia & Asia trail races by ITRA/UTMB points, Effort-KM, historical DNF%, and personal COT risk.`,
            `Bandingkan ${catalog.length > 0 ? `${catalog.length}+` : '40+'} lomba trail Indonesia & Asia berdasarkan poin ITRA/UTMB, Effort-KM, DNF% historis, dan risiko COT pribadi.`,
          )}
        </p>
      </button>

      <button
        type="button"
        onclick={() => onNavigate('studio')}
        class="group p-4 text-left hover:bg-sheet-alt/60 transition-colors duration-100 sm:p-5"
      >
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs font-semibold text-trail-emerald">02</span>
          <span class="material-symbols-outlined text-[18px] text-ink-muted group-hover:text-trail-emerald" aria-hidden="true">
            route
          </span>
        </div>
        <h3 class="mt-1.5 font-sans text-sm font-semibold text-ink">
          {localeStore.t('Pace, Cutoff & Fuel on Real GPX', 'Pace, COT & Nutrisi dari GPX Asli')}
        </h3>
        <p class="mt-1 font-sans text-xs leading-relaxed text-ink-muted">
          {localeStore.t(
            'Model grade-adjusted splits, >1,500m altitude slowdown, aid-station COT margins, and gel/solid/sodium carry per leg.',
            'Hitung split berbasis gradien, penalti ketinggian >1.500m, margin COT tiap water station, serta kebutuhan gel, makanan padat, cairan, dan natrium per leg.',
          )}
        </p>
      </button>

      <button
        type="button"
        onclick={() => onNavigate('season')}
        class="group p-4 text-left hover:bg-sheet-alt/60 transition-colors duration-100 sm:p-5"
      >
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs font-semibold text-trail-emerald">03</span>
          <span class="material-symbols-outlined text-[18px] text-ink-muted group-hover:text-trail-emerald" aria-hidden="true">
            explore
          </span>
        </div>
        <h3 class="mt-1.5 font-sans text-sm font-semibold text-ink">
          {localeStore.t('Plan Season & Export Race Pack', 'Susun Musim & Ekspor Race Pack')}
        </h3>
        <p class="mt-1 font-sans text-xs leading-relaxed text-ink-muted">
          {localeStore.t(
            'Map A/B/C races across the year, then export a dark OLED Lock-Screen PNG, A6 Vest Card, Pace Wristband, or shareable #plan= / #crew= link.',
            'Susun jadwal lomba A/B/C sepanjang tahun, lalu ekspor Lock-Screen PNG OLED, Kartu Vest A6, Pace Wristband, atau tautan #plan= / #crew=.',
          )}
        </p>
      </button>
    </div>
  </section>

  <!-- 3. Calculation Formulas & Data Sources -->
  <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
      <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('Calculation Formulas & Data Sources', 'Rumus Perhitungan & Sumber Data')}
      </h2>
      <span class="font-sans text-xs text-ink-muted">
        {localeStore.t('Peer-reviewed sports science & open cartographic data', 'Sains olahraga terpublikasi & data kartografi terbuka')}
      </span>
    </div>

    <div class="grid grid-cols-1 divide-y divide-grid-line md:grid-cols-2 md:divide-x md:divide-y-0">
      <!-- Left: Formulas -->
      <div class="p-4 sm:p-5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Pacing & Physiology Formulas', 'Rumus Pacing & Fisiologi')}
        </div>
        <ul class="mt-3 space-y-2.5 font-sans text-xs leading-relaxed text-ink-muted">
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              Minetti (2002)
            </span>
            <strong class="text-ink">{localeStore.t('Grade-Adjusted Pace (GAP)', 'Pace Berbasis Gradien (GAP)')}</strong> — {localeStore.t(
              'metabolic energy cost polynomial across −45% to +45% slopes on 100m resampled, 200m smoothed GPX tracks.',
              'polinomial biaya energi metabolik untuk kemiringan −45% hingga +45% pada GPX yang di-resample 100m & dihaluskan 200m.',
            )}
          </li>
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              Bassett (1999)
            </span>
            <strong class="text-ink">{localeStore.t('Altitude Hypoxia (>1,500m)', 'Hipoksia Ketinggian (>1.500m)')}</strong> — {localeStore.t(
              'aerobic VO2max slowdown above 1,500m for lowland vs. acclimatized runners.',
              'penurunan kapasitas aerobik VO2max di atas 1.500 mdpl untuk pelari dataran rendah vs. teraklimatisasi.',
            )}
          </li>
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              ITRA Effort-KM
            </span>
            <strong class="text-ink">{localeStore.t('Course Difficulty', 'Tingkat Kesulitan Rute')}</strong> — <code class="font-mono text-ink">{localeStore.t('Distance (km) + Elevation Gain (m) / 100', 'Jarak (km) + Elevation Gain (m) / 100')}</code> {localeStore.t('for readiness & fee-value benchmarks.', 'untuk tolok ukur kesiapan & nilai biaya lomba.')}
          </li>
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              Riegel (1.06)
            </span>
            <strong class="text-ink">{localeStore.t('Road-to-Trail Scaling', 'Konversi Road PR ke Trail')}</strong> — {localeStore.t(
              'converts 5K–FM road PRs + trail technical experience factor into estimated ITRA PI.',
              'mengonversi catatan waktu 5K–FM jalan raya + pengalaman medan trail menjadi estimasi ITRA PI.',
            )}
          </li>
        </ul>
      </div>

      <!-- Right: Data Sources -->
      <div class="p-4 sm:p-5">
        <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Data Sources & Attribution', 'Sumber Data & Atribusi')}
        </div>
        <ul class="mt-3 space-y-2.5 font-sans text-xs leading-relaxed text-ink-muted">
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              {localeStore.t('Race Catalog', 'Katalog Lomba')}
            </span>
            <strong class="text-ink">{localeStore.t('Official Organizers, ITRA & UTMB', 'Penyelenggara Resmi, ITRA & UTMB')}</strong> — {localeStore.t(
              'curated schedules, cut-off times, fees, and historical DNF% with per-event verification dates.',
              'jadwal lomba, COT, biaya pendaftaran, dan DNF% historis terkurasi beserta tanggal verifikasi tiap event.',
            )}
          </li>
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              {localeStore.t('GPX Tracks', 'Rute GPX')}
            </span>
            <strong class="text-ink">{localeStore.t('Official Organizer Files Only', 'Khusus File Resmi Penyelenggara')}</strong> — {localeStore.t(
              'hosted with direct source attribution, or parsed locally from your own uploaded .gpx.',
              'disertai tautan sumber resmi penyelenggara, atau diproses lokal dari file .gpx yang Anda unggah sendiri.',
            )}
          </li>
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              {localeStore.t('Weather', 'Cuaca')}
            </span>
            <strong class="text-ink">Open-Meteo API</strong> — {localeStore.t(
              'free client-side hourly alpine forecast with elevation lapse-rate temperature adjustment.',
              'prakiraan cuaca gunung per jam gratis di sisi klien dengan koreksi suhu ketinggian (lapse-rate).',
            )}
          </li>
          <li>
            <span class="mr-1.5 inline-block rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              {localeStore.t('Map Tiles', 'Peta')}
            </span>
            <strong class="text-ink">OpenTopoMap &amp; Esri World Imagery</strong> — {localeStore.t(
              'interactive 2D/3D maps rendered via MapLibre GL JS with zero API keys.',
              'peta interaktif 2D/3D melalui MapLibre GL JS tanpa kunci API.',
            )}
          </li>
        </ul>
      </div>
    </div>
  </section>

  <!-- 4. Bottom 2-Column Row: Q&A Accordion + Audience & Next GPX-Ready Races -->
  <section class="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
    <!-- Left: Q&A Accordion -->
    <div class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
      <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
        <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Questions & Answers (Q&A)', 'Tanya Jawab (Q&A)')}
        </h2>
        <span class="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          {FAQ_ITEMS.length} {localeStore.t('topics', 'topik')}
        </span>
      </div>

      <div class="divide-y divide-grid-line">
        {#each FAQ_ITEMS as item, idx (item.q)}
          {@const isOpen = openFaqIndex === idx}
          <div>
            <button
              type="button"
              aria-expanded={isOpen}
              onclick={() => (openFaqIndex = isOpen ? null : idx)}
              class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left font-sans text-xs sm:text-[13px] font-semibold text-ink hover:bg-sheet-alt/60 transition-colors duration-100 sm:px-5"
            >
              <span>{item.q}</span>
              <span
                class="material-symbols-outlined shrink-0 text-[18px] text-ink-muted transition-transform duration-150 {isOpen ? 'rotate-180' : ''}"
                aria-hidden="true"
              >
                expand_more
              </span>
            </button>
            {#if isOpen}
              <div class="px-4 pb-3.5 font-sans text-xs leading-relaxed text-ink-muted sm:px-5">
                {item.a}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <!-- Right: Built For Trail Runners & Crews + Next GPX-Ready Races -->
    <div class="space-y-5">
      <div class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
        <div class="border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
          <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
            {localeStore.t('Built For Trail Runners & Crews', 'Dibuat Untuk Pelari Trail & Kru')}
          </h2>
        </div>
        <ul class="space-y-2.5 p-4 font-sans text-xs leading-relaxed text-ink-muted sm:p-5">
          <li class="flex items-start gap-2">
            <span class="material-symbols-outlined mt-0.5 shrink-0 text-[16px] text-trail-emerald" aria-hidden="true">check_circle</span>
            <span>
              <strong class="text-ink">{localeStore.t('First-Time Ultra Finishers', 'Finisher Ultra Pemula')}</strong> — {localeStore.t(
                'verify whether a 50K or 100K cut-off is realistic before paying registration.',
                'pastikan apakah COT 50K atau 100K realistis sebelum membayar pendaftaran.',
              )}
            </span>
          </li>
          <li class="flex items-start gap-2">
            <span class="material-symbols-outlined mt-0.5 shrink-0 text-[16px] text-trail-emerald" aria-hidden="true">check_circle</span>
            <span>
              <strong class="text-ink">{localeStore.t('Experienced Mountain Runners', 'Pelari Gunung Berpengalaman')}</strong> — {localeStore.t(
                'fine-tune climb/descent pacing, solid food substitution, and altitude splits.',
                'atur pacing tanjakan/turunan, substitusi makanan padat di WS, dan penyesuaian ketinggian.',
              )}
            </span>
          </li>
          <li class="flex items-start gap-2">
            <span class="material-symbols-outlined mt-0.5 shrink-0 text-[16px] text-trail-emerald" aria-hidden="true">check_circle</span>
            <span>
              <strong class="text-ink">{localeStore.t('Support Crews & Pacers', 'Kru Pendukung & Pacer')}</strong> — {localeStore.t(
                'open a single read-only #crew= sheet with exact aid-station ETAs, drop-bag notes, and SOS info.',
                'buka satu lembar #crew= berisi ETA akurat di tiap water station, catatan drop-bag, dan kontak SOS.',
              )}
            </span>
          </li>
        </ul>
      </div>

      {#if featuredUpcomingRaces.length > 0}
        <div class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
          <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
            <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
              {localeStore.t('Next GPX-Ready Races', 'Lomba Terdekat dengan GPX Resmi')}
            </h2>
            <button
              type="button"
              onclick={() => onNavigate('calendar')}
              class="font-sans text-xs font-semibold text-trail-emerald hover:underline"
            >
              {localeStore.t('View All →', 'Lihat Semua →')}
            </button>
          </div>

          <div class="divide-y divide-grid-line">
            {#each featuredUpcomingRaces as race (race.id)}
              {@const gpxCat = race.categories.find((c) => Boolean(c.gpxUrl)) ?? race.categories[0]}
              {@const days = computeCountdownDays(race.startDate)}
              {#if gpxCat}
                <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onclick={() => openRaceDetail(race, gpxCat.id)}
                        class="truncate text-left font-sans text-sm font-semibold text-ink hover:text-trail-emerald hover:underline underline-offset-2"
                      >
                        {race.name}
                      </button>
                      <span class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold text-trail-emerald">
                        {gpxCat.label}
                      </span>
                    </div>
                    <div class="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                      {race.startDate} ({formatCountdown(days, race.status)}) · {formatMetric(gpxCat.distanceKm, 0, ' km')} · {formatElevation(gpxCat.elevationGainM, { signed: true })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onclick={() =>
                      onPlanRace({
                        race,
                        category: gpxCat,
                        seededTargetSec: seedTargetSecondsForCategory(gpxCat, profile),
                      })}
                    class="shrink-0 rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
                  >
                    {localeStore.t('Plan GPX →', 'Atur GPX →')}
                  </button>
                </div>
              {/if}
            {/each}
          </div>
        </div>
      {/if}
    </div>
  </section>

  <!-- 5. Trust, Disclaimer & Legal Footer -->
  <footer class="rounded-lg border border-outline-variant bg-sheet-alt px-4 py-3.5 sm:px-5">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p class="max-w-2xl font-sans text-xs leading-relaxed text-ink-muted">
        <strong class="text-ink">{localeStore.t('Safety & Data Disclaimer:', 'Penafian Keselamatan & Data:')}</strong>
        {localeStore.t(
          'TrailArc is an independent planning aid. Official race briefings, organizer cut-off times, mandatory gear lists, and mountain weather conditions always take precedence.',
          'TrailArc adalah alat bantu perencanaan independen. Race briefing resmi, COT penyelenggara, daftar perlengkapan wajib, dan kondisi cuaca gunung selalu menjadi acuan utama.',
        )}
      </p>
      <div class="flex flex-wrap items-center gap-1.5 shrink-0">
        {#if onOpenAbout}
          <button
            type="button"
            onclick={onOpenAbout}
            class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
          >
            {localeStore.t('About', 'Tentang')}
          </button>
        {/if}
        <button
          type="button"
          onclick={() => openLegal('privacy')}
          class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          {localeStore.t('Privacy Policy', 'Privasi')}
        </button>
        <button
          type="button"
          onclick={() => openLegal('tnc')}
          class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          {localeStore.t('Terms (TnC)', 'Syarat (TnC)')}
        </button>
        <button
          type="button"
          onclick={() => openLegal('disclaimer')}
          class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          {localeStore.t('Full Disclaimer', 'Penafian')}
        </button>
      </div>
    </div>
  </footer>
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

<LegalInfoModal
  open={legalModalOpen}
  initialTab={legalInitialTab}
  onClose={() => (legalModalOpen = false)}
/>
