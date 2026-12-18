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
  } from '../../engine/index.ts';
  import {
    readinessDotClasses,
    readinessLabel,
    readinessPillClasses,
    statusLabel,
    statusPillClasses,
  } from './calendarBadges.ts';

  type CardSortKey = 'date' | 'distanceKm' | 'elevationGainM' | 'effortKm' | 'effortPerHr';

  interface Props {
    rows: EnrichedRaceCategoryRow[];
    sortKey?: CardSortKey;
    onInspectRace: (race: Race, category: RaceCategory) => void;
    onPlanRace: (race: Race, category: RaceCategory) => void;
  }

  let { rows, sortKey = 'date', onInspectRace, onPlanRace }: Props = $props();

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

  interface SparklineGeometry {
    linePath: string;
    areaPath: string;
    summitX: number;
    summitY: number;
    summitMeters: number | null;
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
   * Generates a deterministic synthetic alpine ridge silhouette scaled to distance & elevation gain
   * so roadbook cards maintain uniform visual telemetry even before GPX files are loaded.
   */
  function buildSparkline(
    raceId: string,
    category: RaceCategory,
  ): SparklineGeometry {
    const W = 260;
    const H = 48;
    const padTop = 8;
    const padBottom = 4;
    const usableH = H - padTop - padBottom;
    const gradId = `spark-${hashString(`${raceId}:${category.id}`).toString(36)}`;

    const gain = category.elevationGainM;
    const dist = category.distanceKm;

    if (gain === null || !Number.isFinite(gain) || gain <= 0) {
      const flatY = H - padBottom - 8;
      return {
        linePath: `M 0 ${flatY} L ${W} ${flatY}`,
        areaPath: `M 0 ${flatY} L ${W} ${flatY} L ${W} ${H} L 0 ${H} Z`,
        summitX: W / 2,
        summitY: flatY,
        summitMeters: null,
        gradId,
      };
    }

    const seed = hashString(`${raceId}:${category.id}`);
    const rand = (shift: number) => (((seed >> shift) ^ (seed * (shift + 3))) & 0xff) / 255;

    const peaks = dist !== null && dist >= 80 ? 3 : dist !== null && dist >= 35 ? 2 : 1;
    const mainPeakPos = 0.34 + rand(3) * 0.34;
    const secondPeakPos = mainPeakPos > 0.52 ? 0.22 + rand(7) * 0.14 : 0.72 + rand(7) * 0.14;
    const thirdPeakPos = 0.82 + rand(11) * 0.1;

    // Height scale responds smoothly to vertical gain (300m -> subtle ridge, 4000m+ -> bold alpine peak)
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

    // Estimate realistic summit elevation above sea level from vertical gain & mountain level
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
  {@const spark = buildSparkline(entry.race.id, active.category)}
  {@const isUrgentCountdown =
    active.countdownDays >= 0 &&
    active.countdownDays <= 21 &&
    active.race.status !== 'done' &&
    active.race.status !== 'canceled'}
  <article
    class="flex flex-col justify-between rounded-[2px] border border-ink bg-sheet p-4 transition-transform duration-100 md:hover:-translate-x-[1px] md:hover:-translate-y-[1px] md:hover:shadow-[2px_2px_0_#0F172A] dark:md:hover:shadow-[2px_2px_0_#F1F5F9]"
  >
    <div>
      <!-- ZONE 1: Header — Stamps, Title, Location/Date, Category Selector -->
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

      <!-- Sharp Clickable Category Selector Boxes -->
      <div class="mt-3 flex flex-wrap items-center gap-1.5">
        {#each entry.rows as catRow (catRow.category.id)}
          <button
            type="button"
            onclick={() =>
              (selectedCategoryByRace = {
                ...selectedCategoryByRace,
                [entry.race.id]: catRow.category.id,
              })}
            class="rounded-[2px] border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums transition-colors duration-100 {active.category.id === catRow.category.id
              ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-slate-950'
              : 'border-ink/40 bg-sheet text-ink hover:border-ink'}"
          >
            {catRow.category.label}
          </button>
        {/each}
      </div>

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

      <!-- Compact Secondary Metadata & Readiness Line -->
      <div class="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px] tabular-nums text-ink-muted">
        <div class="flex flex-wrap items-center gap-x-2">
          <span>ITRA {active.category.itraPoints ?? '—'}</span>
          <span>MT {active.category.mtLevel ?? '—'}</span>
          <span
            class={active.metrics.dnfRatePercent !== null && active.metrics.dnfRatePercent >= 30
              ? 'font-semibold text-danger-red'
              : ''}
          >
            DNF {formatMetric(active.metrics.dnfRatePercent, 0, '%')}
          </span>
        </div>
        <span class="font-medium text-ink">
          {formatCurrency(active.category.fee, active.race.currency, true)}
        </span>
      </div>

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

      <!-- Perforated Divider -->
      <hr class="my-3 border-0 border-t border-dashed border-ink/25" />

      <!-- ZONE 3: Mini Elevation Sparkline (h-14) -->
      <div class="relative">
        <div class="mb-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
          <span class="uppercase tracking-wider">ELEV PROFILE</span>
          <span>
            Summit: <strong class="text-ink">{spark.summitMeters !== null ? `${spark.summitMeters.toLocaleString('en-US')}m` : '—'}</strong>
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
          {#if spark.summitMeters !== null}
            <circle
              cx={spark.summitX}
              cy={spark.summitY}
              r="3.5"
              fill="#F97316"
              stroke="#FFFFFF"
              stroke-width="1.5"
            />
          {/if}
        </svg>
      </div>
    </div>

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
{:else if sortKey !== 'date'}
  <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
    {#each flatSortedEntries as entry (entry.race.id)}
      {@render roadbookCard(entry)}
    {/each}
  </div>
{:else}
  <div class="space-y-6 md:space-y-8">
    {#each groupedMonths as group (group.monthKey)}
      <section>
        <div
          class="sticky top-14 z-20 -mx-4 mb-3 flex items-center justify-between border-y border-ink bg-sheet-alt px-4 py-2 md:-mx-6 md:px-6"
        >
          <h2 class="font-display text-xl md:text-2xl font-extrabold uppercase tracking-wide text-ink">
            {group.monthLabel}
          </h2>
          <span class="font-mono text-xs font-semibold tabular-nums text-ink-muted">
            {group.races.length} {group.races.length === 1 ? 'EVENT' : 'EVENTS'}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {#each group.races as entry (entry.race.id)}
            {@render roadbookCard(entry)}
          {/each}
        </div>
      </section>
    {/each}
  </div>
{/if}
