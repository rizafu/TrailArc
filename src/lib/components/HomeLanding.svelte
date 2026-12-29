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

  const ROADMAP_COLUMNS = $derived([
    {
      id: 'shipped',
      badge: localeStore.t('Live · v3.1', 'Aktif · v3.1'),
      title: localeStore.t('Shipped Now', 'Sudah Dirilis'),
      accent: 'emerald' as const,
      items: [
        localeStore.t(
          'Indonesia & Asia Race Calendar with ITRA/UTMB, DNF%, Effort-KM & Readiness check',
          'Kalender Lomba Indonesia & Asia dengan ITRA/UTMB, DNF%, Effort-KM & cek kesiapan',
        ),
        localeStore.t(
          'GPX Pace Studio: 2D/3D Map, Minetti GAP + >1,500m altitude, COT alerts, 7-bucket grade & top climbs',
          'GPX Pace Studio: Peta 2D/3D, Minetti GAP + ketinggian >1.500m, peringatan COT, distribusi gradien & tanjakan utama',
        ),
        localeStore.t(
          'Side-by-side Race & GPX Compare + 12-Month Season Arc with recovery gap checks',
          'Bandingkan Lomba & GPX berdampingan + Musim Lomba 12 bulan dengan cek jeda pemulihan',
        ),
        localeStore.t(
          'Export Studio: OLED Lock-Screen PNG, A6 Vest Card, Pace Wristband, Watch GPX & #crew=/#plan=/#season= links',
          'Export Studio: OLED Lock-Screen PNG, Kartu Vest A6, Pace Wristband, GPX Jam & tautan #crew=/#plan=/#season=',
        ),
      ],
    },
    {
      id: 'next',
      badge: localeStore.t('Next · v3.2', 'Berikutnya · v3.2'),
      title: localeStore.t('In Development', 'Sedang Dikembangkan'),
      accent: 'orange' as const,
      items: [
        localeStore.t(
          'Multi-format watch file import (.fit, .tcx, .gz, .zip) parsed locally in Web Worker',
          'Impor multi-format file jam (.fit, .tcx, .gz, .zip) diproses lokal di Web Worker',
        ),
        localeStore.t(
          'Recorded activity telemetry: moving vs. elapsed GAP, climbing VAM (m/hr) & descent rate',
          'Telemetri aktivitas rekaman: GAP bergerak vs. total, VAM tanjakan (m/jam) & laju turunan',
        ),
        localeStore.t(
          'Similar Courses ("Jalur Serupa") recommendations + chart leg stepper & mobile landscape view',
          'Rekomendasi Jalur Serupa + navigasi per-leg di grafik & mode lanskap mobile',
        ),
        localeStore.t(
          'Climate-hinted fueling presets (Cool / Warm / Hot) + collapsible hour-by-hour intake schedule',
          'Preset nutrisi berbasis cuaca (Sejuk / Hangat / Panas) + jadwal asupan per jam',
        ),
      ],
    },
    {
      id: 'future',
      badge: localeStore.t('Planned · v4.0', 'Terencana · v4.0'),
      title: localeStore.t('Future Major', 'Rilis Besar Berikutnya'),
      accent: 'slate' as const,
      items: [
        localeStore.t(
          'Post-race "Plan vs. Actual" Debrief comparing recorded .fit/.gpx against your saved plan',
          'Bedah Hasil pasca-lomba ("Rencana vs. Aktual") membandingkan .fit/.gpx dengan rencana tersimpan',
        ),
        localeStore.t(
          'Personal Grade & VAM Curve Calibration derived locally from 1–3 past trail recordings',
          'Kalibrasi Kurva Gradien & VAM pribadi dari 1–3 rekaman lari trail sebelumnya',
        ),
        localeStore.t(
          'Offline Race-Day Companion Mode ("Mode Hari H") with live elapsed clock & CP ahead/behind delta',
          'Mode Hari H offline hemat baterai dengan timer berjalan & selisih waktu tiap checkpoint',
        ),
        localeStore.t(
          '3D Terrain Route Flythrough along mountain ridges with telemetry HUD overlay',
          'Animasi 3D Terrain Flythrough menyusuri punggungan gunung dengan HUD telemetri',
        ),
      ],
    },
  ]);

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
  <!-- 1. Asymmetric Hero + Live Telemetry Product Snapshot -->
  <section class="grid grid-cols-1 gap-6 lg:grid-cols-[1.08fr_1.02fr] lg:items-center">
    <div class="pt-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-trail-emerald">
        <span>{localeStore.t('100% Free · Zero Login · Offline-First', '100% Gratis · Tanpa Login · Siap Offline')}</span>
        {#if catalog.length > 0}
          <span class="font-normal text-ink-muted tabular-nums">
            · {catalog.length} {localeStore.t('Races', 'Lomba')} · {catalogGpxCount} {localeStore.t('Official GPX', 'GPX Resmi')}
          </span>
        {/if}
      </div>

      <h1 class="mt-2 font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight leading-[0.96] text-ink">
        {#if localeStore.isId}
          Rencanakan Ultra.<br />Taklukkan Setiap COT.
        {:else}
          Plan Your Ultra.<br />Beat Every Cutoff.
        {/if}
      </h1>

      <p class="mt-3 max-w-xl font-sans text-sm sm:text-[15px] leading-relaxed text-ink-muted">
        {localeStore.t(
          'Open-source ultramarathon & trail race planner for Indonesian & Asian runners, crews, and first-time ultra finishers. Load any GPX, compute grade & altitude splits, check cut-off margins, and export weatherproof race-day cards — 100% locally in your browser.',
          'Perencana lari trail & ultramarathon open-source untuk pelari Indonesia & Asia, kru pendukung, dan finisher ultra pemula. Muat GPX apa saja, hitung split berbasis gradien & ketinggian, cek margin COT, dan ekspor kartu hari-H — 100% lokal di browser Anda.',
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

      <div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-ink-muted">
        <span>{localeStore.t('100m resampled GPX', 'Resampling GPX 100m')}</span>
        <span aria-hidden="true">·</span>
        <span>Minetti GAP + &gt;1,500m</span>
        <span aria-hidden="true">·</span>
        <span>{localeStore.t('Offline PWA & local save', 'PWA offline & simpan lokal')}</span>
      </div>
    </div>

    <!-- Right: Interactive Telemetry Hero Snapshot (Elevation/Grade + Docked OLED Lock-Screen Preview) -->
    <button
      type="button"
      onclick={() => onNavigate('studio')}
      aria-label={localeStore.t('Open GPX Pace Studio preview', 'Buka pratinjau GPX Pace Studio')}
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

      <div class="p-4">
        <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
          <span>DIST <strong class="text-ink">36.4 km</strong> · EFFORT <strong class="text-ink">66.4</strong> · GAP <strong class="text-trail-emerald">7:42 /km</strong></span>
          <span class="text-[10px] uppercase tracking-wider text-trail-emerald group-hover:underline">
            {localeStore.t('Try Studio →', 'Coba Studio →')}
          </span>
        </div>

        <!-- Crisp Cartographic Elevation & Slope-Segment SVG -->
        <div class="mt-2.5 rounded-md border border-grid-line bg-sheet-alt/70 p-2.5">
          <svg
            viewBox="0 0 420 132"
            class="h-28 sm:h-32 w-full"
            role="img"
            aria-label={localeStore.t('Sample elevation and grade-colored pace profile', 'Contoh grafik elevasi dan gradien pace')}
          >
            <defs>
              <linearGradient id="taHeroSlopeFill" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#15803D" stop-opacity="0.22" />
                <stop offset="28%" stop-color="#D97706" stop-opacity="0.24" />
                <stop offset="56%" stop-color="#DC2626" stop-opacity="0.26" />
                <stop offset="76%" stop-color="#EA580C" stop-opacity="0.22" />
                <stop offset="100%" stop-color="#15803D" stop-opacity="0.20" />
              </linearGradient>
              <linearGradient id="taHeroSlopeStroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#15803D" />
                <stop offset="30%" stop-color="#D97706" />
                <stop offset="55%" stop-color="#DC2626" />
                <stop offset="76%" stop-color="#EA580C" />
                <stop offset="100%" stop-color="#15803D" />
              </linearGradient>
            </defs>

            <!-- Horizontal elevation gridlines -->
            <line x1="34" y1="22" x2="412" y2="22" stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="2 3" />
            <line x1="34" y1="54" x2="412" y2="54" stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="2 3" />
            <line x1="34" y1="86" x2="412" y2="86" stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="2 3" />
            <line x1="34" y1="112" x2="412" y2="112" stroke="currentColor" stroke-opacity="0.2" />

            <!-- Y-axis elevation labels -->
            <text x="30" y="25" text-anchor="end" class="fill-ink-muted font-mono text-[8px]">2,640m</text>
            <text x="30" y="57" text-anchor="end" class="fill-ink-muted font-mono text-[8px]">1,800m</text>
            <text x="30" y="89" text-anchor="end" class="fill-ink-muted font-mono text-[8px]">1,150m</text>

            <!-- >1,500m Hypoxia threshold band -->
            <line x1="34" y1="67" x2="412" y2="67" stroke="#EA580C" stroke-opacity="0.35" stroke-dasharray="4 3" />
            <text x="410" y="64" text-anchor="end" fill="#EA580C" class="font-mono text-[7.5px] font-semibold">&gt;1,500m</text>

            <!-- Elevation Area & Slope-Colored Line -->
            <path
              d="M36 108 L64 102 L95 92 L122 76 L146 60 L172 68 L198 44 L220 50 L248 22 L276 42 L306 58 L334 74 L362 66 L390 94 L410 104 L410 112 L36 112 Z"
              fill="url(#taHeroSlopeFill)"
            />
            <path
              d="M36 108 L64 102 L95 92 L122 76 L146 60 L172 68 L198 44 L220 50 L248 22 L276 42 L306 58 L334 74 L362 66 L390 94 L410 104"
              fill="none"
              stroke="url(#taHeroSlopeStroke)"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />

            <!-- Checkpoint pins -->
            <circle cx="146" cy="60" r="3.2" fill="#15803D" stroke="#FFFFFF" stroke-width="1.2" />
            <text x="146" y="51" text-anchor="middle" class="fill-ink font-sans text-[8px] font-semibold">Pos 2</text>

            <circle cx="248" cy="22" r="3.5" fill="#DC2626" stroke="#FFFFFF" stroke-width="1.2" />
            <text x="248" y="13" text-anchor="middle" class="fill-ink font-sans text-[8px] font-semibold">Pelawangan</text>

            <circle cx="410" cy="104" r="3" fill="#15803D" stroke="#FFFFFF" stroke-width="1.2" />

            <!-- X-axis km labels -->
            <text x="36" y="124" class="fill-ink-muted font-mono text-[8px]">0 km</text>
            <text x="146" y="124" text-anchor="middle" class="fill-ink-muted font-mono text-[8px]">12.8 km</text>
            <text x="248" y="124" text-anchor="middle" class="fill-ink-muted font-mono text-[8px]">22.4 km</text>
            <text x="410" y="124" text-anchor="end" class="fill-ink-muted font-mono text-[8px]">36.4 km</text>
          </svg>
        </div>

        <!-- Permanently Dark OLED Lock-Screen Preview Bar (#060E20 per DESIGN.md) -->
        <div class="mt-2.5 flex items-center justify-between gap-3 rounded-md border border-[#334155] bg-[#060E20] px-3.5 py-2.5 text-[#DAE2FD]">
          <div class="min-w-0">
            <div class="flex items-center gap-2 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              <span>OLED LOCK-SCREEN · 9:19.5</span>
            </div>
            <div class="mt-1 space-y-0.5 font-mono text-[11px] tabular-nums">
              <div class="truncate">
                <span class="text-[#94A3B8]">CP1 POS 2</span> · 12.8km · <span class="text-white font-semibold">ETA 09:14</span>
              </div>
              <div class="truncate">
                <span class="text-[#94A3B8]">CP2 SENARU</span> · 22.4km · <span class="text-white font-semibold">ETA 12:45</span>
              </div>
            </div>
          </div>
          <div class="shrink-0 rounded border border-[#22C55E]/40 bg-[#14532D] px-2.5 py-1.5 text-center font-mono tabular-nums">
            <div class="text-sm font-bold leading-none text-[#86EFAC]">+34m</div>
            <div class="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#86EFAC]">SAFE</div>
          </div>
        </div>
      </div>
    </button>
  </section>

  <!-- 2. Compact Personal Status Bar: Your Race Desk (3 Horizontal Tiles) -->
  <section aria-label={localeStore.t('Your Race Desk', 'Meja Lomba Anda')}>
    <div class="mb-2 flex items-center justify-between gap-2">
      <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('Your Race Desk', 'Meja Lomba Anda')}
      </h2>
      <span class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-trail-emerald">
        {localeStore.t('Saved Locally', 'Tersimpan Lokal')}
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
              {localeStore.t('Not Calibrated', 'Belum Dikalibrasi')}
            </div>
            <div class="truncate font-sans text-[11px] text-ink-muted">
              {localeStore.t('Enter ITRA PI or road PR', 'Isi ITRA PI atau PR jalan raya')}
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
            <span>{localeStore.t('Last GPX Plan', 'Rencana GPX Terakhir')}</span>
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
              {localeStore.t('No Saved Plans', 'Belum Ada Rencana')}
            </div>
            <div class="truncate font-sans text-[11px] text-ink-muted">
              {localeStore.t('Pace Studio auto-saves locally', 'Pace Studio otomatis simpan lokal')}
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
            <span>{localeStore.t('Next Season Race', 'Lomba Musim Berikutnya')}</span>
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
              {localeStore.t('Empty Season Arc', 'Musim Masih Kosong')}
            </div>
            <div class="truncate font-sans text-[11px] text-ink-muted">
              {localeStore.t('Plot A/B/C races & recovery gaps', 'Susun lomba A/B/C & jeda pulih')}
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

  <!-- 3. Visual Feature Snapshots: Explore Every Tool (2x2 Bento Grid) -->
  <section aria-label={localeStore.t('Explore Every Tool', 'Jelajahi Setiap Fitur')}>
    <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 class="font-display text-xl font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Explore Every Tool', 'Jelajahi Setiap Fitur')}
        </h2>
        <p class="font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Four connected modules — tap any snapshot to launch it directly.',
            'Empat modul terhubung — ketuk pratinjau mana saja untuk langsung membukanya.',
          )}
        </p>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <!-- Snapshot 1: Race Calendar & Reality Check -->
      <button
        type="button"
        onclick={() => onNavigate('calendar')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">calendar_month</span>
            <h3 class="font-sans text-sm font-semibold text-ink">
              {localeStore.t('Race Calendar & Reality Check', 'Kalender Lomba & Cek Kesiapan')}
            </h3>
          </div>
          <span class="font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Open →', 'Buka →')}
          </span>
        </div>

        <div class="p-4">
          <!-- Mini Calendar Table Snapshot -->
          <div class="overflow-hidden rounded-md border border-grid-line bg-sheet-alt/60">
            <div class="grid grid-cols-[1.5fr_auto_auto_auto] items-center gap-2 border-b border-grid-line px-3 py-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <span>{localeStore.t('Race', 'Lomba')}</span>
              <span>ITRA / UTMB</span>
              <span>DNF%</span>
              <span>{localeStore.t('Status', 'Status')}</span>
            </div>
            <div class="divide-y divide-grid-line text-xs">
              <div class="grid grid-cols-[1.5fr_auto_auto_auto] items-center gap-2 bg-sheet px-3 py-2">
                <div class="min-w-0">
                  <div class="truncate font-sans font-semibold text-ink">Rinjani100 · 36K</div>
                  <div class="font-mono text-[10px] tabular-nums text-ink-muted">66.0 e-km · +3,000m</div>
                </div>
                <span class="rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">ITRA 2</span>
                <span class="font-mono text-[11px] tabular-nums text-ink-muted">18%</span>
                <span class="rounded-full bg-status-safe-bg px-2 py-0.5 font-mono text-[10px] font-semibold text-trail-emerald">READY</span>
              </div>
              <div class="grid grid-cols-[1.5fr_auto_auto_auto] items-center gap-2 bg-sheet px-3 py-2">
                <div class="min-w-0">
                  <div class="truncate font-sans font-semibold text-ink">BTS Ultra · 70K</div>
                  <div class="font-mono text-[10px] tabular-nums text-ink-muted">102.5 e-km · +3,250m</div>
                </div>
                <span class="rounded-sm border border-grid-line bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">100K</span>
                <span class="font-mono text-[11px] tabular-nums text-status-caution">31%</span>
                <span class="rounded-full bg-status-caution-bg px-2 py-0.5 font-mono text-[10px] font-semibold text-status-caution">STRETCH</span>
              </div>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              `Filter ${catalog.length > 0 ? `${catalog.length}+` : '40+'} Indonesia & Asia trail races by ITRA/UTMB points, Effort-KM, fee value, historical DNF%, and personal COT risk.`,
              `Saring ${catalog.length > 0 ? `${catalog.length}+` : '40+'} lomba trail Indonesia & Asia berdasarkan poin ITRA/UTMB, Effort-KM, nilai biaya, DNF% historis, dan risiko COT pribadi.`,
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
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">route</span>
            <h3 class="font-sans text-sm font-semibold text-ink">GPX Pace Studio</h3>
          </div>
          <span class="font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Open →', 'Buka →')}
          </span>
        </div>

        <div class="p-4">
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-[0.95fr_1.25fr]">
            <!-- Mini Topo Trace SVG -->
            <div class="rounded-md border border-grid-line bg-sheet-alt/70 p-2">
              <svg viewBox="0 0 180 84" class="h-20 w-full" aria-hidden="true">
                <path d="M8 22 Q46 8 92 26 T172 18" fill="none" stroke="currentColor" stroke-opacity="0.12" stroke-width="1" />
                <path d="M8 52 Q58 34 108 54 T172 48" fill="none" stroke="currentColor" stroke-opacity="0.12" stroke-width="1" />
                <path d="M8 74 Q64 60 116 74 T172 68" fill="none" stroke="currentColor" stroke-opacity="0.12" stroke-width="1" />
                <path
                  d="M18 66 C42 54, 48 24, 78 30 C104 35, 110 64, 134 46 C148 35, 156 22, 166 18"
                  fill="none"
                  stroke="#15803D"
                  stroke-width="2.5"
                  stroke-linecap="round"
                />
                <circle cx="18" cy="66" r="3.5" fill="#15803D" stroke="#FFFFFF" stroke-width="1.2" />
                <circle cx="78" cy="30" r="3.5" fill="#EA580C" stroke="#FFFFFF" stroke-width="1.2" />
                <circle cx="166" cy="18" r="3.5" fill="#DC2626" stroke="#FFFFFF" stroke-width="1.2" />
                <text x="18" y="79" class="fill-ink font-mono text-[8px] font-semibold">AS1</text>
                <text x="78" y="21" text-anchor="middle" class="fill-ink font-mono text-[8px] font-semibold">AS2</text>
                <text x="166" y="32" text-anchor="end" class="fill-ink font-mono text-[8px] font-semibold">PEAK</text>
              </svg>
            </div>

            <!-- Mini Splits + Fueling Telemetry -->
            <div class="flex flex-col justify-between gap-2 rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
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

              <div class="flex flex-wrap items-center gap-1.5 border-t border-grid-line pt-1.5 font-mono text-[10px] tabular-nums">
                <span class="rounded-sm bg-status-safe-bg px-1.5 py-0.5 font-semibold text-trail-emerald">65g carb/h</span>
                <span class="rounded-sm bg-sheet px-1.5 py-0.5 text-ink-muted border border-grid-line">550ml/h</span>
                <span class="rounded-sm bg-status-caution-bg px-1.5 py-0.5 font-semibold text-status-caution">600mg Na</span>
              </div>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              '2D/3D MapLibre topo & satellite, synced elevation/pace graph, aid-station COT roadbook, gel/solid/sodium fueling, and Open-Meteo route weather.',
              'Peta 2D/3D topo & satelit, grafik elevasi/pace tersinkron, roadbook COT water station, nutrisi gel/padat/natrium, dan cuaca rute Open-Meteo.',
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
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">compare_arrows</span>
            <h3 class="font-sans text-sm font-semibold text-ink">
              {localeStore.t('Compare Races & GPX', 'Bandingkan Lomba & GPX')}
            </h3>
          </div>
          <span class="font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Compare →', 'Bandingkan →')}
          </span>
        </div>

        <div class="p-4">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-[1.2fr_1fr] sm:items-center rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
            <!-- Dual Overlaid Elevation SVG -->
            <svg viewBox="0 0 220 76" class="h-20 w-full" aria-hidden="true">
              <line x1="4" y1="68" x2="216" y2="68" stroke="currentColor" stroke-opacity="0.16" />
              <!-- Course A (Emerald) -->
              <path
                d="M6 64 L36 52 L66 36 L98 44 L130 14 L164 40 L196 58 L214 64 L214 68 L6 68 Z"
                fill="#15803D"
                fill-opacity="0.14"
              />
              <path
                d="M6 64 L36 52 L66 36 L98 44 L130 14 L164 40 L196 58 L214 64"
                fill="none"
                stroke="#15803D"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <!-- Course B (Summit Orange) -->
              <path
                d="M6 64 L42 58 L78 46 L112 34 L148 22 L182 48 L214 62"
                fill="none"
                stroke="#EA580C"
                stroke-width="2"
                stroke-dasharray="4 2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>

            <!-- Delta Chips -->
            <div class="space-y-1.5 font-mono text-[11px] tabular-nums">
              <div class="flex items-center justify-between gap-2">
                <span class="flex items-center gap-1.5 text-ink">
                  <span class="h-2 w-2 rounded-full bg-trail-emerald"></span>
                  Rinjani 36K
                </span>
                <span class="text-ink-muted">+3,000m</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="flex items-center gap-1.5 text-ink">
                  <span class="h-2 w-2 rounded-full bg-summit-orange"></span>
                  Bromo 50K
                </span>
                <span class="text-ink-muted">+2,150m</span>
              </div>
              <div class="flex flex-wrap gap-1 pt-1 border-t border-grid-line">
                <span class="rounded-sm bg-status-safe-bg px-1.5 py-0.5 text-[10px] font-semibold text-trail-emerald">+14 km</span>
                <span class="rounded-sm bg-status-caution-bg px-1.5 py-0.5 text-[10px] font-semibold text-status-caution">+850m D+</span>
              </div>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              'Overlay any two official races or uploaded GPX tracks side-by-side to compare elevation profiles, Effort-KM, vertical density, and COT tightness.',
              'Tumpuk dua lomba resmi atau file GPX berdampingan untuk membandingkan profil elevasi, Effort-KM, kepadatan vertikal, dan tingkat ketatnya COT.',
            )}
          </p>
        </div>
      </button>

      <!-- Snapshot 4: Season Arc & Race-Day Exports -->
      <button
        type="button"
        onclick={() => onNavigate('season')}
        class="group flex flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-sheet text-left hover:border-trail-emerald transition-colors duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">explore</span>
            <h3 class="font-sans text-sm font-semibold text-ink">
              {localeStore.t('Season Arc & Race-Day Exports', 'Musim Lomba & Ekspor Hari-H')}
            </h3>
          </div>
          <span class="font-sans text-xs font-semibold text-trail-emerald group-hover:underline">
            {localeStore.t('Plan →', 'Susun →')}
          </span>
        </div>

        <div class="p-4">
          <!-- Mini 12-Month Timeline + Export Chips -->
          <div class="rounded-md border border-grid-line bg-sheet-alt/60 p-2.5">
            <div class="grid grid-cols-12 items-end gap-1.5 h-16">
              {#each SEASON_PREVIEW_MONTHS as item, idx (idx)}
                <div class="flex h-full flex-col items-center justify-end gap-0.5">
                  {#if item.badge}
                    <span
                      class="rounded-sm px-1 font-mono text-[8.5px] font-bold leading-tight text-white {item.tone === 'a'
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
                    style="height: {Math.round(item.h * 0.45)}px"
                  ></div>
                  <span class="font-mono text-[8.5px] text-ink-muted">{item.m}</span>
                </div>
              {/each}
            </div>

            <div class="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-grid-line pt-2 font-mono text-[10px] text-ink">
              <span class="rounded-sm border border-[#334155] bg-[#060E20] px-1.5 py-0.5 text-[#86EFAC]">OLED Lock-Screen</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5">A6 Vest Card</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5">Wristband</span>
              <span class="rounded-sm border border-grid-line bg-sheet px-1.5 py-0.5">#crew= / #plan=</span>
            </div>
          </div>

          <p class="mt-3 font-sans text-xs leading-relaxed text-ink-muted">
            {localeStore.t(
              'Map A/B/C races across 12 months with recovery-gap warnings, manage saved GPX plans, and export lock-screen PNGs, print cards, Watch GPX, or crew links.',
              'Petakan lomba A/B/C selama 12 bulan dengan peringatan jeda pemulihan, kelola rencana GPX tersimpan, dan ekspor PNG lock-screen, kartu cetak, GPX jam, atau tautan kru.',
            )}
          </p>
        </div>
      </button>
    </div>
  </section>

  <!-- 4. Visual Telemetry Infographic: How the Pacing Engine Works + Data Sources -->
  <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
      <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
        {localeStore.t('How the Pacing Engine Works', 'Cara Kerja Mesin Pacing')}
      </h2>
      <span class="font-sans text-xs text-ink-muted">
        {localeStore.t('Four mathematical layers built into every GPX trace', 'Empat lapisan matematis di setiap rute GPX')}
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
          {localeStore.t('100m Resample & Smooth', 'Resample 100m & Haluskan')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <svg viewBox="0 0 180 42" class="h-9 w-full" aria-hidden="true">
            <polyline points="8,32 24,18 38,28 54,12 72,22" fill="none" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="2 2" />
            <path d="M84 21 L98 21" stroke="#15803D" stroke-width="1.5" marker-end="none" />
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
            'Titik Haversine seragam 100m + perataan elevasi 200m menghilangkan noise GPS.',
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
          {localeStore.t('Grade Metabolic Cost', 'Biaya Metabolik Gradien')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <div class="flex h-9 items-end gap-1">
            <div class="flex-1 rounded-t-sm bg-trail-emerald/70" style="height: 30%"></div>
            <div class="flex-1 rounded-t-sm bg-trail-emerald" style="height: 44%"></div>
            <div class="flex-1 rounded-t-sm bg-amber-500" style="height: 60%"></div>
            <div class="flex-1 rounded-t-sm bg-summit-orange" style="height: 78%"></div>
            <div class="flex-1 rounded-t-sm bg-danger-red" style="height: 96%"></div>
          </div>
          <div class="mt-1 flex justify-between font-mono text-[8.5px] text-ink-muted">
            <span>−15%</span>
            <span>0%</span>
            <span>+12%</span>
            <span>+30%</span>
          </div>
        </div>
        <p class="mt-2 font-sans text-[11px] leading-relaxed text-ink-muted">
          {localeStore.t(
            'Polynomial slope cost (−45% to +45%) + downhill quad-braking & per-segment terrain multipliers.',
            'Polinomial kemiringan (−45% s.d. +45%) + pengereman turunan & faktor medan per segmen.',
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
          {localeStore.t('>1,500m Hypoxia Penalty', 'Penalti Hipoksia >1.500m')}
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
            'Memodelkan penurunan aerobik di atas 1.500 mdpl untuk pelari dataran rendah vs. teraklimatisasi.',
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
          {localeStore.t('Cutoff Safety Margins', 'Margin Keamanan COT')}
        </h3>
        <div class="mt-2.5 rounded border border-grid-line bg-sheet-alt/70 p-2">
          <div class="grid grid-cols-3 gap-1 text-center font-mono text-[9.5px] font-bold">
            <div class="rounded-sm bg-trail-emerald py-1.5 text-white">≥ +20m</div>
            <div class="rounded-sm bg-summit-orange py-1.5 text-white">0–20m</div>
            <div class="rounded-sm bg-danger-red py-1.5 text-white">&lt; 0m</div>
          </div>
          <div class="mt-1 grid grid-cols-3 gap-1 text-center font-sans text-[9px] font-semibold uppercase">
            <span class="text-trail-emerald">{localeStore.t('Safe', 'Aman')}</span>
            <span class="text-status-caution">{localeStore.t('Tight', 'Tipis')}</span>
            <span class="text-danger-red">{localeStore.t('Missed', 'Lewat')}</span>
          </div>
        </div>
        <p class="mt-2 font-sans text-[11px] leading-relaxed text-ink-muted">
          {localeStore.t(
            'Evaluates departure time (ETA + rest) against official cut-offs + Riegel road-to-trail PI.',
            'Menghitung waktu keluar (ETA + istirahat) terhadap COT resmi + konversi PI Riegel.',
          )}
        </p>
      </div>
    </div>

    <!-- Compact Data Sources Attribution Footer -->
    <div class="grid grid-cols-1 gap-2 border-t border-grid-line bg-sheet-alt px-4 py-3 sm:grid-cols-2 lg:grid-cols-4 sm:px-5 font-sans text-[11px] text-ink-muted">
      <div>
        <strong class="text-ink">{localeStore.t('Race Catalog:', 'Katalog Lomba:')}</strong>
        {localeStore.t(' Official Organizers, ITRA & UTMB', ' Penyelenggara Resmi, ITRA & UTMB')}
      </div>
      <div>
        <strong class="text-ink">{localeStore.t('GPX Tracks:', 'Rute GPX:')}</strong>
        {localeStore.t(' Official organizer files or local upload', ' File resmi penyelenggara / unggah lokal')}
      </div>
      <div>
        <strong class="text-ink">{localeStore.t('Weather:', 'Cuaca:')}</strong>
        {localeStore.t(' Open-Meteo hourly alpine forecast', ' Prakiraan gunung per jam Open-Meteo')}
      </div>
      <div>
        <strong class="text-ink">{localeStore.t('Maps:', 'Peta:')}</strong>
        {localeStore.t(' OpenTopoMap & Esri via MapLibre GL', ' OpenTopoMap & Esri via MapLibre GL')}
      </div>
    </div>
  </section>

  <!-- 5. Product Roadmap: What's Shipped, In Development & Planned -->
  <section class="overflow-hidden rounded-lg border border-outline-variant bg-sheet">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line bg-sheet-alt px-4 py-2.5 sm:px-5">
      <div>
        <h2 class="font-display text-base font-extrabold uppercase tracking-wide text-ink">
          {localeStore.t('Product Roadmap', 'Peta Jalan Pengembangan')}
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
      <strong class="text-ink">{localeStore.t('Architectural Principle:', 'Prinsip Arsitektur:')}</strong>
      {localeStore.t(
        ' Every future release stays 100% static, zero-backend, free, and zero-login — your GPX files and plans always remain on your device.',
        ' Setiap rilis mendatang tetap 100% statis, tanpa backend, gratis, dan tanpa login — file GPX dan rencana Anda selalu tersimpan di perangkat Anda.',
      )}
    </div>
  </section>

  <!-- 6. Bottom 2-Column Row: Q&A Accordion + Next GPX-Ready Races -->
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

    <!-- Right: Next GPX-Ready Races -->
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
                  {localeStore.t('Plan GPX →', 'Atur GPX →')}
                </button>
              </div>
            {/if}
          {/each}
        </div>
      {:else}
        <div class="p-4 sm:p-5 font-sans text-xs text-ink-muted">
          {localeStore.t(
            'Browse the Race Calendar to inspect upcoming Indonesia & Asia trail races with official GPX tracks.',
            'Buka Kalender Lomba untuk melihat jadwal lomba trail Indonesia & Asia dengan rute GPX resmi.',
          )}
        </div>
      {/if}
    </div>
  </section>

  <!-- 7. Trust, Disclaimer & Legal Footer -->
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
