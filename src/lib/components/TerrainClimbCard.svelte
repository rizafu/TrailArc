<script lang="ts">
  import type { CourseShape, GradeDistributionBucket, ItraCategory, TopClimb } from '../types/domain.ts';
  import { formatElevation, formatGrade, formatMetric } from '../engine/index.ts';
  import { itraPointColor } from './calendar/calendarBadges.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  interface Props {
    gradeDistribution: GradeDistributionBucket[];
    topClimbs: TopClimb[];
    minElevationM: number | null;
    maxElevationM: number | null;
    itraPoints?: number | null;
    itraPointsEstimated?: boolean;
    itraCategory: ItraCategory | null;
    courseShape?: CourseShape | null;
    embedded?: boolean;
    onHoverKm?: (km: number | null) => void;
    onSelectClimb?: (climb: TopClimb) => void;
  }

  let {
    gradeDistribution,
    topClimbs,
    minElevationM,
    maxElevationM,
    itraPoints = null,
    itraPointsEstimated = false,
    itraCategory,
    courseShape = null,
    embedded = false,
    onHoverKm,
    onSelectClimb,
  }: Props = $props();

  const summaryShares = $derived.by(() => {
    let climbPct = 0;
    let flatPct = 0;
    let descentPct = 0;
    for (const b of gradeDistribution) {
      if (b.id === 'gentle_climb' || b.id === 'climb' || b.id === 'steep_climb') {
        climbPct += b.pct;
      } else if (b.id === 'flat') {
        flatPct += b.pct;
      } else {
        descentPct += b.pct;
      }
    }
    return {
      climbPct: Math.round(climbPct),
      flatPct: Math.round(flatPct),
      descentPct: Math.round(descentPct),
    };
  });

  const elevRangeM = $derived(
    minElevationM !== null && maxElevationM !== null
      ? Math.max(0, Math.round(maxElevationM - minElevationM))
      : null,
  );

  const shapeLabel = $derived.by(() => {
    if (courseShape === 'loop') return 'LOOP';
    if (courseShape === 'out_and_back') return 'OUT & BACK';
    if (courseShape === 'point_to_point') return 'POINT-TO-POINT';
    return null;
  });

  function gradeAccentClass(grade: number): string {
    if (grade >= 0.14) return 'text-danger-red';
    if (grade >= 0.08) return 'text-summit-orange';
    return 'text-ink';
  }
</script>

<div
  class="grid grid-cols-1 md:grid-cols-2 {embedded
    ? 'divide-y divide-grid-line md:divide-y-0 md:divide-x'
    : 'lg:gap-4'}"
>
  <!-- Left: 7-Bucket Grade Distribution + Elevation Envelope -->
  <section class="bg-sheet p-4 {embedded ? '' : 'border-b border-outline-variant lg:rounded-lg lg:border'}">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line pb-2.5">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
          stacked_bar_chart
        </span>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          {localeStore.t('Grade Distribution', 'Distribusi Gradien')}
        </h2>
      </div>
      <div class="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tabular-nums">
        {#if itraPoints !== null}
          {@const itraColor = itraPointColor(itraPoints)}
          <span
            class="inline-flex h-5 items-center gap-1 rounded-sm border border-transparent bg-[#18181B] px-1.5 font-mono text-[10px] font-semibold leading-none text-white dark:border-white/20"
            title={itraPointsEstimated
              ? `Estimated ~${itraPoints} ITRA pts${itraCategory ? ` (Cat. ${itraCategory})` : ''} from GPX km-effort`
              : `Official ITRA ${itraPoints} pts${itraCategory ? ` (Cat. ${itraCategory})` : ''}`}
          >
            <span class="tracking-tight text-white/90">{itraPointsEstimated ? '~ITRA' : 'ITRA'}</span>
            <span
              class="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-[1.5px] text-[9px] font-bold leading-none"
              style="border-color: {itraColor}; color: {itraColor};"
            >
              {itraPoints}
            </span>
          </span>
        {/if}
        {#if shapeLabel}
          <span class="rounded-sm border border-outline-variant bg-sheet-alt px-1.5 py-0.5 text-ink-muted">
            {shapeLabel}
          </span>
        {/if}
      </div>
    </div>

    <!-- Peak / Low / Range Telemetry Strip -->
    {#if maxElevationM !== null && minElevationM !== null}
      <div class="mt-3 grid grid-cols-3 divide-x divide-grid-line overflow-hidden rounded-md border border-grid-line bg-sheet-alt text-center">
        <div class="px-2 py-1.5">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">{localeStore.t('Peak', 'Puncak')}</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
            {formatElevation(maxElevationM)}
          </div>
        </div>
        <div class="px-2 py-1.5">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">{localeStore.t('Low', 'Terendah')}</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
            {formatElevation(minElevationM)}
          </div>
        </div>
        <div class="px-2 py-1.5">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">{localeStore.t('Vert Span', 'Rentang Elev')}</div>
          <div class="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
            {elevRangeM !== null ? `${elevRangeM.toLocaleString('en-US')} m` : '—'}
          </div>
        </div>
      </div>
    {/if}

    {#if gradeDistribution.length > 0}
      <!-- Stacked 7-Bucket Horizontal Bar -->
      <div
        class="mt-3 flex h-3 w-full overflow-hidden rounded-full border border-outline-variant bg-sheet-alt"
        role="img"
        aria-label={`Course grade breakdown: ${summaryShares.climbPct}% climb, ${summaryShares.flatPct}% flat, ${summaryShares.descentPct}% descent`}
      >
        {#each gradeDistribution as bucket (bucket.id)}
          {#if bucket.pct > 0}
            <div
              style={`width: ${bucket.pct}%; background-color: ${bucket.color};`}
              title={`${bucket.label} (${bucket.rangeLabel}): ${formatMetric(bucket.distKm, 1, ' km')} (${bucket.pct.toFixed(0)}%)`}
              class="h-full border-r border-white/25 last:border-r-0"
            ></div>
          {/if}
        {/each}
      </div>

      <!-- Compact Uphill / Flat / Downhill Summary -->
      <div class="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
        <span>{localeStore.t('DESC', 'TURUN')} {summaryShares.descentPct}%</span>
        <span>{localeStore.t('FLAT', 'DATAR')} {summaryShares.flatPct}%</span>
        <span>{localeStore.t('CLIMB', 'NAIK')} {summaryShares.climbPct}%</span>
      </div>

      <!-- 7-Row Table -->
      <div class="mt-2.5 divide-y divide-grid-line">
        {#each gradeDistribution as bucket (bucket.id)}
          <div class="flex items-center justify-between gap-2 py-1.5 text-xs">
            <div class="flex items-center gap-2 min-w-0">
              <span
                class="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={`background-color: ${bucket.color};`}
                aria-hidden="true"
              ></span>
              <span class="truncate font-sans text-xs text-ink">{bucket.label}</span>
              <span class="hidden sm:inline shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
                {bucket.rangeLabel}
              </span>
            </div>
            <div class="flex shrink-0 items-center gap-2.5 font-mono text-xs tabular-nums">
              <span class="font-semibold text-ink">{formatMetric(bucket.distKm, 1, ' km')}</span>
              <span class="w-9 text-right text-[11px] text-ink-muted">{Math.round(bucket.pct)}%</span>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="mt-3 font-sans text-xs text-ink-muted">
        {localeStore.t('No elevation profile available to compute grade distribution.', 'Profil elevasi tidak tersedia untuk menghitung distribusi gradien.')}
      </p>
    {/if}
  </section>

  <!-- Right: Top 5 Hardest Climbs (T1–T5) -->
  <section class="bg-sheet p-4 {embedded ? '' : 'border-b border-outline-variant md:border-l lg:rounded-lg lg:border'}">
    <div class="flex items-center justify-between gap-2 border-b border-grid-line pb-2.5">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px] text-summit-orange" aria-hidden="true">
          landscape
        </span>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          {localeStore.t('Hardest Climbs', 'Tanjakan Terberat')}
        </h2>
      </div>
      <span class="font-mono text-[11px] tabular-nums text-ink-muted">
        Top {topClimbs.length}
      </span>
    </div>

    {#if topClimbs.length > 0}
      <ul class="mt-3 space-y-2">
        {#each topClimbs as climb (climb.tag)}
          <li>
            <button
              type="button"
              onmouseenter={() => onHoverKm?.((climb.fromKm + climb.toKm) / 2)}
              onmouseleave={() => onHoverKm?.(null)}
              onclick={() => onSelectClimb?.(climb)}
              class="flex w-full items-center justify-between gap-3 rounded-md border border-outline-variant bg-sheet-alt px-3 py-2 text-left hover:border-ink/40 transition-colors duration-100"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span
                  class="inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-sm border border-summit-orange/40 bg-status-caution-bg font-mono text-[11px] font-bold tabular-nums text-summit-orange"
                >
                  {climb.tag}
                </span>
                <div class="min-w-0">
                  <div class="font-mono text-xs font-semibold tabular-nums text-ink">
                    KM {formatMetric(climb.fromKm, 1)}–{formatMetric(climb.toKm, 1)}
                  </div>
                  <div class="truncate font-mono text-[10px] tabular-nums text-ink-muted">
                    +{climb.gainM.toLocaleString('en-US')} m {localeStore.t('in', 'dalam')} {formatMetric(climb.distKm, 1, ' km')}{climb.peakElevationM !== null
                      ? ` · ${localeStore.t('peak', 'puncak')} ${climb.peakElevationM.toLocaleString('en-US')} m`
                      : ''}
                  </div>
                </div>
              </div>

              <div class="shrink-0 text-right">
                <div class="font-mono text-sm font-bold tabular-nums {gradeAccentClass(climb.avgGrade)}">
                  {formatGrade(climb.avgGrade, 1)}
                </div>
                <div class="font-sans text-[9px] uppercase tracking-wider text-ink-muted">
                  {localeStore.t('avg grade', 'rata grd')}
                </div>
              </div>
            </button>
          </li>
        {/each}
      </ul>
      <p class="mt-2.5 font-sans text-[10px] text-ink-muted">
        {localeStore.t(
          'Detected sustained climbs ≥ 80 m net gain without dropping > 30 m. Hover or tap a climb to inspect on map & elevation chart.',
          'Tanjakan berkelanjutan ≥ 80 m elevasi bersih tanpa turun > 30 m. Arahkan kursor atau ketuk untuk melihat di peta & grafik.',
        )}
      </p>
    {:else}
      <div class="mt-3 rounded-md border border-dashed border-outline-variant p-4 font-sans text-xs text-ink-muted">
        {localeStore.t('No sustained climbs ≥ 80 m net gain detected on this route.', 'Tidak ada tanjakan berkelanjutan ≥ 80 m yang terdeteksi di rute ini.')}
      </div>
    {/if}
  </section>
</div>
