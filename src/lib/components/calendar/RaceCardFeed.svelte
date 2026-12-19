<script lang="ts">
  import type { Race, RaceCategory } from '../../types/domain.ts';
  import type { EnrichedRaceCategoryRow } from '../../engine/index.ts';
  import {
    formatCotMargin,
    formatCountdown,
    formatCurrency,
    formatDuration,
    formatElevation,
    formatMetric,
    groupRowsByMonthAndRace,
    sortRaceRows,
  } from '../../engine/index.ts';
  import {
    readinessDotClasses,
    readinessLabel,
    readinessPillClasses,
    statusLabel,
    statusPillClasses,
  } from './calendarBadges.ts';

  type CardSortKey = 'date' | 'distanceKm' | 'elevationGainM' | 'effortKm' | 'effortPerHr';
  type CalendarViewMode = 'cards' | 'table';

  interface Props {
    rows: EnrichedRaceCategoryRow[];
    sortKey?: CardSortKey;
    viewMode?: CalendarViewMode;
    onInspectRace: (race: Race, category: RaceCategory) => void;
    onPlanRace: (race: Race, category: RaceCategory) => void;
  }

  let { rows, sortKey = 'date', viewMode = 'cards', onInspectRace, onPlanRace }: Props = $props();

  const groupedMonths = $derived(groupRowsByMonthAndRace(rows));

  // Track which category pill is active on each race card
  let selectedCategoryByRace = $state<Record<string, string>>({});

  function activeRowForCard(
    raceId: string,
    cardRows: EnrichedRaceCategoryRow[],
  ): EnrichedRaceCategoryRow {
    const chosenId = selectedCategoryByRace[raceId];
    return cardRows.find((r) => r.category.id === chosenId) ?? cardRows[0]!;
  }

  const flatSortedEntries = $derived.by(() => {
    if (sortKey === 'date') return [];
    const byRace = new Map<string, { race: Race; rows: EnrichedRaceCategoryRow[] }>();
    for (const row of rows) {
      let entry = byRace.get(row.race.id);
      if (!entry) {
        entry = { race: row.race, rows: [] };
        byRace.set(row.race.id, entry);
      }
      entry.rows.push(row);
    }

    const extractMetric = (entry: { race: Race; rows: EnrichedRaceCategoryRow[] }): number => {
      const active = activeRowForCard(entry.race.id, entry.rows);
      switch (sortKey) {
        case 'distanceKm':
          return active.category.distanceKm ?? -1;
        case 'elevationGainM':
          return active.category.elevationGainM ?? -1;
        case 'effortKm':
          return active.metrics.effortKm ?? -1;
        case 'effortPerHr':
          return active.metrics.effortPerHr ?? -1;
        default:
          return 0;
      }
    };

    return [...byRace.values()].sort((a, b) => extractMetric(b) - extractMetric(a));
  });

  const sortedTableRows = $derived(
    sortRaceRows(rows, sortKey, sortKey === 'date' ? 'asc' : 'desc'),
  );

  function formatDateRange(start: string, end: string): string {
    const fmt = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      if (!y || !m || !d) return iso;
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    };
    return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
  }

  /**
   * Extracts a concise single-row distance token (e.g. "55K", "100M") and optional category nickname
   * (e.g. "The Muncak", "Luar Biasa", "SkyUltra") so category chips always fit cleanly on one row.
   */
  function parseCategoryChip(category: RaceCategory): { chip: string; nickname: string | null } {
    const raw = category.label.trim();

    // Pattern 1: Explicit distance + unit anywhere in label ("55K The Muncak", "Betong 100M", "SkyUltra (58K)", "FUJI100mi")
    const unitMatch = raw.match(/(\d+(?:\.\d+)?)\s*(mi|M|K|k|km)\b/i);
    if (unitMatch) {
      const num = unitMatch[1]!;
      const rawUnit = unitMatch[2]!.toLowerCase();
      const unit = rawUnit === 'mi' || rawUnit === 'm' ? 'M' : 'K';
      const chip = `${num}${unit}`;
      const cleanedNickname = raw
        .replace(unitMatch[0], '')
        .replace(/[()[\]–—-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const nickname =
        cleanedNickname && cleanedNickname.toUpperCase() !== chip.toUpperCase()
          ? cleanedNickname
          : null;
      return { chip, nickname };
    }

    // Pattern 2: Compact organizer prefix + number ("KagaSpa100", "MYULTRA50")
    const suffixNumMatch = raw.match(/^([A-Za-z\s-]+?)(\d+)$/);
    if (suffixNumMatch) {
      const prefix = suffixNumMatch[1]!.trim();
      const num = suffixNumMatch[2]!;
      return { chip: `${num}K`, nickname: prefix || null };
    }

    // Fallback: use distanceKm if available
    if (category.distanceKm !== null && Number.isFinite(category.distanceKm) && category.distanceKm > 0) {
      const chip = `${Math.round(category.distanceKm)}K`;
      return { chip, nickname: raw !== chip ? raw : null };
    }

    return { chip: raw, nickname: null };
  }

  function buildGpxSubmissionUrl(race: Race, category: RaceCategory): string {
    const title = `GPX Submission: ${race.name} (${category.label})`;
    const body = [
      `Race: ${race.name}`,
      `Category: ${category.label}`,
      `Date: ${race.startDate}`,
      '',
      'Official organizer GPX URL (or attach official .gpx file):',
      '',
    ].join('\n');
    return `https://github.com/rizafu/TrailArc/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  interface SparklineGeometry {
    linePath: string;
    areaPath: string;
    summitX: number;
    summitY: number;
    summitMeters: number;
    gradId: string;
  }

  function hashString(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /**
   * Generates a deterministic synthetic alpine ridge silhouette scaled to distance & elevation gain.
   * Returns null when elevationGainM is missing/non-positive so empty states never render a flat line.
   */
  function buildSparkline(
    raceId: string,
    category: RaceCategory,
  ): SparklineGeometry | null {
    const gain = category.elevationGainM;
    if (gain === null || !Number.isFinite(gain) || gain <= 0) {
      return null;
    }

    const W = 260;
    const H = 48;
    const padTop = 8;
    const padBottom = 4;
    const usableH = H - padTop - padBottom;
    const gradId = `spark-${hashString(`${raceId}:${category.id}`).toString(36)}`;
    const dist = category.distanceKm;

    const seed = hashString(`${raceId}:${category.id}`);
    const rand = (shift: number) => (((seed >> shift) ^ (seed * (shift + 3))) & 0xff) / 255;

    const peaks = dist !== null && dist >= 80 ? 3 : dist !== null && dist >= 35 ? 2 : 1;
    const mainPeakPos = 0.34 + rand(3) * 0.34;
    const secondPeakPos = mainPeakPos > 0.52 ? 0.22 + rand(7) * 0.14 : 0.72 + rand(7) * 0.14;
    const thirdPeakPos = 0.82 + rand(11) * 0.1;

    const gainIntensity = Math.min(1, Math.max(0.32, Math.sqrt(gain / 3600)));

    const steps = 28;
    const vals: number[] = [];
    let maxVal = -Infinity;
    let maxIdx = 0;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const base = Math.sin(Math.PI * t) * 0.18;
      const p1 = Math.exp(-Math.pow((t - mainPeakPos) / 0.16, 2)) * 0.85;
      const p2 =
        peaks >= 2 ? Math.exp(-Math.pow((t - secondPeakPos) / 0.13, 2)) * (0.48 + rand(13) * 0.15) : 0;
      const p3 =
        peaks >= 3 ? Math.exp(-Math.pow((t - thirdPeakPos) / 0.1, 2)) * (0.36 + rand(17) * 0.12) : 0;
      const ridgeNoise =
        (Math.sin(t * 21 + rand(5) * 6) * 0.045 + Math.cos(t * 37 + rand(9) * 6) * 0.025) *
        Math.sin(Math.PI * t);

      const v = Math.max(0.03, (base + p1 + p2 + p3 + ridgeNoise) * gainIntensity);
      vals.push(v);
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }

    const scale = maxVal > 0 ? Math.min(1, gainIntensity) / maxVal : 1;
    const coords = vals.map((v, i) => {
      const x = Number(((i / steps) * W).toFixed(1));
      const y = Number((H - padBottom - Math.min(1, v * scale) * usableH).toFixed(1));
      return [x, y] as const;
    });

    const linePath = coords
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`)
      .join(' ');
    const areaPath = `${linePath} L ${W} ${H} L 0 ${H} Z`;
    const [summitX, summitY] = coords[maxIdx]!;

    const baseEle = (category.mtLevel ?? 6) * 95 + 220;
    const singlePeakClimb = Math.min(gain, gain / (peaks === 1 ? 1.05 : peaks === 2 ? 1.55 : 2.05));
    const summitMeters = Math.round((baseEle + singlePeakClimb) / 10) * 10;

    return {
      linePath,
      areaPath,
      summitX,
      summitY,
      summitMeters,
      gradId,
    };
  }
</script>

{#snippet roadbookCard(entry: { race: Race; rows: EnrichedRaceCategoryRow[] })}
  {@const active = activeRowForCard(entry.race.id, entry.rows)}
  {@const activeChip = parseCategoryChip(active.category)}
  {@const spark = buildSparkline(entry.race.id, active.category)}
  {@const isUrgentCountdown =
    active.countdownDays >= 0 &&
    active.countdownDays <= 21 &&
    active.race.status !== 'done' &&
    active.race.status !== 'canceled'}
  {@const hasItra = active.category.itraPoints !== null && active.category.itraPoints !== undefined}
  {@const hasMt = active.category.mtLevel !== null && active.category.mtLevel !== undefined}
  {@const hasDnf = active.metrics.dnfRatePercent !== null && Number.isFinite(active.metrics.dnfRatePercent)}
  {@const hasFee = active.category.fee !== null && active.category.fee !== undefined && active.category.fee >= 0}
  {@const hasAnyMeta = hasItra || hasMt || hasDnf || hasFee}
  <article
    class="flex h-full flex-col rounded-[2px] border border-ink bg-sheet p-4 transition-transform duration-100 md:hover:-translate-x-[1px] md:hover:-translate-y-[1px] md:hover:shadow-[2px_2px_0_#0F172A] dark:md:hover:shadow-[2px_2px_0_#F1F5F9]"
  >
    <!-- TOP CONTENT BLOCK -->
    <div>
      <!-- ZONE 1: Header — Stamps, Title, Location/Date, Single-Line Category Chips -->
      <div class="flex items-start justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            class="rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums {active.race.status === 'canceled'
              ? 'bg-danger-red text-white'
              : active.countdownDays < 0 || active.race.status === 'done'
                ? 'border border-ink/30 bg-sheet-alt text-ink-muted'
                : isUrgentCountdown
                  ? 'bg-summit-orange text-white'
                  : 'bg-ink text-white dark:bg-white dark:text-slate-950'}"
          >
            {formatCountdown(active.countdownDays, active.race.status)}
          </span>
          <span
            class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {statusPillClasses(active.race.status)}"
          >
            {statusLabel(active.race.status)}
          </span>
          <span
            class="rounded-[2px] border border-ink/25 bg-sheet-alt px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-ink-muted"
          >
            {active.race.region === 'indonesia' ? 'IDN' : 'ASIA UTMB'}
          </span>
        </div>

        {#if active.readiness !== 'unknown'}
          <span
            class="inline-flex shrink-0 items-center gap-1 rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {readinessPillClasses(active.readiness)}"
          >
            <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(active.readiness)}"></span>
            {readinessLabel(active.readiness)}
          </span>
        {/if}
      </div>

      <button
        type="button"
        onclick={() => onInspectRace(active.race, active.category)}
        class="mt-2.5 block w-full text-left"
      >
        <h3
          class="font-display text-2xl font-extrabold uppercase leading-[1.08] tracking-tight text-ink hover:text-trail-emerald transition-colors duration-100"
        >
          {active.race.name}
        </h3>
      </button>

      <div class="mt-1 flex flex-wrap items-center gap-x-1.5 font-sans text-xs text-ink-muted">
        <span>{formatDateRange(active.race.startDate, active.race.endDate)}</span>
        <span aria-hidden="true">·</span>
        <span>{active.race.location}</span>
      </div>

      <!-- Single-Row Concise Distance Chips (horizontal scroll if 5+ categories) -->
      <div class="no-scrollbar mt-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
        {#each entry.rows as catRow (catRow.category.id)}
          {@const chipInfo = parseCategoryChip(catRow.category)}
          <button
            type="button"
            onclick={() =>
              (selectedCategoryByRace = {
                ...selectedCategoryByRace,
                [entry.race.id]: catRow.category.id,
              })}
            title={catRow.category.label}
            class="shrink-0 rounded-[2px] border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums transition-colors duration-100 {active.category.id === catRow.category.id
              ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
              : 'border-ink/40 bg-sheet text-ink hover:border-ink'}"
          >
            {chipInfo.chip}
          </button>
        {/each}
      </div>

      <!-- Subtle Active Category Nickname (when label includes e.g. "The Muncak", "Luar Biasa") -->
      {#if activeChip.nickname}
        <div class="mt-1 truncate font-sans text-[11px] font-medium text-ink-muted">
          {activeChip.chip} · {activeChip.nickname}
        </div>
      {/if}

      <!-- Perforated Divider -->
      <hr class="my-3 border-0 border-t border-dashed border-ink/25" />

      <!-- ZONE 2: Clean 2-Column IBM Plex Mono Telemetry Grid -->
      <div class="grid grid-cols-2 gap-x-4 gap-y-2.5">
        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            DIST
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatMetric(active.category.distanceKm, 1, ' km')}
          </div>
        </div>

        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            ELEV
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatElevation(active.category.elevationGainM, { signed: true })}
          </div>
        </div>

        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            EFFORT
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {formatMetric(active.metrics.effortKm, 1, ' E-KM')}
          </div>
        </div>

        <div>
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            COT
          </div>
          <div class="font-mono text-sm font-semibold tabular-nums text-ink">
            {active.category.overallCotMinutes
              ? formatDuration(active.category.overallCotMinutes * 60, { compact: true })
              : '—'}
          </div>
        </div>
      </div>

      <!-- Secondary Metadata Line (omits null/missing ITRA, MT, DNF, and Fee cleanly) -->
      {#if hasAnyMeta}
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px] tabular-nums text-ink-muted">
          <div class="flex flex-wrap items-center gap-x-2">
            {#if hasItra}
              <span>ITRA {active.category.itraPoints}</span>
            {/if}
            {#if hasMt}
              <span>MT {active.category.mtLevel}</span>
            {/if}
            {#if hasDnf}
              <span
                class={active.metrics.dnfRatePercent! >= 30
                  ? 'font-semibold text-danger-red'
                  : ''}
              >
                DNF {formatMetric(active.metrics.dnfRatePercent, 0, '%')}
              </span>
            {/if}
          </div>
          {#if hasFee}
            <span class="font-medium text-ink">
              {formatCurrency(active.category.fee, active.race.currency, true)}
            </span>
          {/if}
        </div>
      {/if}

      {#if active.assessment && active.assessment.predictedFinishSec !== null}
        <div
          class="mt-2 flex items-center justify-between gap-2 rounded-[2px] border border-grid-line bg-sheet-alt px-2.5 py-1 text-xs"
        >
          <span class="font-sans text-ink-muted">
            Est. <strong class="font-mono font-semibold tabular-nums text-ink">{formatDuration(active.assessment.predictedFinishSec, { compact: true })}</strong>
          </span>
          <span
            class="font-mono font-semibold tabular-nums {active.assessment.cotBufferMinutes === null
              ? 'text-ink-muted'
              : active.assessment.cotBufferMinutes < 0
                ? 'text-danger-red'
                : active.assessment.cotBufferMinutes < 45
                  ? 'text-summit-orange'
                  : 'text-trail-emerald'}"
          >
            COT {active.assessment.cotBufferMinutes !== null
              ? formatCotMargin(active.assessment.cotBufferMinutes * 60)
              : '—'}
          </span>
        </div>
      {/if}
    </div>

    <!-- BOTTOM ALIGNED BLOCK (mt-auto locks 3-column elevation dividers & footer actions) -->
    <div class="mt-auto pt-3">
      <!-- Perforated Divider -->
      <hr class="mb-3 border-0 border-t border-dashed border-ink/25" />

      <!-- ZONE 3: Mini Elevation Sparkline OR Compact Dashed Pending GPX Bar -->
      {#if spark}
        <div class="relative">
          <div class="mb-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
            <span class="uppercase tracking-wider">ELEV PROFILE</span>
            <span>
              Summit: <strong class="text-ink">{spark.summitMeters.toLocaleString('en-US')}m</strong>
            </span>
          </div>
          <svg
            viewBox="0 0 260 48"
            preserveAspectRatio="none"
            class="block h-14 w-full"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={spark.gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#15803D" stop-opacity="0.14" />
                <stop offset="100%" stop-color="#15803D" stop-opacity="0" />
              </linearGradient>
            </defs>
            <path d={spark.areaPath} fill={`url(#${spark.gradId})`} />
            <path
              d={spark.linePath}
              fill="none"
              stroke="#15803D"
              stroke-width="1.75"
              vector-effect="non-scaling-stroke"
            />
            <circle
              cx={spark.summitX}
              cy={spark.summitY}
              r="3.5"
              fill="#F97316"
              stroke="#FFFFFF"
              stroke-width="1.5"
            />
          </svg>
        </div>
      {:else}
        <a
          href={buildGpxSubmissionUrl(active.race, active.category)}
          target="_blank"
          rel="noopener noreferrer"
          class="flex h-[74px] items-center justify-between gap-2 rounded-[2px] border border-dashed border-ink/35 bg-sheet-alt px-3 font-mono text-[11px] text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
        >
          <span>Elevation profile pending</span>
          <span class="shrink-0 font-sans font-semibold text-trail-emerald">Submit GPX →</span>
        </a>
      {/if}

      <!-- ZONE 4: Actions — Solid #0F172A PLAN RACE on left, uppercase VIEW STATS on right -->
      <div class="mt-3 flex items-center justify-between gap-2 border-t border-ink/20 pt-3">
        <button
          type="button"
          onclick={() => onPlanRace(active.race, active.category)}
          class="inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-3.5 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 dark:hover:bg-trail-emerald dark:hover:text-white transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">route</span>
          <span>PLAN RACE</span>
        </button>

        <button
          type="button"
          onclick={() => onInspectRace(active.race, active.category)}
          class="font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:text-trail-emerald underline-offset-4 hover:underline transition-colors duration-100"
        >
          VIEW STATS
        </button>
      </div>
    </div>
  </article>
{/snippet}

{#if groupedMonths.length === 0}
  <section
    class="bg-topo-contours rounded-[2px] border border-ink p-10 text-center"
  >
    <span class="material-symbols-outlined text-[36px] text-ink-muted">search_off</span>
    <h3 class="mt-2 font-display text-2xl font-bold uppercase text-ink">No matching trail races</h3>
    <p class="mt-1 font-sans text-sm text-ink-muted">
      Adjust your region, distance bucket, readiness filter, or month selection to see events.
    </p>
  </section>
{:else if viewMode === 'table'}
  <!-- Desktop Quick Multi-Race Metric Comparison Table -->
  <section class="hidden md:block overflow-hidden rounded-[2px] border border-ink bg-sheet">
    <div class="overflow-x-auto">
      <table class="w-full border-collapse text-left">
        <thead>
          <tr class="border-b border-ink bg-sheet-alt font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            <th class="px-3.5 py-2.5">Race / Category</th>
            <th class="px-3 py-2.5">Date</th>
            <th class="px-3 py-2.5 text-right">Dist</th>
            <th class="px-3 py-2.5 text-right">Elev</th>
            <th class="px-3 py-2.5 text-right">Effort</th>
            <th class="px-3 py-2.5 text-right">COT</th>
            <th class="px-3 py-2.5 text-right">ITRA</th>
            <th class="px-3 py-2.5 text-center">Status</th>
            <th class="px-3.5 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-dashed divide-ink/20 text-xs">
          {#each sortedTableRows as row (`${row.race.id}:${row.category.id}`)}
            {@const chip = parseCategoryChip(row.category)}
            <tr class="hover:bg-sheet-alt/70 transition-colors duration-100">
              <td class="px-3.5 py-2.5">
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    onclick={() => onInspectRace(row.race, row.category)}
                    class="font-display text-base font-bold uppercase tracking-tight text-ink hover:text-trail-emerald text-left"
                  >
                    {row.race.name}
                  </button>
                  <span class="rounded-[2px] border border-ink bg-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white dark:bg-white dark:text-slate-950">
                    {chip.chip}
                  </span>
                  {#if row.readiness !== 'unknown'}
                    <span
                      class="inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase {readinessPillClasses(row.readiness)}"
                    >
                      {readinessLabel(row.readiness)}
                    </span>
                  {/if}
                </div>
                <div class="font-sans text-[11px] text-ink-muted">
                  {row.race.location}{#if chip.nickname} · {chip.nickname}{/if}
                </div>
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-ink-muted">
                {row.race.startDate}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-ink">
                {formatMetric(row.category.distanceKm, 1, ' km')}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                {formatElevation(row.category.elevationGainM, { signed: true })}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                {formatMetric(row.metrics.effortKm, 1)}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                {row.category.overallCotMinutes
                  ? formatDuration(row.category.overallCotMinutes * 60, { compact: true })
                  : '—'}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink-muted">
                {row.category.itraPoints ?? ''}
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-center">
                <span
                  class="rounded-[2px] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider {statusPillClasses(row.race.status)}"
                >
                  {statusLabel(row.race.status)}
                </span>
              </td>
              <td class="whitespace-nowrap px-3.5 py-2.5 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onclick={() => onInspectRace(row.race, row.category)}
                    class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted hover:text-ink"
                  >
                    STATS
                  </button>
                  <button
                    type="button"
                    onclick={() => onPlanRace(row.race, row.category)}
                    class="rounded-[2px] bg-ink px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950"
                  >
                    PLAN
                  </button>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <!-- Mobile fallback always uses cards -->
  <div class="md:hidden space-y-6">
    {#each groupedMonths as group (group.monthKey)}
      <section>
        <div
          class="sticky top-14 z-20 -mx-4 mb-3 flex items-center justify-between border-b border-ink border-t-0 bg-sheet-alt px-4 py-2"
        >
          <h2 class="font-display text-xl font-extrabold uppercase tracking-wide text-ink">
            {group.monthLabel}
          </h2>
          <span class="font-mono text-xs font-semibold tabular-nums text-ink-muted">
            {group.races.length} {group.races.length === 1 ? 'EVENT' : 'EVENTS'}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-4">
          {#each group.races as entry (entry.race.id)}
            {@render roadbookCard(entry)}
          {/each}
        </div>
      </section>
    {/each}
  </div>
{:else if sortKey !== 'date'}
  <div class="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
    {#each flatSortedEntries as entry (entry.race.id)}
      {@render roadbookCard(entry)}
    {/each}
  </div>
{:else}
  <div class="space-y-6 md:space-y-8">
    {#each groupedMonths as group (group.monthKey)}
      <section>
        <div
          class="sticky top-14 z-20 -mx-4 mb-3 flex items-center justify-between border-b border-ink border-t-0 bg-sheet-alt px-4 py-2 md:-mx-6 md:px-6"
        >
          <h2 class="font-display text-xl md:text-2xl font-extrabold uppercase tracking-wide text-ink">
            {group.monthLabel}
          </h2>
          <span class="font-mono text-xs font-semibold tabular-nums text-ink-muted">
            {group.races.length} {group.races.length === 1 ? 'EVENT' : 'EVENTS'}
          </span>
        </div>

        <div class="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
          {#each group.races as entry (entry.race.id)}
            {@render roadbookCard(entry)}
          {/each}
        </div>
      </section>
    {/each}
  </div>
{/if}
