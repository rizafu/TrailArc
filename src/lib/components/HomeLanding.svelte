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
    onNavigate: (
      tab: 'home' | 'calendar' | 'compare' | 'studio' | 'debrief' | 'race-day' | 'season',
    ) => void;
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

  const SEASON_PREVIEW_MONTHS = [
    { m: 'J', h: 20, tone: 'idle', badge: null },
    { m: 'F', h: 28, tone: 'idle', badge: null },
    { m: 'M', h: 52, tone: 'build', badge: null },
    { m: 'A', h: 86, tone: 'a', badge: 'A' },
    { m: 'M', h: 30, tone: 'idle', badge: null },
    { m: 'J', h: 66, tone: 'b', badge: 'B' },
    { m: 'J', h: 42, tone: 'build', badge: null },
    { m: 'A', h: 48, tone: 'build', badge: null },
    { m: 'S', h: 70, tone: 'b', badge: 'B' },
    { m: 'O', h: 82, tone: 'a', badge: 'A' },
    { m: 'N', h: 46, tone: 'c', badge: 'C' },
    { m: 'D', h: 22, tone: 'idle', badge: null },
  ] as const;

  // Matches ElevationPaceChart.svelte SLOPE_LEGEND colors exactly
  const HERO_SLOPE_BANDS = [
    { x: 34, w: 46, color: '#15803D' }, // ±5% runnable
    { x: 80, w: 56, color: '#F97316' }, // +5..12% climb
    { x: 136, w: 32, color: '#DC2626' }, // >+12% steep climb
    { x: 168, w: 28, color: '#0284C7' }, // -12..-5% descent
    { x: 196, w: 54, color: '#DC2626' }, // >+12% summit push
    { x: 250, w: 42, color: '#6366F1' }, // <-12% steep descent
    { x: 292, w: 52, color: '#0284C7' }, // -12..-5% descent
    { x: 344, w: 46, color: '#15803D' }, // ±5% runnable
  ] as const;

  const ROADMAP_COLUMNS = $derived([
    {
      id: 'shipped',
      badge: localeStore.t('Live · v0.4', 'Live · v0.4'),
      title: localeStore.t('Shipped Now', 'Sudah Live'),
      accent: 'emerald' as const,
      items: [
        localeStore.t(
          'Race Calendar, Reality Check, Similar Courses & Personal Grade/VAM Curve Calibration',
          'Kalender Race, Cek Kesiapan, Jalur Serupa & Kalibrasi Kurva Nanjak/VAM pribadi',
        ),
        localeStore.t(
          'GPX Pace Studio: 2D/3D + Hybrid map, 3D Flythrough, .fit/.tcx/.gz/.zip intake, Leg Stepper & Fullscreen Chart',
          'GPX Pace Studio: Peta 2D/3D + Hybrid, 3D Flythrough, import .fit/.tcx/.gz/.zip, Leg Stepper & Grafik Fullscreen',
        ),
        localeStore.t(
          'Side-by-side Race/GPX Compare, Offline Race-Day Mode (/race-day) & Post-Race Plan vs. Actual Debrief (/debrief)',
          'Bandingin Race/GPX, Mode Hari H Offline (/race-day) & Bedah Hasil Plan vs Aktual (/debrief)',
        ),
        localeStore.t(
          'Export Studio: OLED Lock-Screen PNG, A6 Vest Card, Pace Wristband, Watch GPX & #crew=/#plan=/#season= links',
          'Export Studio: Wallpaper OLED Lock-Screen, Kartu Vest A6, Pace Wristband, GPX Jam & link #crew=/#plan=/#season=',
        ),
      ],
    },
    {
      id: 'next',
      badge: localeStore.t('Next · v0.5', 'Next · v0.5'),
      title: localeStore.t('Up Next', 'Lanjut Dikerjain'),
      accent: 'orange' as const,
      items: [
        localeStore.t(
          'Night-Section, Headlamp ON/OFF KM & Sunrise/Sunset solar overlay on chart and roadbook',
          'Penanda jalur malam, KM nyala/mati headlamp & sunrise/sunset langsung di grafik dan roadbook',
        ),
        localeStore.t(
          'Dry-Stretch & Minimum Water-Carry Analyzer flagging legs exceeding 2 × 500 ml soft flasks',
          'Cek jalur kering & batas bawa air minimal — langsung kasih warning kalau butuh lebih dari 2 × 500 ml flask',
        ),
        localeStore.t(
          'A / B / C Goal Scenario Card: 3-column fallback ETAs & COT survival table on one sheet',
          'Kartu Target A / B / C: 3 kolom ETA cadangan sampai batas aman COT dalam satu lembar',
        ),
        localeStore.t(
          'Crew Handoff & Drop-Bag Planner with Early/On-Plan/Late arrival windows & pacer KM',
          'Checklist Drop-Bag & Crew dengan estimasi jam nyampe (Cepat / On-Plan / Telat) & titik ketemu pacer',
        ),
      ],
    },
    {
      id: 'future',
      badge: localeStore.t('Backlog · v0.6+', 'Backlog · v0.6+'),
      title: localeStore.t('Road to v1.0', 'Menuju v1.0'),
      accent: 'slate' as const,
      items: [
        localeStore.t(
          'Checkpoint Temperature Profile via altitude lapse rate (−6.5°C / 1,000 m) for layer choices',
          'Prediksi suhu tiap CP sesuai ketinggian (−6,5°C / 1.000 m) biar gampang nentuin jaket & layer',
        ),
        localeStore.t(
          'Live Projected Finish & dynamic COT risk inside /race-day after 2+ CP check-ins',
          'Prediksi jam finis & risiko COT real-time di /race-day setelah 2+ kali check-in CP',
        ),
        localeStore.t(
          'Mandatory Gear Checklist & Base Pack Weight estimator (25K / 50K / 100K+)',
          'Checklist mandatory gear & hitung estimasi berat vest (25K / 50K / 100K+)',
        ),
        localeStore.t(
          '.ics Fueling/CP Reminders, Course Reversal, DEM Elevation Correction & 3D Flythrough WebM clip',
          'Pengingat kalender .ics buat nutrisi/CP, balik arah GPX, koreksi elevasi DEM & export video 3D Flythrough',
        ),
      ],
    },
  ]);

  const FAQ_ITEMS = $derived<Array<{ q: string; a: string }>>([
    {
      q: localeStore.t(
        'Do I need an account, and where is my data stored?',
        'Perlu bikin akun gak? Data aku disimpen di mana?',
      ),
      a: localeStore.t(
        'No login or server exists. Your readiness PI, Season Arc, and edited GPX pace plans stay 100% locally in your browser (localStorage & IndexedDB). You can move or share plans across devices using #plan=, #crew=, or #season= URL links.',
        'Gak perlu login dan gak ada server. Profil kesiapan PI, Season Arc, dan plan GPX kamu disimpen 100% lokal di browser (localStorage & IndexedDB). Kalau mau pindah HP atau share ke temen, tinggal copy link #plan=, #crew=, atau #season=.',
      ),
    },
    {
      q: localeStore.t(
        'How accurate are the predicted splits and COT margins?',
        'Seberapa akurat hitungan split dan margin COT-nya?',
      ),
      a: localeStore.t(
        'Splits combine Minetti (2002) slope metabolic cost, Bassett (1999) >1,500m altitude hypoxia, fatigue drift, and your personal grade calibration or per-segment terrain overrides. Real-world mud, heat, or technical rock can still slow pace — treat COT buffers under 20 minutes as tight.',
        'Split-nya ngitung beban tanjakan/turunan Minetti (2002), efek tipis oksigen >1.500 mdpl Bassett (1999), fatigue drift, plus kalibrasi kurva lari kamu sendiri. Kondisi asli kayak lumpur, panas terik, atau jalur teknikal tetap bisa bikin melambat — kalau sisa COT di bawah 20 menit, anggap udah mepet.',
      ),
    },
    {
      q: localeStore.t(
        'Can I upload my own GPX / FIT / TCX file or edit official checkpoints?',
        'Bisa upload GPX / FIT / TCX sendiri atau edit checkpoint resmi?',
      ),
      a: localeStore.t(
        'Yes. Drop any .gpx, .fit, .tcx, .gz, or .zip file into GPX Pace Studio or Post-Race Debrief. Files are parsed on-device inside a local Web Worker (never uploaded anywhere), and you can add, move, or set custom cut-offs and drop-bag notes on any checkpoint.',
        'Bisa banget. Tinggal drop file .gpx, .fit, .tcx, .gz, atau .zip di GPX Pace Studio atau Bedah Hasil. File diproses langsung di perangkat kamu (gak pernah di-upload ke server mana pun), dan kamu bebas nambah, geser, atau kasih catatan drop-bag & COT di tiap CP.',
      ),
    },
    {
      q: localeStore.t(
        'Does TrailArc work offline at mountain race venues?',
        'TrailArc bisa dipakai offline pas di gunung / venue race?',
      ),
      a: localeStore.t(
        'Yes. Core calculations, Offline Race-Day Mode (/race-day with corridor tile caching), saved plans, and exported OLED Lock-Screen PNGs or printed A6 Vest Cards / Wristbands work offline. Only uncached map tiles and live Open-Meteo forecasts require signal.',
        'Bisa. Semua hitungan, Mode Hari H Offline (/race-day + cache peta jalur), plan tersimpan, sampai wallpaper OLED Lock-Screen dan kartu cetak A6/Wristband aman dipakai tanpa sinyal. Cuma tile peta baru dan cuaca live Open-Meteo yang butuh internet.',
      ),
    },
    {
      q: localeStore.t(
        'How do I share my race plan with my support crew or pacer?',
        'Gimana cara share race plan ke crew atau pacer?',
      ),
      a: localeStore.t(
        'In GPX Pace Studio, open Share & Exports → Links & Watch GPX. Copy a read-only #crew= link (opens a focused ETA/COT/carry sheet with WhatsApp share) or a #plan= link to resume editing on another device.',
        'Di GPX Pace Studio, buka Share & Exports → Links & Watch GPX. Copy link #crew= (langsung kebuka lembar ETA/COT/bawaan yang siap kirim ke WhatsApp) atau link #plan= kalau mau lanjut edit di HP/laptop lain.',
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
  <!-- 1. Asymmetric Hero + Authentic Pace Studio Chart Snapshot -->
  <section class="grid grid-cols-1 gap-6 lg:grid-cols-[1.06fr_1.04fr] lg:items-center">
    <div class="pt-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-trail-emerald">
        <span>{localeStore.t('100% Free · Zero Login · Offline-First', '100% Gratis · Tanpa Login · Siap Offline')}</span>
        {#if catalog.length > 0}
          <span class="font-normal text-ink-muted tabular-nums">
            · {catalog.length} {localeStore.t('Races', 'Race')} · {catalogGpxCount} {localeStore.t('Official GPX', 'GPX Resmi')}
          </span>
        {/if}
      </div>

      <h1 class="mt-2 font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight leading-[0.96] text-ink">
        {#if localeStore.isId}
          Rencanakan Ultra-mu.<br />Taklukkan Setiap COT.
        {:else}
          Plan Your Ultra.<br />Beat Every Cutoff.
        {/if}
      </h1>

      <p class="mt-3 max-w-xl font-sans text-sm sm:text-[15px] leading-relaxed text-ink-muted">
        {localeStore.t(
          'Open-source ultramarathon & trail race planner for Indonesian & Asian runners, crews, and first-time ultra finishers. Plan GPX/FIT splits, race offline in Race-Day Mode, and debrief Plan vs. Actual — 100% locally in your browser.',
          'Tools gratis & open-source buat pelari trail & ultra Indonesia dan Asia, crew, sampai finisher ultra pertama kali. Atur split dari GPX/FIT, gas pakai Mode Hari H offline, sampai bedah hasil Plan vs Aktual — semua jalan di browser kamu.',
        )}
      </p>

      <!-- Hero CTAs: Calendar, Pace Studio & Steal our code (GitHub) -->
      <div class="mt-5 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <button
          type="button"
          onclick={() => onNavigate('calendar')}
          class="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-trail-emerald px-4 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[17px]" aria-hidden="true">calendar_month</span>
          <span>{localeStore.t('Explore Race Calendar', 'Cek Kalender Race')}</span>
        </button>

        <button
          type="button"
          onclick={() => onNavigate('studio')}
          class="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-sheet px-4 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[17px]" aria-hidden="true">route</span>
          <span>{localeStore.t('Open GPX Pace Studio', 'Buka GPX Pace Studio')}</span>
        </button>

        <a
          href="https://github.com/rizafu/TrailArc"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-sheet-alt px-3.5 font-mono text-xs font-semibold text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
          </svg>
          <span>Steal our code</span>
        </a>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-ink-muted">
        <span>GPX · FIT · TCX</span>
        <span aria-hidden="true">·</span>
        <span>Minetti GAP + &gt;1,500m</span>
        <span aria-hidden="true">·</span>
        <span>{localeStore.t('Offline Race-Day PWA', 'PWA Hari-H Offline')}</span>
      </div>
    </div>

    <!-- Right: Authentic Pace Studio Elevation & Pace Chart Snapshot -->
    <button
      type="button"
      onclick={() => onNavigate('studio')}
      aria-label={localeStore.t('Open GPX Pace Studio preview', 'Buka preview GPX Pace Studio')}
      class="group block w-full overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
        <div class="flex items-center gap-2 min-w-0">
          <span class="font-display text-sm sm:text-base font-extrabold uppercase tracking-wide text-ink">
            RINJANI100 · 36K
          </span>
          <span class="font-mono text-[11px] tabular-nums text-ink-muted">+3,000m / -3,000m</span>
        </div>
        <span class="rounded-sm border border-summit-orange/40 bg-status-caution-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-status-caution">
          ITRA 2 · UTMB 50K
        </span>
      </div>

      <div class="p-3.5 sm:p-4">
        <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
          <span>DIST <strong class="text-ink">36.4 km</strong> · EFFORT <strong class="text-ink">66.4</strong> · GAP <strong class="text-trail-emerald">7:42 /km</strong></span>
          <span class="text-[10px] uppercase tracking-wider text-trail-emerald group-hover:underline">
            {localeStore.t('Open Studio →', 'Buka Studio →')}
          </span>
        </div>

        <!-- Authentic ElevationPaceChart.svelte Replica: Green Line + Slope Color Area Underneath + Dashed Stepped Pace + Orange CPs -->
        <div class="mt-2.5 rounded-md border border-grid-line bg-sheet p-2">
          <svg
            viewBox="0 0 430 144"
            class="h-32 sm:h-36 w-full"
            role="img"
            aria-label={localeStore.t('Pace Studio elevation, slope color, dashed pace, and checkpoint preview', 'Preview grafik elevasi, warna gradien, garis pace putus-putus, dan checkpoint Pace Studio')}
          >
            <defs>
              <clipPath id="taHeroEleAreaClip">
                <path d="M34 110 L58 106 L80 100 L106 86 L136 62 L168 48 L196 58 L224 38 L250 18 L272 42 L292 64 L318 82 L344 96 L368 102 L390 108 L390 118 L34 118 Z" />
              </clipPath>
            </defs>

            <!-- Top Climb T1 Highlight Band (matches showTopClimbs) -->
            <rect x="196" y="10" width="54" height="108" fill="#F97316" fill-opacity="0.10" />
            <text x="223" y="19" text-anchor="middle" fill="#EA580C" class="font-mono text-[8px] font-bold">T1</text>

            <!-- Horizontal elevation gridlines -->
            <line x1="34" y1="24" x2="390" y2="24" stroke="currentColor" stroke-opacity="0.11" />
            <line x1="34" y1="56" x2="390" y2="56" stroke="currentColor" stroke-opacity="0.11" />
            <line x1="34" y1="88" x2="390" y2="88" stroke="currentColor" stroke-opacity="0.11" />
            <line x1="34" y1="118" x2="390" y2="118" stroke="currentColor" stroke-opacity="0.22" />

            <!-- Left Y-axis: Elevation -->
            <text x="30" y="27" text-anchor="end" class="fill-ink-muted font-mono text-[7.5px]">2,640m</text>
            <text x="30" y="59" text-anchor="end" class="fill-ink-muted font-mono text-[7.5px]">1,800m</text>
            <text x="30" y="91" text-anchor="end" class="fill-ink-muted font-mono text-[7.5px]">1,150m</text>

            <!-- Right Y-axis: Target Pace (min/km) -->
            <text x="394" y="27" text-anchor="start" class="fill-ink-muted font-mono text-[7.5px]">6:00</text>
            <text x="394" y="59" text-anchor="start" class="fill-ink-muted font-mono text-[7.5px]">9:30</text>
            <text x="394" y="91" text-anchor="start" class="fill-ink-muted font-mono text-[7.5px]">14:00</text>

            <!-- 1,500m Hypoxia Dashed Line (matches ElevationPaceChart markLine) -->
            <line x1="34" y1="71" x2="390" y2="71" stroke="#F97316" stroke-opacity="0.5" stroke-dasharray="3 3" stroke-width="1" />
            <text x="388" y="68" text-anchor="end" fill="#F97316" class="font-mono text-[7px] font-semibold">1,500m HYPOXIA</text>

            <!-- Colored Slope-Grade Area Fill Underneath Green Line -->
            <g clip-path="url(#taHeroEleAreaClip)" opacity="0.33">
              {#each HERO_SLOPE_BANDS as band (band.x)}
                <rect x={band.x} y="10" width={band.w} height="110" fill={band.color} />
              {/each}
            </g>

            <!-- Crisp Green Elevation Line on Top (#15803D) -->
            <path
              d="M34 110 L58 106 L80 100 L106 86 L136 62 L168 48 L196 58 L224 38 L250 18 L272 42 L292 64 L318 82 L344 96 L368 102 L390 108"
              fill="none"
              stroke="#15803D"
              stroke-width="2"
              stroke-linejoin="round"
              stroke-linecap="round"
            />

            <!-- Dashed Stepped Target Pace Line (matches ElevationPaceChart Target Pace series) -->
            <path
              d="M34 38 H80 V58 H136 V84 H168 V46 H196 V94 H250 V52 H292 V42 H344 V36 H390"
              fill="none"
              stroke="#64748B"
              stroke-width="1.3"
              stroke-dasharray="4 3"
              opacity="0.85"
            />

            <!-- Orange Checkpoint Vertical Dashed Lines + Dots + Numbered Pills (#F97316) -->
            {#each [
              { x: 136, y: 62, n: '1' },
              { x: 250, y: 18, n: '2' },
              { x: 344, y: 96, n: '3' },
            ] as cp (cp.n)}
              <line x1={cp.x} y1={cp.y} x2={cp.x} y2="118" stroke="#F97316" stroke-width="1" stroke-dasharray="3 3" opacity="0.65" />
              <circle cx={cp.x} cy={cp.y} r="3.5" fill="#F97316" stroke="#FFFFFF" stroke-width="1.4" />
              <rect x={cp.x - 6} y={cp.y - 16} width="12" height="11" rx="2" class="fill-sheet" stroke="#F97316" stroke-width="1" />
              <text x={cp.x} y={cp.y - 8} text-anchor="middle" class="fill-ink font-mono text-[7.5px] font-bold">{cp.n}</text>
            {/each}

            <!-- X-axis Distance Labels -->
            <text x="34" y="131" class="fill-ink-muted font-mono text-[7.5px]">0 km</text>
            <text x="136" y="131" text-anchor="middle" class="fill-ink-muted font-mono text-[7.5px]">12.8 km</text>
            <text x="250" y="131" text-anchor="middle" class="fill-ink-muted font-mono text-[7.5px]">22.4 km</text>
            <text x="344" y="131" text-anchor="middle" class="fill-ink-muted font-mono text-[7.5px]">31.2 km</text>
            <text x="390" y="131" text-anchor="end" class="fill-ink-muted font-mono text-[7.5px]">36.4 km</text>
          </svg>

          <!-- Compact Studio Legend Strip (matching ElevationPaceChart footer) -->
          <div class="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-grid-line pt-1.5 font-mono text-[9.5px] text-ink-muted">
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="inline-flex items-center gap-1">
                <span class="inline-block h-0.5 w-3 bg-trail-emerald"></span>
                <span>{localeStore.t('Elev', 'Elevasi')}</span>
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="inline-block h-0 w-3 border-t border-dashed border-ink-muted"></span>
                <span>Pace</span>
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="inline-block h-2 w-2 rounded-full bg-[#F97316]"></span>
                <span>CP</span>
              </span>
            </div>
            <div class="flex items-center gap-1">
              <span class="inline-block h-2 w-2 rounded-sm bg-[#6366F1]"></span>
              <span class="inline-block h-2 w-2 rounded-sm bg-[#0284C7]"></span>
              <span class="inline-block h-2 w-2 rounded-sm bg-[#15803D]"></span>
              <span class="inline-block h-2 w-2 rounded-sm bg-[#F97316]"></span>
              <span class="inline-block h-2 w-2 rounded-sm bg-[#DC2626]"></span>
              <span class="ml-0.5">{localeStore.t('Slope', 'Gradien')}</span>
            </div>
          </div>
        </div>

        <!-- Permanently Dark OLED Lock-Screen / Race-Day Strip (#060E20 per DESIGN.md) -->
        <div class="mt-2.5 flex items-center justify-between gap-3 rounded-md border border-[#334155] bg-[#060E20] px-3.5 py-2 text-[#DAE2FD]">
          <div class="min-w-0">
            <div class="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              OLED LOCK-SCREEN · RACE-DAY MODE
            </div>
            <div class="mt-0.5 truncate font-mono text-[11px] tabular-nums">
              <span class="text-[#94A3B8]">CP1 POS 2</span> · 12.8km · <span class="font-semibold text-white">ETA 09:14</span>
              <span class="mx-1.5 text-[#475569]">|</span>
              <span class="text-[#94A3B8]">CP2 SENARU</span> · <span class="font-semibold text-white">12:45</span>
            </div>
          </div>
          <div class="shrink-0 rounded border border-[#22C55E]/40 bg-[#14532D] px-2.5 py-1 text-center font-mono tabular-nums">
            <div class="text-xs font-bold leading-none text-[#86EFAC]">+34m</div>
            <div class="mt-0.5 text-[8.5px] font-semibold uppercase tracking-wider text-[#86EFAC]">SAFE</div>
          </div>
        </div>
      </div>
    </button>
  </section>

  <!-- 2. Compact Personal Status Bar: Your Race Desk (3 Horizontal Tiles) -->
  <section aria-label={localeStore.t('Your Race Desk', 'Progress Kamu')}>
    <div class="mb-2 flex items-center justify-between gap-2">
      <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('Your Race Desk', 'Progress Kamu')}
      </h2>
      <span class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
        {localeStore.t('Saved Locally', 'Simpan di HP/Browser')}
      </span>
    </div>

    <div class="grid grid-cols-1 gap-3 md:grid-cols-3">
      <!-- Tile 1: Readiness Profile -->
      <button
        type="button"
        onclick={onOpenReadiness}
        class="flex items-center justify-between gap-3 rounded-lg border border-outline-variant bg-sheet px-4 py-3 text-left hover:border-trail-emerald transition-colors duration-100"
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
            </div>
            <div class="font-mono text-[11px] tabular-nums text-ink-muted">
              {profile.baseEffortKmPerHr.toFixed(1)} e-km/h
            </div>
          {:else}
            <div class="mt-0.5 font-sans text-sm font-semibold text-ink">
              {localeStore.t('Not Calibrated', 'Belum Diisi')}
            </div>
            <div class="truncate font-sans text-[11px] text-ink-muted">
              {localeStore.t('Enter ITRA PI, road PR or calibrate GPX', 'Masukin ITRA PI, PR road, atau kalibrasi GPX')}
            </div>
          {/if}
        </div>
        <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald">
          {profile ? localeStore.t('Edit →', 'Ubah →') : localeStore.t('Check →', 'Cek →')}
        </span>
      </button>

      <!-- Tile 2: Resume Last GPX Plan -->
      <div class="flex items-center justify-between gap-3 rounded-lg border border-outline-variant bg-sheet px-4 py-3">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            <span>{localeStore.t('Last GPX Plan', 'Plan GPX Terakhir')}</span>
            {#if savedPlans.length > 0}
              <span class="font-mono font-normal tabular-nums">({savedPlans.length})</span>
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
              {localeStore.t('No Saved Plans', 'Belum Ada Plan')}
            </div>
            <div class="truncate font-sans text-[11px] text-ink-muted">
              {localeStore.t('Pace Studio auto-saves locally', 'Edit di Pace Studio otomatis kesimpen')}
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

      <!-- Tile 3: Next Season Race -->
      <button
        type="button"
        onclick={() => onNavigate('season')}
        class="flex items-center justify-between gap-3 rounded-lg border border-outline-variant bg-sheet px-4 py-3 text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            <span>{localeStore.t('Next Season Race', 'Race Berikutnya')}</span>
            <span class="font-mono font-normal tabular-nums">({seasonRaces.length})</span>
          </div>
          {#if nextSeasonEntry}
            <div class="mt-0.5 flex items-center gap-1.5 min-w-0">
              <span class="shrink-0 rounded-sm bg-summit-orange px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {nextSeasonEntry.seasonRace.priority}
              </span>
              <span class="truncate font-sans text-sm font-semibold text-ink">
                {nextSeasonEntry.race.name}
              </span>
            </div>
            <div class="font-mono text-[11px] tabular-nums text-ink-muted">
              {nextSeasonEntry.category.label} · {nextSeasonEntry.race.startDate}
            </div>
          {:else}
            <div class="mt-0.5 font-sans text-sm font-semibold text-ink">
              {localeStore.t('Empty Season Arc', 'Jadwal Musim Kosong')}
            </div>
            <div class="truncate font-sans text-[11px] text-ink-muted">
              {localeStore.t('Plot A/B/C races & recovery gaps', 'Susun target race A/B/C & jeda recovery')}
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
  </section>

  <!-- 3. Visual Feature Snapshots: Explore Every Tool (6 Shipped Modules in 3x2 / 2x3 Grid) -->
  <section aria-label={localeStore.t('Explore Every Tool', 'Coba Semua Fitur')}>
    <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 class="font-display text-xl font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Explore Every Tool', 'Coba Semua Fitur')}
        </h2>
        <p class="font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Complete Plan → Race → Debrief toolkit — tap any snapshot to launch it directly.',
            'Lengkap dari Plan → Hari H → Bedah Hasil — tap kartu mana aja buat langsung coba.',
          )}
        </p>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      <!-- Snapshot 1: Race Calendar & Reality Check -->
      <button
        type="button"
        onclick={() => onNavigate('calendar')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">calendar_month</span>
            <h3 class="truncate font-sans text-sm font-semibold text-ink">
              {localeStore.t('Race Calendar & Readiness', 'Kalender Race & Kesiapan')}
            </h3>
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Open →', 'Buka →')}
          </span>
        </div>

        <div class="flex flex-1 flex-col justify-between p-4">
          <div class="overflow-hidden rounded-md border border-grid-line bg-sheet-alt/60">
            <div class="divide-y divide-grid-line text-xs">
              <div class="flex items-center justify-between gap-2 bg-sheet px-3 py-2">
                <div class="min-w-0">
                  <div class="truncate font-sans font-semibold text-ink">Rinjani100 · 36K</div>
                  <div class="font-mono text-[10px] tabular-nums text-ink-muted">ITRA 2 · 66 e-km · DNF 18%</div>
                </div>
                <span class="shrink-0 rounded-full bg-status-safe-bg px-2 py-0.5 font-mono text-[10px] font-semibold text-trail-emerald">READY</span>
              </div>
              <div class="flex items-center justify-between gap-2 bg-sheet px-3 py-2">
                <div class="min-w-0">
                  <div class="truncate font-sans font-semibold text-ink">BTS Ultra · 70K</div>
                  <div class="font-mono text-[10px] tabular-nums text-ink-muted">UTMB 100K · 102 e-km</div>
                </div>
                <span class="shrink-0 rounded-full bg-status-caution-bg px-2 py-0.5 font-mono text-[10px] font-semibold text-status-caution">STRETCH</span>
              </div>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              `Filter ${catalog.length > 0 ? `${catalog.length}+` : '40+'} Indonesia & Asia races by ITRA/UTMB, Effort-KM, DNF%, Similar Courses, and personal COT risk.`,
              `Filter ${catalog.length > 0 ? `${catalog.length}+` : '40+'} race Indonesia & Asia dari ITRA/UTMB, Effort-KM, DNF%, Jalur Serupa, sampai seberapa aman COT buat kamu.`,
            )}
          </p>
        </div>
      </button>

      <!-- Snapshot 2: GPX Pace Studio -->
      <button
        type="button"
        onclick={() => onNavigate('studio')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">route</span>
            <h3 class="truncate font-sans text-sm font-semibold text-ink">GPX Pace Studio</h3>
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Open →', 'Buka →')}
          </span>
        </div>

        <div class="flex flex-1 flex-col justify-between p-4">
          <div class="rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
            <div class="space-y-1.5 font-mono text-[11px] tabular-nums">
              <div class="flex items-center justify-between text-[9.5px] uppercase tracking-wider text-ink-muted">
                <span>SPLIT</span>
                <span>ETA</span>
                <span>COT</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="font-semibold text-ink">AS1 Pos 2</span>
                <span class="text-ink-muted">09:14</span>
                <span class="font-semibold text-trail-emerald">+42m</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="font-semibold text-ink">AS2 Crater</span>
                <span class="text-ink-muted">12:45</span>
                <span class="font-semibold text-status-caution">+14m</span>
              </div>
            </div>

            <div class="mt-2 flex flex-wrap items-center gap-1 border-t border-grid-line pt-1.5 font-mono text-[9.5px] tabular-nums">
              <span class="rounded-sm bg-status-safe-bg px-1.5 py-0.5 font-semibold text-trail-emerald">3D Flythrough</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5 text-ink-muted">.fit/.tcx</span>
              <span class="rounded-sm bg-status-caution-bg px-1.5 py-0.5 font-semibold text-status-caution">600mg Na</span>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              '2D/3D Hybrid map & flythrough, .gpx/.fit/.tcx watch intake, Leg Stepper, fullscreen chart, COT roadbook, fueling & Open-Meteo weather.',
              'Peta 2D/3D Hybrid & flythrough, import .gpx/.fit/.tcx, Leg Stepper, grafik fullscreen, roadbook COT, nutrisi/garam & cuaca Open-Meteo.',
            )}
          </p>
        </div>
      </button>

      <!-- Snapshot 3: Compare Races & GPX -->
      <button
        type="button"
        onclick={() => onNavigate('compare')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">compare_arrows</span>
            <h3 class="truncate font-sans text-sm font-semibold text-ink">
              {localeStore.t('Compare Races & GPX', 'Bandingin Race & GPX')}
            </h3>
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Compare →', 'Bandingin →')}
          </span>
        </div>

        <div class="flex flex-1 flex-col justify-between p-4">
          <div class="rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
            <svg viewBox="0 0 220 56" class="h-14 w-full" aria-hidden="true">
              <line x1="4" y1="50" x2="216" y2="50" stroke="currentColor" stroke-opacity="0.16" />
              <path
                d="M6 46 L38 36 L72 24 L106 32 L138 10 L172 30 L214 46 L214 50 L6 50 Z"
                fill="#15803D"
                fill-opacity="0.15"
              />
              <path
                d="M6 46 L38 36 L72 24 L106 32 L138 10 L172 30 L214 46"
                fill="none"
                stroke="#15803D"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M6 46 L44 42 L82 32 L118 22 L154 16 L186 36 L214 45"
                fill="none"
                stroke="#EA580C"
                stroke-width="2"
                stroke-dasharray="4 2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <div class="mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-grid-line pt-1.5 font-mono text-[10px] tabular-nums">
              <span class="text-trail-emerald font-semibold">Rinjani 36K</span>
              <span class="text-ink-muted">vs</span>
              <span class="text-summit-orange font-semibold">Bromo 50K</span>
              <span class="rounded-sm bg-status-safe-bg px-1.5 py-0.5 font-semibold text-trail-emerald">+850m D+</span>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              'Overlay two official races or uploaded GPX files to compare elevation curves, Effort-KM, steepness, and COT tightness.',
              'Bandingin dua race resmi atau file GPX sebelah-sebelahan — cek profil tanjakan, Effort-KM, kecuraman, dan seberapa ketat COT-nya.',
            )}
          </p>
        </div>
      </button>

      <!-- Snapshot 4: Offline Race-Day Companion Mode (/race-day) -->
      <button
        type="button"
        onclick={() => onNavigate('race-day')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">timer</span>
            <h3 class="truncate font-sans text-sm font-semibold text-ink">
              {localeStore.t('Offline Race-Day Mode', 'Mode Hari H Offline')}
            </h3>
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Launch →', 'Gas →')}
          </span>
        </div>

        <div class="flex flex-1 flex-col justify-between p-4">
          <div class="rounded-md border border-[#334155] bg-[#060E20] p-2.5 text-[#DAE2FD]">
            <div class="flex items-center justify-between font-mono text-[10px]">
              <span class="inline-flex items-center gap-1 text-[#86EFAC]">
                <span class="h-1.5 w-1.5 rounded-full bg-[#22C55E]"></span>
                LIVE · OLED
              </span>
              <span class="tabular-nums text-[#94A3B8]">GPS SNAP</span>
            </div>
            <div class="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
              <span class="text-lg font-bold text-white">04:18:22</span>
              <span class="rounded bg-[#14532D] px-1.5 py-0.5 text-[10px] font-bold text-[#86EFAC]">−6m AHEAD</span>
            </div>
            <div class="mt-1.5 flex items-center justify-between border-t border-[#1E293B] pt-1.5 font-mono text-[10px] text-[#94A3B8]">
              <span>Next: AS2 Pelawangan</span>
              <span class="text-white font-semibold">Check-In ✓</span>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              'Battery-saving OLED companion with live elapsed clock, 1-tap CP check-in, rest timer, offline corridor map cache & GPS snap.',
              'Mode layar gelap OLED hemat baterai buat di jalur: timer jalan terus, check-in WS sekali tap, timer istirahat, peta offline & GPS snap.',
            )}
          </p>
        </div>
      </button>

      <!-- Snapshot 5: Post-Race Debrief (/debrief) -->
      <button
        type="button"
        onclick={() => onNavigate('debrief')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">analytics</span>
            <h3 class="truncate font-sans text-sm font-semibold text-ink">
              {localeStore.t('Post-Race Debrief', 'Bedah Hasil Race')}
            </h3>
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Debrief →', 'Bedah →')}
          </span>
        </div>

        <div class="flex flex-1 flex-col justify-between p-4">
          <div class="rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
            <svg viewBox="0 0 220 52" class="h-12 w-full" aria-hidden="true">
              <!-- Zero baseline (On Plan) -->
              <line x1="6" y1="26" x2="214" y2="26" stroke="currentColor" stroke-opacity="0.28" stroke-dasharray="3 3" />
              <!-- Actual vs Plan Delta Curve -->
              <path
                d="M6 26 L44 20 L86 16 L128 24 L170 36 L214 32"
                fill="none"
                stroke="#EA580C"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <circle cx="86" cy="16" r="2.8" fill="#15803D" />
              <circle cx="170" cy="36" r="2.8" fill="#DC2626" />
              <text x="86" y="10" text-anchor="middle" fill="#15803D" class="font-mono text-[7.5px] font-bold">−5m</text>
              <text x="170" y="48" text-anchor="middle" fill="#DC2626" class="font-mono text-[7.5px] font-bold">+11m</text>
            </svg>
            <div class="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-grid-line pt-1.5 font-mono text-[9.5px] tabular-nums">
              <span class="rounded-sm bg-status-safe-bg px-1.5 py-0.5 font-semibold text-trail-emerald">VAM 640 m/h</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5 text-ink-muted">Plan vs Actual</span>
              <span class="rounded-sm bg-status-caution-bg px-1.5 py-0.5 font-semibold text-status-caution">Fade −9%</span>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              'Compare your recorded .fit/.gpx against your saved plan for per-leg time deltas, VAM decay, rest analysis, and personal grade calibration.',
              'Bandingin rekaman .fit/.gpx sama plan awal kamu — lihat selisih waktu tiap leg, drop VAM, lama istirahat & kalibrasi kurva nanjak pribadi.',
            )}
          </p>
        </div>
      </button>

      <!-- Snapshot 6: Season Arc & Race-Day Exports -->
      <button
        type="button"
        onclick={() => onNavigate('season')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">explore</span>
            <h3 class="truncate font-sans text-sm font-semibold text-ink">
              {localeStore.t('Season Arc & Exports', 'Jadwal Musim & Export')}
            </h3>
          </div>
          <span class="shrink-0 font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Plan →', 'Susun →')}
          </span>
        </div>

        <div class="flex flex-1 flex-col justify-between p-4">
          <div class="rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
            <div class="grid grid-cols-12 items-end gap-1 h-12">
              {#each SEASON_PREVIEW_MONTHS as item, idx (idx)}
                <div class="flex h-full flex-col items-center justify-end gap-0.5">
                  {#if item.badge}
                    <span
                      class="rounded-sm px-0.5 font-mono text-[8px] font-bold leading-tight text-white {item.tone === 'a'
                        ? 'bg-trail-emerald'
                        : item.tone === 'b'
                          ? 'bg-summit-orange'
                          : 'bg-ink-muted'}"
                    >
                      {item.badge}
                    </span>
                  {/if}
                  <div
                    class="w-full rounded-t-sm {item.tone === 'a'
                      ? 'bg-trail-emerald'
                      : item.tone === 'b'
                        ? 'bg-summit-orange'
                        : item.tone === 'build'
                          ? 'bg-trail-emerald/35'
                          : 'bg-grid-line'}"
                    style="height: {Math.round(item.h * 0.34)}px"
                  ></div>
                  <span class="font-mono text-[8px] text-ink-muted">{item.m}</span>
                </div>
              {/each}
            </div>

            <div class="mt-2 flex flex-wrap items-center gap-1 border-t border-grid-line pt-1.5 font-mono text-[9.5px] text-ink">
              <span class="rounded-sm border border-[#334155] bg-[#060E20] px-1.5 py-0.5 text-[#86EFAC]">OLED PNG</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5">A6 Card</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5">Wristband</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5">#crew=</span>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              'Plot 12-month A/B/C races with recovery warnings, manage saved GPX plans, and export OLED PNGs, print cards, Watch GPX, or crew links.',
              'Atur jadwal race A/B/C setahun penuh biar gak overtraining, kelola plan GPX, dan export wallpaper OLED, kartu cetak, GPX jam, atau link crew.',
            )}
          </p>
        </div>
      </button>
    </div>
  </section>

  <!-- 4. Actionable Row: Next GPX-Ready Races + Q&A Accordion -->
  <section class="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
    <!-- Left: Next GPX-Ready Races -->
    <div class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
      <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
        <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Next GPX-Ready Races', 'Race Terdekat (Ada GPX Resmi)')}
        </h2>
        <button
          type="button"
          onclick={() => onNavigate('calendar')}
          class="font-sans text-xs font-semibold text-trail-emerald hover:underline"
        >
          {localeStore.t('View All →', 'Lihat Semua →')}
        </button>
      </div>

      {#if featuredUpcomingRaces.length > 0}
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
                  {localeStore.t('Plan GPX →', 'Atur Pace →')}
                </button>
              </div>
            {/if}
          {/each}
        </div>
      {:else}
        <div class="p-4 sm:p-5 font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Browse the Race Calendar to inspect upcoming Indonesia & Asia trail races with official GPX tracks.',
            'Cek Kalender Race buat lihat jadwal lomba trail Indonesia & Asia yang udah ada GPX resminya.',
          )}
        </div>
      {/if}
    </div>

    <!-- Right: Q&A Accordion -->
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
  </section>

  <!-- 5. Visual Telemetry Infographic: How the Pacing Engine Works + Data Sources -->
  <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
      <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('How the Pacing Engine Works', 'Cara Hitung Pace di TrailArc')}
      </h2>
      <span class="font-sans text-xs text-ink-muted">
        {localeStore.t('Four mathematical layers built into every GPX trace', '4 tahap hitungan otomatis di setiap file GPX')}
      </span>
    </div>

    <div class="grid grid-cols-1 divide-y divide-grid-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
      <!-- Stage 1: GPX Resampling -->
      <div class="p-4 sm:border-b sm:border-r lg:border-b-0 lg:border-r-0 border-grid-line">
        <div class="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
          <span>01 · GPX</span>
          <span class="text-ink-muted">Web Worker</span>
        </div>
        <h3 class="mt-1 font-sans text-xs font-semibold text-ink">
          {localeStore.t('100m Resample & Smooth', 'Rapihin Titik GPX (100m)')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <svg viewBox="0 0 180 42" class="h-9 w-full" aria-hidden="true">
            <polyline points="8,32 24,18 38,28 54,12 72,22" fill="none" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="2 2" />
            <path d="M84 21 L98 21" stroke="#15803D" stroke-width="1.5" />
            <polygon points="98,18 104,21 98,24" fill="#15803D" />
            <polyline points="112,30 128,24 144,18 160,15 174,12" fill="none" stroke="#15803D" stroke-width="2" stroke-linecap="round" />
            <circle cx="112" cy="30" r="2.2" fill="#15803D" />
            <circle cx="128" cy="24" r="2.2" fill="#15803D" />
            <circle cx="144" cy="18" r="2.2" fill="#15803D" />
            <circle cx="160" cy="15" r="2.2" fill="#15803D" />
            <circle cx="174" cy="12" r="2.2" fill="#15803D" />
          </svg>
        </div>
        <p class="mt-2 font-sans text-[11px] leading-relaxed text-ink-muted">
          {localeStore.t(
            'Uniform 100m Haversine nodes + 200m moving-average elevation filter removes GPS jitter.',
            'Titik GPX dirapihin tiap 100m + elevasi dihalusin tiap 200m biar GPS ngaco gak bikin nanjak palsu.',
          )}
        </p>
      </div>

      <!-- Stage 2: Minetti (2002) GAP -->
      <div class="p-4 sm:border-b lg:border-b-0 border-grid-line">
        <div class="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
          <span>02 · GAP</span>
          <span class="text-ink-muted">Minetti (2002)</span>
        </div>
        <h3 class="mt-1 font-sans text-xs font-semibold text-ink">
          {localeStore.t('Grade Metabolic Cost', 'Beban Tanjakan & Turunan')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <div class="flex h-9 items-end gap-1">
            <div class="flex-1 rounded-t-sm bg-[#6366F1]" style="height: 36%"></div>
            <div class="flex-1 rounded-t-sm bg-[#0284C7]" style="height: 28%"></div>
            <div class="flex-1 rounded-t-sm bg-[#15803D]" style="height: 46%"></div>
            <div class="flex-1 rounded-t-sm bg-[#F97316]" style="height: 74%"></div>
            <div class="flex-1 rounded-t-sm bg-[#DC2626]" style="height: 96%"></div>
          </div>
          <div class="mt-1 flex justify-between font-mono text-[8.5px] text-ink-muted">
            <span>−12%</span>
            <span>0%</span>
            <span>+12%</span>
            <span>+30%</span>
          </div>
        </div>
        <p class="mt-2 font-sans text-[11px] leading-relaxed text-ink-muted">
          {localeStore.t(
            'Polynomial slope cost (−45% to +45%) + downhill quad-braking & personal VAM calibration.',
            'Hitung tenaga nanjak/turun (−45% s.d. +45%), efek ngerem pas turunan curam & kalibrasi VAM pribadi.',
          )}
        </p>
      </div>

      <!-- Stage 3: Bassett (1999) Altitude -->
      <div class="p-4 sm:border-r lg:border-r-0 border-grid-line">
        <div class="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
          <span>03 · ALTITUDE</span>
          <span class="text-ink-muted">Bassett (1999)</span>
        </div>
        <h3 class="mt-1 font-sans text-xs font-semibold text-ink">
          {localeStore.t('>1,500m Hypoxia Penalty', 'Efek Ketinggian >1.500m')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <svg viewBox="0 0 180 42" class="h-9 w-full" aria-hidden="true">
            <line x1="10" y1="36" x2="172" y2="36" stroke="currentColor" stroke-opacity="0.18" />
            <line x1="68" y1="6" x2="68" y2="36" stroke="#EA580C" stroke-opacity="0.5" stroke-dasharray="2 2" />
            <path d="M12 10 L68 10 Q120 14 170 32" fill="none" stroke="#15803D" stroke-width="2" stroke-linecap="round" />
            <text x="68" y="34" text-anchor="middle" fill="#EA580C" class="font-mono text-[7.5px] font-semibold">1,500m</text>
            <text x="170" y="25" text-anchor="end" class="fill-ink-muted font-mono text-[7.5px]">VO2max ↓</text>
          </svg>
        </div>
        <p class="mt-2 font-sans text-[11px] leading-relaxed text-ink-muted">
          {localeStore.t(
            'Models aerobic slowdown above 1,500m for lowland vs. acclimatized runners + fatigue drift.',
            'Ngitung drop napas di atas 1.500 mdpl buat pelari dataran rendah vs yang udah biasa di gunung + fatigue drift.',
          )}
        </p>
      </div>

      <!-- Stage 4: COT Safety Scale -->
      <div class="p-4">
        <div class="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
          <span>04 · COT</span>
          <span class="text-ink-muted">COT − ETD</span>
        </div>
        <h3 class="mt-1 font-sans text-xs font-semibold text-ink">
          {localeStore.t('Cutoff Safety Margins', 'Batas Aman COT')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <div class="grid grid-cols-3 gap-1 text-center font-mono text-[9.5px] font-bold">
            <div class="rounded-sm bg-trail-emerald py-1.5 text-white">≥ +20m</div>
            <div class="rounded-sm bg-summit-orange py-1.5 text-white">0–20m</div>
            <div class="rounded-sm bg-danger-red py-1.5 text-white">&lt; 0m</div>
          </div>
          <div class="mt-1 grid grid-cols-3 gap-1 text-center font-sans text-[9px] font-semibold uppercase">
            <span class="text-trail-emerald">{localeStore.t('Safe', 'Aman')}</span>
            <span class="text-status-caution">{localeStore.t('Tight', 'Mepet')}</span>
            <span class="text-danger-red">{localeStore.t('Missed', 'Lewat')}</span>
          </div>
        </div>
        <p class="mt-2 font-sans text-[11px] leading-relaxed text-ink-muted">
          {localeStore.t(
            'Evaluates departure time (ETA + rest) against official cut-offs + Riegel road-to-trail PI.',
            'Bandingin jam keluar WS (ETA + istirahat) sama COT resmi + estimasi PI dari PR lari jalan raya.',
          )}
        </p>
      </div>
    </div>

    <!-- Compact Data Sources Attribution Footer -->
    <div class="grid grid-cols-1 gap-2 border-t border-grid-line bg-sheet-alt px-4 py-3 sm:grid-cols-2 lg:grid-cols-4 sm:px-5 font-sans text-[11px] text-ink-muted">
      <div>
        <strong class="text-ink">{localeStore.t('Race Catalog:', 'Data Race:')}</strong>
        {localeStore.t(' Official Organizers, ITRA & UTMB', ' Race Director resmi, ITRA & UTMB')}
      </div>
      <div>
        <strong class="text-ink">{localeStore.t('GPX Tracks:', 'File GPX:')}</strong>
        {localeStore.t(' Official organizer files or local upload', ' File resmi panitia atau upload sendiri')}
      </div>
      <div>
        <strong class="text-ink">{localeStore.t('Weather:', 'Cuaca:')}</strong>
        {localeStore.t(' Open-Meteo hourly alpine forecast', ' Prakiraan cuaca gunung per jam Open-Meteo')}
      </div>
      <div>
        <strong class="text-ink">{localeStore.t('Maps:', 'Peta:')}</strong>
        {localeStore.t(' OpenTopoMap & Esri via MapLibre GL', ' OpenTopoMap & Esri via MapLibre GL')}
      </div>
    </div>
  </section>

  <!-- 6. Product Roadmap (Positioned right above the Disclaimer card · Pre-1.0 v0.x SemVer) -->
  <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
      <div>
        <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Product Roadmap', 'Roadmap Pengembangan')}
        </h2>
      </div>
      <a
        href="https://github.com/rizafu/TrailArc"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-trail-emerald hover:underline"
      >
        <span>github.com/rizafu/TrailArc</span>
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">open_in_new</span>
      </a>
    </div>

    <div class="grid grid-cols-1 divide-y divide-grid-line lg:grid-cols-3 lg:divide-x lg:divide-y-0">
      {#each ROADMAP_COLUMNS as col (col.id)}
        <div class="p-4 sm:p-5">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-sans text-sm font-semibold text-ink">{col.title}</h3>
            <span
              class="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider {col.accent === 'emerald'
                ? 'border-trail-emerald/40 bg-status-safe-bg text-trail-emerald'
                : col.accent === 'orange'
                  ? 'border-summit-orange/40 bg-status-caution-bg text-status-caution'
                  : 'border-grid-line bg-sheet-alt text-ink-muted'}"
            >
              {col.badge}
            </span>
          </div>

          <ul class="mt-3 space-y-2 font-sans text-xs leading-relaxed text-ink-muted">
            {#each col.items as item (item)}
              <li class="flex items-start gap-2">
                <span
                  class="material-symbols-outlined mt-0.5 shrink-0 text-[15px] {col.accent === 'emerald'
                    ? 'text-trail-emerald'
                    : col.accent === 'orange'
                      ? 'text-summit-orange'
                      : 'text-ink-muted'}"
                  aria-hidden="true"
                >
                  {col.accent === 'emerald' ? 'check_circle' : col.accent === 'orange' ? 'schedule' : 'radio_button_unchecked'}
                </span>
                <span>{item}</span>
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>

    <div class="border-t border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5 font-sans text-[11px] text-ink-muted">
      <strong class="text-ink">{localeStore.t('Our Promise:', 'Komitmen TrailArc:')}</strong>
      {localeStore.t(
        ' Every release stays 100% static, zero-backend, free, and zero-login — your GPX files and plans always stay on your device.',
        ' Tiap update bakal tetap 100% gratis, tanpa login, dan tanpa server — file GPX & plan kamu selalu aman di perangkat sendiri.',
      )}
    </div>
  </section>

  <!-- 7. Trust, Disclaimer & Legal Footer -->
  <footer class="rounded-lg border border-outline-variant bg-sheet-alt px-4 py-3.5 sm:px-5">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p class="max-w-2xl font-sans text-xs leading-relaxed text-ink-muted">
        <strong class="text-ink">{localeStore.t('Safety & Data Disclaimer:', 'Catatan Penting & Disclaimer:')}</strong>
        {localeStore.t(
          'TrailArc is an independent planning aid. Official race briefings, organizer cut-off times, mandatory gear lists, and mountain weather conditions always take precedence.',
          'TrailArc cuma alat bantu bikin rencana. Race briefing resmi, COT panitia, mandatory gear, dan kondisi cuaca di gunung tetap jadi patokan utama.',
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
          {localeStore.t('Full Disclaimer', 'Disclaimer')}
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
