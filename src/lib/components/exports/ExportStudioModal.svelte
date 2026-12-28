<script lang="ts">
  import type {
    AltitudeAcclimatization,
    CotStatus,
    NutritionTargets,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
    SegmentOverride,
  } from '../../types/domain.ts';
  import {
    buildEnrichedGpx,
    buildRoadbookCsv,
    computeNightBands,
    computeNutritionPlan,
    downloadTextFile,
    encodeCrewShareHash,
    encodePlanShareHash,
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatGrade,
    formatMetric,
    formatPace,
    interpolatePointAtKm,
    type CrewSharePayload,
    type EditablePlanSharePayload,
  } from '../../engine/index.ts';
  import { renderLockScreenCanvas } from '../../engine/lockScreenCanvas.ts';
  import { supportPromptStore } from '../../stores/supportPromptStore.svelte.ts';
  import { localeStore } from '../../stores/locale.svelte.ts';

  type ExportTab = 'lockscreen' | 'credit_card' | 'a4_sheet' | 'gpx_crew';
  type PocketFormat = 'a6_card' | 'wristband';

  interface Props {
    open: boolean;
    initialTab?: ExportTab;
    planName: string;
    subtitle: string;
    tzLabel?: string;
    raceId?: string | null;
    categoryId?: string | null;
    raceDateISO?: string | null;
    flagOffTime?: string;
    flagOffUnset?: boolean;
    fatigueDrift?: number;
    altitudeAcclimatization?: AltitudeAcclimatization;
    segmentOverrides?: SegmentOverride[];
    startTimeISO: string;
    course: PreprocessedCourse | null;
    waypoints: PlanWaypoint[];
    result: PaceStrategyResult | null;
    nutritionTargets: NutritionTargets;
    onClose: () => void;
  }

  let {
    open,
    initialTab = 'lockscreen',
    planName,
    subtitle,
    tzLabel = '',
    raceId = null,
    categoryId = null,
    raceDateISO = null,
    flagOffTime = '00:00',
    flagOffUnset = false,
    fatigueDrift = 0.08,
    altitudeAcclimatization = 'lowland',
    segmentOverrides = [],
    startTimeISO,
    course,
    waypoints,
    result,
    nutritionTargets,
    onClose,
  }: Props = $props();

  let activeTab = $state<ExportTab>('lockscreen');
  let pocketFormat = $state<PocketFormat>('a6_card');
  let bibNumber = $state('1042');
  let sosContact = $state('Race HQ / ICE Contact');
  let copyCrewSuccess = $state(false);
  let copyPlanSuccess = $state(false);
  let canvasEl: HTMLCanvasElement | null = $state(null);

  $effect(() => {
    if (open) {
      activeTab = initialTab;
    }
  });

  const nutritionSummary = $derived(
    result ? computeNutritionPlan(result.legs, nutritionTargets) : null,
  );

  const gearNotes = $derived(
    waypoints.filter((wp) => Boolean(wp.note && wp.note.trim().length > 0)),
  );

  const nightBands = $derived(
    result && result.feasible ? computeNightBands(startTimeISO, result.intervals) : [],
  );

  function legTouchesNight(fromKm: number, toKm: number): boolean {
    return nightBands.some((b) => b.toKm > fromKm + 0.05 && b.fromKm < toKm - 0.05);
  }

  const terrainSummary = $derived.by(() => {
    const dist = course?.gradeDistribution ?? [];
    let climbPct = 0;
    let flatPct = 0;
    let descentPct = 0;
    for (const b of dist) {
      if (b.id === 'gentle_climb' || b.id === 'climb' || b.id === 'steep_climb') {
        climbPct += b.pct;
      } else if (b.id === 'flat') {
        flatPct += b.pct;
      } else {
        descentPct += b.pct;
      }
    }
    const hasDist = dist.length > 0;
    const topClimbs = (course?.topClimbs ?? []).slice(0, 3);
    return {
      hasDist,
      climbPct: Math.round(climbPct),
      flatPct: Math.round(flatPct),
      descentPct: Math.round(descentPct),
      topClimbs,
    };
  });

  // For >12-leg ultras (e.g. BTS100 170K), auto-split the 210×28mm Pace Wristband across Part 1 & Part 2
  const wristbandStrips = $derived.by(() => {
    const legs = result?.legs ?? [];
    if (legs.length === 0) return [];
    if (legs.length > 12) {
      const splitIdx = Math.ceil(legs.length / 2);
      return [
        {
          id: 'part1',
          caption: `WRISTBAND PART 1 OF 2 (LEGS 1–${splitIdx} · 210 × 28 MM)`,
          anchorTag: `PT 1/2`,
          legs: legs.slice(0, splitIdx),
          totalLegs: legs.length,
          offset: 0,
        },
        {
          id: 'part2',
          caption: `WRISTBAND PART 2 OF 2 (LEGS ${splitIdx + 1}–${legs.length} · 210 × 28 MM)`,
          anchorTag: `PT 2/2`,
          legs: legs.slice(splitIdx),
          totalLegs: legs.length,
          offset: splitIdx,
        },
      ];
    }
    return [
      {
        id: 'primary',
        caption: 'WRISTBAND STRIP 1 · CUT ALONG DASHED OUTLINE (210 × 28 MM)',
        anchorTag: `GO ${formatClockTime(startTimeISO, 0)}`,
        legs,
        totalLegs: legs.length,
        offset: 0,
      },
      {
        id: 'spare',
        caption: 'WRISTBAND STRIP 2 · SPARE / 500ML FLASK WRAP (210 × 28 MM)',
        anchorTag: `GO ${formatClockTime(startTimeISO, 0)}`,
        legs,
        totalLegs: legs.length,
        offset: 0,
      },
    ];
  });

  function cleanCpName(name: string): string {
    return name.replace(/\s*\(KM\s*[\d.]+\)/i, '').trim();
  }

  function compactWristbandCp(name: string, globalIndex: number, total: number): string {
    const cleaned = cleanCpName(name);
    if (globalIndex === total - 1 || /^finish/i.test(cleaned)) return 'FIN';
    const wsMatch = cleaned.match(/^(WS|CP|AS|DB)\s*(\d+)/i);
    if (wsMatch) return `${wsMatch[1]!.toUpperCase()}${wsMatch[2]}`;
    const words = cleaned.split(/[\s/\-_]+/).filter(Boolean);
    if (words.length >= 2 && cleaned.length > 7) {
      return `${words[0]!.slice(0, 4)}${words[1]!.slice(0, 3)}`.toUpperCase();
    }
    return cleaned.slice(0, 7).toUpperCase();
  }

  // Reusable inline SVG geometry for both A6 Vest Card Front and A4 PDF Crew Roadbook
  const courseProfileSvg = $derived.by(() => {
    if (!course || !result || !result.feasible || course.points.length < 2) return null;
    const valid = course.points.filter(
      (pt): pt is typeof pt & { ele: number } => pt.ele !== null && Number.isFinite(pt.ele),
    );
    if (valid.length < 2) return null;

    const totalDistKm = Math.max(result.totalDistKm, course.distanceKm, 0.1);
    let minEle = Infinity;
    let maxEle = -Infinity;
    let peakPt = valid[0]!;
    for (const pt of valid) {
      if (pt.ele < minEle) minEle = pt.ele;
      if (pt.ele > maxEle) {
        maxEle = pt.ele;
        peakPt = pt;
      }
    }
    if (!Number.isFinite(minEle) || !Number.isFinite(maxEle)) return null;

    const W = 720;
    const H = 96;
    const padX = 8;
    const padTop = 12;
    const padBottom = 10;
    const plotW = W - padX * 2;
    const plotH = H - padTop - padBottom;
    const eleSpan = Math.max(80, maxEle - minEle);

    const xForKm = (km: number) =>
      padX + Math.min(1, Math.max(0, km / totalDistKm)) * plotW;
    const yForEle = (ele: number) =>
      padTop + plotH - ((ele - minEle) / eleSpan) * plotH;

    // Evenly sample up to 160 points while retaining start, peak, and finish
    const targetCount = 160;
    const step = Math.max(1, Math.floor(valid.length / targetCount));
    const sampled: typeof valid = [];
    for (let i = 0; i < valid.length; i += step) {
      sampled.push(valid[i]!);
    }
    if (sampled[sampled.length - 1] !== valid[valid.length - 1]) {
      sampled.push(valid[valid.length - 1]!);
    }

    const coords = sampled.map((pt) => ({
      x: Number(xForKm(pt.cumDistMeters / 1000).toFixed(1)),
      y: Number(yForEle(pt.ele).toFixed(1)),
    }));
    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x} ${c.y}`)
      .join(' ');
    const baseY = Number((padTop + plotH).toFixed(1));
    const areaPath = `${linePath} L${coords[coords.length - 1]!.x} ${baseY} L${coords[0]!.x} ${baseY} Z`;

    const y1500 =
      minEle < 1500 && maxEle > 1500 ? Number(yForEle(1500).toFixed(1)) : null;

    const nightRects = nightBands.map((band) => {
      const x1 = xForKm(band.fromKm);
      const x2 = xForKm(band.toKm);
      return {
        x: Number(x1.toFixed(1)),
        w: Number(Math.max(2, x2 - x1).toFixed(1)),
      };
    });

    const cpDots = result.legs.map((leg, idx) => {
      const pt = interpolatePointAtKm(course.points, leg.toKm);
      const ele = pt?.ele ?? minEle;
      return {
        x: Number(xForKm(leg.toKm).toFixed(1)),
        y: Number(yForEle(ele).toFixed(1)),
        isFinish: idx === result.legs.length - 1,
        name: cleanCpName(leg.toName),
        km: leg.toKm,
      };
    });

    return {
      W,
      H,
      padX,
      padTop,
      plotW,
      plotH,
      baseY,
      minEle: Math.round(minEle),
      maxEle: Math.round(maxEle),
      peakX: Number(xForKm(peakPt.cumDistMeters / 1000).toFixed(1)),
      peakY: Number(yForEle(peakPt.ele).toFixed(1)),
      linePath,
      areaPath,
      y1500,
      nightRects,
      cpDots,
    };
  });

  const crewShareUrl = $derived.by(() => {
    if (!result || !result.feasible || typeof window === 'undefined') return '';
    const noteById = new Map(waypoints.map((wp) => [wp.id, wp.note]));
    const payload: CrewSharePayload = {
      v: 1,
      planName,
      startTimeISO,
      distanceKm: result.totalDistKm,
      elevationGainM: result.totalGainM,
      targetTotalSec: result.targetTotalSec,
      totalRestSec: result.totalRestSec,
      baseFlatPaceSecPerKm: result.baseFlatPaceSecPerKm,
      bibNumber: bibNumber.trim() || undefined,
      sosContact: sosContact.trim() || undefined,
      raceId,
      categoryId,
      nutritionTargets,
      legs: result.legs.map((leg, i) => {
        const nut = nutritionSummary?.legs[i];
        const carry = nut
          ? `${nut.gelsCount}g${nut.solidServings > 0 ? `+${nut.solidServings}s` : ''} · ${nut.flasksCount}×500ml · ${nut.saltCapsCount}Na`
          : undefined;
        return {
          name: leg.toName,
          km: Number(leg.toKm.toFixed(1)),
          etaSec: Math.round(leg.arrivalSec),
          restSec: Math.round(leg.restSec),
          etdSec: Math.round(leg.departureSec),
          cotSec: leg.cotSec !== null ? Math.round(leg.cotSec) : null,
          marginSec: leg.cotMarginSec !== null ? Math.round(leg.cotMarginSec) : null,
          status: leg.cotStatus,
          carry,
          note: leg.waypointId ? noteById.get(leg.waypointId) : undefined,
        };
      }),
    };
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}${encodeCrewShareHash(payload)}`;
  });

  const editablePlanUrl = $derived.by(() => {
    if (!result || !result.feasible || typeof window === 'undefined') return '';
    const payload: EditablePlanSharePayload = {
      v: 1,
      raceId,
      categoryId,
      planName,
      raceDateISO,
      flagOffTime,
      targetTotalSec: Math.round(result.targetTotalSec),
      fatigueDrift,
      altitudeAcclimatization,
      nutritionTargets,
      waypoints: waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: Number(wp.km.toFixed(2)),
        type: wp.type,
        restSec: Math.round(wp.restSec),
        cotMin: wp.cotMin,
        note: wp.note?.trim() || undefined,
      })),
      segmentOverrides: segmentOverrides.map((ov) => ({
        fromKm: Number(ov.fromKm.toFixed(2)),
        toKm: Number(ov.toKm.toFixed(2)),
        terrainMult: ov.terrainMult,
        lockedPaceSecPerKm: ov.lockedPaceSecPerKm,
      })),
    };
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}${encodePlanShareHash(payload)}`;
  });

  function printCotTextClass(status: CotStatus): string {
    switch (status) {
      case 'missed':
        return 'text-[#DC2626]';
      case 'tight':
        return 'text-[#F97316]';
      case 'safe':
        return 'text-[#15803D]';
      default:
        return 'text-[#475569]';
    }
  }

  // Render high-DPI 1170×2532 Lock-Screen v2 canvas whenever inputs or tab change
  $effect(() => {
    if (!open || activeTab !== 'lockscreen' || !canvasEl || !result || !result.feasible) return;
    renderLockScreenCanvas(canvasEl, {
      planName,
      subtitle,
      startTimeISO,
      flagOffUnset,
      bibNumber,
      sosContact,
      points: course?.points ?? [],
      result,
      nutritionTargets,
    });
  });

  function slugify(text: string): string {
    return (
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'trailarc-plan'
    );
  }

  function downloadLockScreenPng() {
    if (!result || !result.feasible) return;
    const offscreen = canvasEl ?? document.createElement('canvas');
    renderLockScreenCanvas(offscreen, {
      planName,
      subtitle,
      startTimeISO,
      flagOffUnset,
      bibNumber,
      sosContact,
      points: course?.points ?? [],
      result,
      nutritionTargets,
    });
    const url = offscreen.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugify(planName)}-lockscreen.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    supportPromptStore.notifyExport('Lock-Screen PNG');
  }

  function downloadCsv() {
    if (!result || !result.feasible) return;
    const csv = buildRoadbookCsv({
      planName,
      startTimeISO,
      result,
      waypoints,
      nutritionTargets,
      course,
    });
    downloadTextFile(`${slugify(planName)}-roadbook.csv`, csv, 'text/csv;charset=utf-8');
    supportPromptStore.notifyExport('Roadbook CSV');
  }

  function downloadEnrichedGpx() {
    if (!course) return;
    const xml = buildEnrichedGpx({
      planName,
      course,
      waypoints,
      result,
      startTimeISO,
      nutritionTargets,
    });
    downloadTextFile(
      `${slugify(planName)}-trailarc.gpx`,
      xml,
      'application/gpx+xml;charset=utf-8',
    );
    supportPromptStore.notifyExport('Waypoint GPX');
  }

  async function copyCrewLink() {
    if (!crewShareUrl) return;
    try {
      await navigator.clipboard.writeText(crewShareUrl);
      copyCrewSuccess = true;
      setTimeout(() => (copyCrewSuccess = false), 2500);
    } catch {
      copyCrewSuccess = false;
    }
  }

  async function copyPlanLink() {
    if (!editablePlanUrl) return;
    try {
      await navigator.clipboard.writeText(editablePlanUrl);
      copyPlanSuccess = true;
      setTimeout(() => (copyPlanSuccess = false), 2500);
    } catch {
      copyPlanSuccess = false;
    }
  }

  function triggerPrint() {
    window.print();
    supportPromptStore.notifyExport(
      activeTab === 'credit_card'
        ? pocketFormat === 'wristband'
          ? 'Pace Wristband'
          : 'A6 Vest Card'
        : 'PDF Roadbook',
    );
  }

  $effect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (open && !e.defaultPrevented && e.key === 'Escape' && !supportPromptStore.modalOpen) {
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && result && result.feasible}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="ta-print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="export-studio-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div
      class="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-outline-variant bg-sheet"
    >
      <!-- Row 1: Title + Pinned Top-Right Square Close Button (hidden in @media print) -->
      <div class="ta-no-print border-b border-grid-line bg-sheet-alt px-3.5 py-2.5 sm:px-5 sm:py-3">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined shrink-0 text-[20px] text-trail-emerald" aria-hidden="true">
              ios_share
            </span>
            <div class="min-w-0">
              <h2
                id="export-studio-title"
                class="truncate font-display text-lg sm:text-xl font-extrabold uppercase tracking-tight text-ink"
              >
                {localeStore.t('Race-Day Exports & Share', 'Ekspor & Bagikan Hari Lomba')}
              </h2>
              <p class="truncate font-sans text-[11px] text-ink-muted">{planName}</p>
            </div>
          </div>

          <button
            type="button"
            onclick={onClose}
            aria-label={localeStore.t('Close export studio', 'Tutup studio ekspor')}
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
          </button>
        </div>

        <!-- Row 2: Compact Single-Row 4-Tab Bar -->
        <div
          class="mt-2.5 grid grid-cols-4 gap-1 rounded-md border border-outline-variant bg-sheet p-1"
          role="tablist"
          aria-label={localeStore.t('Export format', 'Format ekspor')}
        >
          {#each [
            { id: 'lockscreen', short: 'PNG', full: localeStore.t('Lock-Screen PNG', 'Lock-Screen PNG'), icon: 'smartphone' },
            { id: 'credit_card', short: localeStore.t('Vest/Band', 'Saku/Gelang'), full: localeStore.t('Vest Card / Band', 'Kartu Saku / Gelang'), icon: 'badge' },
            { id: 'a4_sheet', short: 'A4/CSV', full: 'A4 PDF / CSV', icon: 'description' },
            { id: 'gpx_crew', short: localeStore.t('Links/GPX', 'Tautan/GPX'), full: localeStore.t('Links & Watch GPX', 'Tautan & GPX Jam'), icon: 'share' },
          ] as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onclick={() => (activeTab = tab.id as ExportTab)}
              class="inline-flex items-center justify-center gap-1 rounded px-1.5 py-1.5 font-sans text-[11px] sm:text-xs font-semibold transition-colors duration-100 {activeTab === tab.id
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet-alt hover:text-ink'}"
            >
              <span class="material-symbols-outlined text-[14px] sm:text-[15px]" aria-hidden="true">
                {tab.icon}
              </span>
              <span class="sm:hidden truncate">{tab.short}</span>
              <span class="hidden sm:inline truncate">{tab.full}</span>
            </button>
          {/each}
        </div>
      </div>

      <!-- Context-Aware Bib / SOS + Action Bar (Buttons cleanly stacked BELOW Bib & SOS on mobile!) -->
      {#if activeTab !== 'gpx_crew'}
        <div
          class="ta-no-print flex flex-col gap-2 border-b border-grid-line bg-sheet-alt px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-2"
        >
          <div class="flex items-center gap-2 sm:gap-3">
            <label class="flex shrink-0 items-center gap-1.5 font-sans text-xs font-medium text-ink-muted">
              <span>Bib</span>
              <input
                type="text"
                bind:value={bibNumber}
                placeholder="1042"
                class="w-20 rounded-md border border-outline-variant bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
              />
            </label>

            <label class="flex min-w-0 flex-1 items-center gap-1.5 font-sans text-xs font-medium text-ink-muted sm:flex-initial">
              <span class="shrink-0">SOS</span>
              <input
                type="text"
                bind:value={sosContact}
                placeholder={localeStore.t('Race HQ / ICE Phone', 'No. Darurat / Panitia')}
                class="w-full rounded-md border border-outline-variant bg-sheet px-2 py-1 font-sans text-xs text-ink focus:border-trail-emerald focus:outline-none sm:w-52"
              />
            </label>
          </div>

          <div class="w-full sm:w-auto sm:shrink-0">
            {#if activeTab === 'lockscreen'}
              <button
                type="button"
                onclick={downloadLockScreenPng}
                class="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-trail-emerald px-3.5 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover sm:w-auto transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">download</span>
                <span>{localeStore.t('Download PNG', 'Unduh PNG')}</span>
              </button>
            {:else}
              <div class="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1.5">
                <button
                  type="button"
                  onclick={downloadCsv}
                  class="inline-flex items-center justify-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-ink/40 hover:bg-sheet-alt"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">table_view</span>
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onclick={triggerPrint}
                  class="inline-flex items-center justify-center gap-1.5 rounded-md bg-trail-emerald px-3.5 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">print</span>
                  <span>{localeStore.t('Print / PDF', 'Cetak / PDF')}</span>
                </button>
              </div>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Preview Body (ta-print-body switches overflow to visible in @media print) -->
      <div class="ta-print-body flex-1 overflow-y-auto p-3.5 sm:p-5">
        {#if activeTab === 'lockscreen'}
          <div class="flex flex-col items-center gap-5 lg:flex-row lg:items-start lg:justify-center">
            <!-- Permanently Dark 9:19.5 Lock-Screen Preview -->
            <div
              class="w-full max-w-[292px] sm:max-w-[318px] overflow-hidden rounded-[22px] border-4 border-[#1E293B] bg-[#060E20]"
            >
              <canvas
                bind:this={canvasEl}
                class="block h-auto w-full"
                aria-label="9:19.5 Mobile Lock-Screen Pace Card preview"
              ></canvas>
            </div>

            <div class="max-w-sm space-y-3 font-sans text-sm text-ink-muted">
              <h3 class="font-display text-xl font-bold uppercase text-ink">
                {localeStore.t('Race-Day Lock-Screen Card (1170×2532)', 'Kartu Lock-Screen Hari Lomba (1170×2532)')}
              </h3>
              <p>
                {localeStore.t(
                  'Rendered on OLED Abyssal Navy (#060E20) with top OS-clock safe clearance and bottom swipe-bar padding for zero-glare dawn checks.',
                  'Dirancang pada latar gelap OLED (#060E20) dengan ruang aman untuk jam layar di atas dan tombol bawah agar nyaman dilihat saat lari malam/subuh.',
                )}
              </p>
              <ul class="list-disc space-y-1.5 pl-5 text-xs">
                <li>
                  <strong>{localeStore.t('Mini elevation profile', 'Profil elevasi mini')}</strong>
                  {localeStore.t(
                    ' with dusk/night headlamp bands, checkpoint dots, 1,500m line, and summit peak callout',
                    ' dengan zona malam headlamp, titik checkpoint, garis 1.500m, dan penanda puncak',
                  )}
                </li>
                <li>
                  <strong>{localeStore.t('Dynamic splits table', 'Tabel split dinamis')}</strong>
                  {localeStore.t(
                    ' fitting up to 18 legs through Finish (CP · KM · +D · ETA · COT clock & margin)',
                    ' memuat hingga 18 etape sampai Finis (CP · KM · +D · ETA · jam & margin COT)',
                  )}
                </li>
                <li>
                  <strong>{localeStore.t('Unclipped fueling & cadence bar', 'Bar nutrisi & jadwal asupan')}</strong> (<span class="font-mono tabular-nums">{nutritionTargets.carbsPerHr}g/h · {nutritionTargets.fluidsMlPerHr}ml/h · {nutritionTargets.sodiumMgPerHr ?? 600}mg Na/h</span>)
                </li>
                <li>
                  <strong>{localeStore.t('SOS / ICE safety footer', 'Catatan darurat SOS / ICE')}</strong>
                  {localeStore.t(' printed at the bottom for emergencies', ' tercetak di bagian bawah untuk keadaan darurat')}
                </li>
              </ul>
            </div>
          </div>
        {:else if activeTab === 'credit_card'}
          <!-- Tab 2: True-Scale A6 Vest Pocket Card (105×148mm) OR Pace Wristband (210×28mm) -->
          <div class="ta-print-sheet space-y-4">
            <div class="ta-no-print flex flex-wrap items-center justify-between gap-2">
              <div
                class="inline-flex gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
                role="group"
                aria-label={localeStore.t('Pocket print format', 'Format cetak saku')}
              >
                <button
                  type="button"
                  onclick={() => (pocketFormat = 'a6_card')}
                  class="rounded px-3 py-1 font-sans text-xs font-semibold transition-colors duration-100 {pocketFormat === 'a6_card'
                    ? 'bg-trail-emerald text-white'
                    : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
                >
                  {localeStore.t('A6 Vest Card (105×148mm)', 'Kartu Saku A6 (105×148mm)')}
                </button>
                <button
                  type="button"
                  onclick={() => (pocketFormat = 'wristband')}
                  class="rounded px-3 py-1 font-sans text-xs font-semibold transition-colors duration-100 {pocketFormat === 'wristband'
                    ? 'bg-trail-emerald text-white'
                    : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
                >
                  {localeStore.t('Pace Wristband (210×28mm)', 'Gelang Pace (210×28mm)')}
                </button>
              </div>

              <p class="font-sans text-[11px] text-ink-muted">
                {#if pocketFormat === 'a6_card'}
                  {localeStore.t(
                    'Prints at true 105 × 148 mm (¼ A4) with dashed cut/fold lines — fits any vest pocket or zip-lock bag.',
                    'Dicetak ukuran asli 105 × 148 mm (¼ A4) dengan garis potong/lipat — pas di saku vest atau plastik zip-lock.',
                  )}
                {:else if result.legs.length > 12}
                  {localeStore.t(
                    `Auto-split across 2× 210 × 28 mm strips (Part 1 & Part 2) so all ${result.legs.length} checkpoints stay legible.`,
                    `Otomatis terbagi menjadi 2 strip 210 × 28 mm (Bagian 1 & 2) agar semua ${result.legs.length} checkpoint tetap terbaca jelas.`,
                  )}
                {:else}
                  {localeStore.t(
                    'Prints 2× true 210 × 28 mm cut-out strips (1 wrist/flask + 1 spare) — seal with clear packing tape.',
                    'Mencetak 2× strip 210 × 28 mm (1 pergelangan/flask + 1 cadangan) — lapisi selotip bening agar tahan air.',
                  )}
                {/if}
              </p>
            </div>

            {#if pocketFormat === 'a6_card'}
              <div class="ta-print-a6-grid grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
                <!-- FRONT SIDE: Mini Elevation + Splits, +D & COT Clock/Margin -->
                <div class="ta-print-card ta-print-a6-card flex flex-col rounded-[2px] border-2 border-dashed border-[#0F172A] bg-white p-3.5 text-[#0F172A]">
                  <div class="flex items-baseline justify-between gap-2 border-b border-[#0F172A] pb-1.5">
                    <div class="min-w-0">
                      <div class="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#15803D]">
                        FRONT · A6 VEST CARD (105×148MM)
                      </div>
                      <div class="truncate font-display text-[19px] font-extrabold uppercase leading-tight">
                        {planName}
                      </div>
                    </div>
                    <div class="shrink-0 text-right">
                      <div class="font-mono text-[14px] font-bold tabular-nums text-[#15803D]">
                        {formatDuration(result.projectedTotalSec, { compact: true })}
                      </div>
                      <div class="font-mono text-[10px] tabular-nums text-[#475569]">
                        BIB #{bibNumber || '—'}
                      </div>
                    </div>
                  </div>

                  {#if courseProfileSvg}
                    <div class="mt-2 rounded-[2px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 pt-1 pb-1">
                      <div class="flex items-center justify-between font-mono text-[8.5px] uppercase text-[#475569]">
                        <span>PROFILE · {formatMetric(result.totalDistKm, 1, ' KM')}</span>
                        <span class="font-semibold text-[#C2410C]">PEAK {courseProfileSvg.maxEle}m</span>
                      </div>
                      <svg
                        viewBox={`0 0 ${courseProfileSvg.W} ${courseProfileSvg.H}`}
                        class="mt-0.5 block h-11 w-full"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        {#each courseProfileSvg.nightRects as nr}
                          <rect
                            x={nr.x}
                            y={courseProfileSvg.padTop}
                            width={nr.w}
                            height={courseProfileSvg.plotH}
                            fill="#0F172A"
                            fill-opacity="0.07"
                          />
                        {/each}
                        {#if courseProfileSvg.y1500 !== null}
                          <line
                            x1={courseProfileSvg.padX}
                            y1={courseProfileSvg.y1500}
                            x2={courseProfileSvg.W - courseProfileSvg.padX}
                            y2={courseProfileSvg.y1500}
                            stroke="#F97316"
                            stroke-opacity="0.45"
                            stroke-width="1.5"
                            stroke-dasharray="6 4"
                          />
                        {/if}
                        <path d={courseProfileSvg.areaPath} fill="#15803D" fill-opacity="0.14" />
                        <path
                          d={courseProfileSvg.linePath}
                          fill="none"
                          stroke="#15803D"
                          stroke-width="2.5"
                          stroke-linejoin="round"
                        />
                        {#each courseProfileSvg.cpDots as dot}
                          <circle
                            cx={dot.x}
                            cy={dot.y}
                            r={dot.isFinish ? 4.5 : 3.2}
                            fill={dot.isFinish ? '#15803D' : '#F97316'}
                            stroke="#FFFFFF"
                            stroke-width="1.2"
                          />
                        {/each}
                      </svg>
                    </div>
                  {/if}

                  <div class="mt-2 flex-1 overflow-x-auto ta-print-overflow-visible">
                    <table class="w-full border-collapse text-[10px]">
                      <thead>
                        <tr class="border-b border-[#0F172A] font-mono text-[8.5px] uppercase text-[#475569]">
                          <th class="py-1 text-left">CP / Rest</th>
                          <th class="py-1 text-right">KM</th>
                          <th class="py-1 text-right">+D</th>
                          <th class="py-1 text-right">ETA</th>
                          <th class="py-1 text-right">COT</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-dashed divide-[#0F172A]/25">
                        {#each result.legs as leg (leg.index)}
                          {@const isNight = legTouchesNight(leg.fromKm, leg.toKm)}
                          <tr>
                            <td class="max-w-[125px] truncate py-0.5 pr-1.5 font-sans font-medium leading-tight">
                              {#if isNight}
                                <span class="mr-0.5 font-mono text-[8px] font-bold text-[#475569]" title="Night / headlamp leg">☾</span>
                              {/if}
                              <span>{cleanCpName(leg.toName)}</span>
                              {#if leg.restSec > 0}
                                <span class="ml-1 font-mono text-[8.5px] text-[#475569]">
                                  ({Math.round(leg.restSec / 60)}m)
                                </span>
                              {/if}
                            </td>
                            <td class="py-0.5 px-1 text-right font-mono tabular-nums">
                              {formatMetric(leg.toKm, 1)}
                            </td>
                            <td class="py-0.5 px-1 text-right font-mono tabular-nums text-[#475569]">
                              {formatElevation(leg.gainM, { signed: true, unit: false })}
                            </td>
                            <td class="py-0.5 px-1 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {formatClockTime(startTimeISO, leg.arrivalSec)}
                            </td>
                            <td class="py-0.5 pl-1 text-right font-mono tabular-nums whitespace-nowrap leading-tight">
                              {#if leg.cotSec !== null}
                                <span class="text-[8.5px] text-[#475569]">
                                  {formatClockTime(startTimeISO, leg.cotSec)}
                                </span>
                                <span class="ml-0.5 font-semibold {printCotTextClass(leg.cotStatus)}">
                                  {formatCotMargin(leg.cotMarginSec)}
                                </span>
                              {:else}
                                <span class="text-[#475569]">—</span>
                              {/if}
                            </td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  </div>
                </div>

                <!-- BACK SIDE: Fueling, Intake Cadence, Top Climbs, Drop-Bag & SOS -->
                <div class="ta-print-card ta-print-a6-card flex flex-col justify-between rounded-[2px] border-2 border-dashed border-[#0F172A] bg-white p-3.5 text-[#0F172A]">
                  <div>
                    <div class="flex items-baseline justify-between gap-2 border-b border-[#0F172A] pb-1.5">
                      <div class="min-w-0">
                        <div class="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#15803D]">
                          BACK · FUELING, CLIMBS &amp; SOS
                        </div>
                        <div class="font-mono text-[12px] font-semibold tabular-nums">
                          {formatMetric(result.totalDistKm, 1, ' KM')} · {formatElevation(result.totalGainM, { signed: true })} · {formatPace(result.baseFlatPaceSecPerKm)}
                        </div>
                      </div>
                      <div class="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-[#475569]">
                        START {formatClockTime(startTimeISO, 0)}{tzLabel ? ` ${tzLabel}` : ''}
                      </div>
                    </div>

                    <div class="mt-2.5 grid grid-cols-4 gap-1 rounded-[2px] border border-[#E2E8F0] bg-[#F8FAFC] p-2 text-center">
                      <div>
                        <div class="font-sans text-[8.5px] uppercase text-[#475569]">Carbs/h</div>
                        <div class="font-mono text-[12px] font-bold tabular-nums">{nutritionTargets.carbsPerHr}g</div>
                      </div>
                      <div>
                        <div class="font-sans text-[8.5px] uppercase text-[#475569]">Fluids/h</div>
                        <div class="font-mono text-[12px] font-bold tabular-nums">{nutritionTargets.fluidsMlPerHr}ml</div>
                      </div>
                      <div>
                        <div class="font-sans text-[8.5px] uppercase text-[#475569]">Sodium/h</div>
                        <div class="font-mono text-[12px] font-bold tabular-nums">{nutritionTargets.sodiumMgPerHr ?? 600}mg</div>
                      </div>
                      <div>
                        <div class="font-sans text-[8.5px] uppercase text-[#475569]">Total / Max</div>
                        <div class="font-mono text-[10px] font-bold tabular-nums leading-tight">
                          {#if nutritionSummary}
                            <div>
                              {nutritionSummary.totalGels}g{nutritionSummary.totalSolidServings > 0
                                ? `+${nutritionSummary.totalSolidServings}s`
                                : ''} · {nutritionSummary.totalSaltCaps}Na
                            </div>
                            <div class="text-[8.5px] font-medium text-[#475569]">
                              {(nutritionSummary.totalFluidsMl / 1000).toFixed(1)}L · max {nutritionSummary.maxFlasksPerLeg}×500
                            </div>
                          {:else}
                            —
                          {/if}
                        </div>
                      </div>
                    </div>

                    {#if nutritionSummary}
                      <div class="mt-2 rounded-[2px] border border-[#15803D]/30 bg-[#F0FDF4] px-2.5 py-1.5 text-[10px]">
                        <div class="font-mono text-[9px] font-bold uppercase tracking-wider text-[#15803D]">
                          INTAKE CADENCE (START EARLY · 30–40M)
                        </div>
                        <div class="mt-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#0F172A]">
                          Carbs q{nutritionSummary.cadence.carbsEveryMin ?? 25}m · Sip {nutritionSummary.cadence.sipMlPer15Min}ml/15m · Salt q{nutritionSummary.cadence.saltEveryMin ?? 22}m
                        </div>
                        {#if nutritionSummary.cadence.solidFoodShare > 0}
                          <div class="mt-0.5 font-sans text-[9.5px] text-[#475569]">
                            {nutritionSummary.cadence.solidNote}
                          </div>
                        {/if}
                      </div>
                    {/if}

                    {#if terrainSummary.topClimbs.length > 0}
                      <div class="mt-2.5">
                        <div class="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#C2410C]">
                          Key Climbs (T1–T{terrainSummary.topClimbs.length})
                        </div>
                        <div class="mt-1 space-y-0.5 font-mono text-[9.5px] tabular-nums">
                          {#each terrainSummary.topClimbs as climb (climb.rank)}
                            <div class="flex items-center justify-between gap-2">
                              <span class="font-semibold text-[#0F172A]">
                                T{climb.rank} · KM {climb.fromKm.toFixed(1)}→{climb.toKm.toFixed(1)}
                              </span>
                              <span class="text-[#475569]">
                                +{Math.round(climb.gainM)}m · {formatGrade(climb.avgGrade)} · {climb.distKm.toFixed(1)}k
                              </span>
                            </div>
                          {/each}
                        </div>
                      </div>
                    {/if}

                    <div class="mt-2.5">
                      <div class="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#475569]">
                        Drop-Bag &amp; Aid-Station Notes
                      </div>
                      {#if gearNotes.length > 0}
                        <ul class="mt-1 space-y-0.5 text-[10px] leading-snug">
                          {#each gearNotes.slice(0, 6) as wp (wp.id)}
                            <li>
                              <strong class="font-mono tabular-nums">KM {wp.km.toFixed(1)}</strong> ({cleanCpName(wp.name)}): {wp.note}
                            </li>
                          {/each}
                        </ul>
                      {:else}
                        <p class="mt-1 text-[10px] text-[#475569]">
                          Add checkpoint notes in GPX Pace Studio to print drop-bag, headlamp, and mandatory gear reminders here.
                        </p>
                      {/if}
                    </div>
                  </div>

                  <div class="mt-3 rounded-[2px] border border-[#DC2626]/40 bg-[#FEF2F2] px-2.5 py-2">
                    <div class="flex items-center justify-between gap-2 text-[11px]">
                      <div class="truncate">
                        <span class="font-mono text-[10px] font-bold uppercase text-[#DC2626]">SOS / ICE:</span>
                        <span class="ml-1 font-sans font-semibold text-[#0F172A]">{sosContact || '—'}</span>
                      </div>
                      <div class="shrink-0 font-mono text-[10px] font-bold tabular-nums text-[#0F172A]">
                        BIB #{bibNumber || '—'}
                      </div>
                    </div>
                    <div class="mt-0.5 flex items-center justify-between font-mono text-[9px] text-[#475569]">
                      <span>FOLD ALONG CENTER DASHED LINE · LAMINATE</span>
                      <span>trailarc.run</span>
                    </div>
                  </div>
                </div>
              </div>
            {:else}
              <!-- TRUE-SCALE PACE WRISTBAND (210 × 28 mm, auto-split Part 1 & Part 2 if >12 legs) -->
              <div class="space-y-4">
                {#each wristbandStrips as strip (strip.id)}
                  <div class="space-y-1">
                    <div class="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-[#475569]">
                      <span>{strip.caption}</span>
                      <span>WRAP WITH CLEAR TAPE</span>
                    </div>

                    <div class="overflow-x-auto pb-1 ta-print-overflow-visible">
                      <div class="ta-print-wristband flex min-w-[790px] items-stretch divide-x divide-[#0F172A]/40 border-2 border-dashed border-[#0F172A] bg-white text-[#0F172A]">
                        <!-- Left Anchor: Race + Goal + Bib -->
                        <div class="flex w-[100px] shrink-0 flex-col justify-between bg-[#0F172A] px-2 py-1 text-white">
                          <div class="truncate font-display text-[11.5px] font-extrabold uppercase leading-tight">
                            {planName}
                          </div>
                          <div class="font-mono text-[11px] font-bold tabular-nums text-[#4ADE80]">
                            {formatDuration(result.projectedTotalSec, { compact: true })}
                          </div>
                          <div class="flex items-center justify-between font-mono text-[8px] tabular-nums text-[#CBD5E1]">
                            <span>{strip.anchorTag}</span>
                            <span>#{bibNumber || '—'}</span>
                          </div>
                        </div>

                        <!-- Checkpoint Columns -->
                        {#each strip.legs as leg, idx (leg.index)}
                          {@const globalIdx = strip.offset + idx}
                          {@const isFinish = globalIdx === strip.totalLegs - 1}
                          <div
                            class="flex min-w-[44px] flex-1 flex-col justify-between px-1 py-1 text-center {isFinish
                              ? 'bg-[#F0FDF4]'
                              : idx % 2 === 1
                                ? 'bg-[#F8FAFC]'
                                : 'bg-white'}"
                          >
                            <div class="truncate font-display text-[10px] font-extrabold uppercase leading-none {isFinish ? 'text-[#15803D]' : 'text-[#0F172A]'}">
                              {compactWristbandCp(leg.toName, globalIdx, strip.totalLegs)}
                            </div>
                            <div class="font-mono text-[8px] leading-none tabular-nums text-[#475569]">
                              {formatMetric(leg.toKm, 0)}k {formatElevation(leg.gainM, { signed: true, unit: false })}
                            </div>
                            <div class="font-mono text-[10.5px] font-bold leading-none tabular-nums text-[#0F172A]">
                              {formatClockTime(startTimeISO, leg.arrivalSec)}
                            </div>
                            <div class="truncate font-mono text-[8px] font-semibold leading-none tabular-nums {printCotTextClass(leg.cotStatus)}">
                              {#if leg.cotSec !== null}
                                {formatClockTime(startTimeISO, leg.cotSec)}
                              {:else}
                                —
                              {/if}
                            </div>
                          </div>
                        {/each}

                        <!-- Right End Tab: Fuel Cadence + SOS -->
                        <div class="flex w-[88px] shrink-0 flex-col justify-between bg-[#FEF2F2] px-1.5 py-1 text-left">
                          <div class="font-mono text-[8px] font-bold uppercase text-[#DC2626]">
                            SOS / ICE
                          </div>
                          <div class="truncate font-sans text-[8.5px] font-semibold leading-tight text-[#0F172A]">
                            {sosContact || '—'}
                          </div>
                          <div class="font-mono text-[7.5px] tabular-nums text-[#475569]">
                            {nutritionTargets.carbsPerHr}g·{nutritionTargets.fluidsMlPerHr}ml·{nutritionTargets.sodiumMgPerHr ?? 600}Na
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {:else if activeTab === 'a4_sheet'}
          <!-- Full A4 Printable Crew Roadbook (with inline Course Elevation SVG, v3.1 Terrain/Climbs, -D/Duration, Night Cues, COT Clock & Margin, Drop-Bag Checklist) -->
          <div class="ta-print-sheet rounded-[2px] border border-[#0F172A] bg-white p-4 sm:p-6 text-[#0F172A]">
            <div class="flex flex-col gap-2 border-b-2 border-[#0F172A] pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
              <div class="min-w-0">
                <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                  TRAILARC CREW ROADBOOK · TRAILARC.RUN
                </div>
                <h3 class="font-display text-[26px] sm:text-[32px] font-extrabold uppercase leading-tight">
                  {planName}
                </h3>
                <div class="font-sans text-[12px] text-[#475569]">
                  {subtitle} · Start {formatClockTime(startTimeISO, 0)}{tzLabel ? ` ${tzLabel}` : ''}{flagOffUnset ? ' (UNSET)' : ''} · Bib #{bibNumber || '—'} · SOS: {sosContact || '—'}
                </div>
              </div>
              <div class="shrink-0 sm:text-right">
                <div class="font-sans text-[10px] uppercase text-[#475569]">Goal Finish · Base Flat</div>
                <div class="font-mono text-[18px] sm:text-[22px] font-semibold tabular-nums whitespace-nowrap text-[#15803D]">
                  {formatDuration(result.projectedTotalSec, { compact: true })} · {formatPace(result.baseFlatPaceSecPerKm)}
                </div>
              </div>
            </div>

            {#if courseProfileSvg}
              <div class="mt-3 rounded-[2px] border border-[#0F172A]/25 bg-[#F8FAFC] p-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] uppercase text-[#475569]">
                  <span class="font-semibold text-[#0F172A]">
                    COURSE ELEVATION PROFILE · {formatMetric(result.totalDistKm, 1, ' KM')} · {formatElevation(result.totalGainM, { signed: true })} / -{Math.round(result.totalLossM).toLocaleString('en-US')}m
                  </span>
                  <div class="flex flex-wrap items-center gap-3 tabular-nums">
                    <span>LOW {courseProfileSvg.minEle}m</span>
                    <span class="font-semibold text-[#C2410C]">PEAK {courseProfileSvg.maxEle}m</span>
                    {#if courseProfileSvg.y1500 !== null}
                      <span class="text-[#F97316]">--- 1,500m ALT</span>
                    {/if}
                    {#if courseProfileSvg.nightRects.length > 0}
                      <span>■ NIGHT / HEADLAMP</span>
                    {/if}
                  </div>
                </div>
                <svg
                  viewBox={`0 0 ${courseProfileSvg.W} ${courseProfileSvg.H}`}
                  class="mt-1.5 block h-20 sm:h-24 w-full"
                  preserveAspectRatio="none"
                  aria-label="Course elevation profile for printed roadbook"
                >
                  {#each courseProfileSvg.nightRects as nr}
                    <rect
                      x={nr.x}
                      y={courseProfileSvg.padTop}
                      width={nr.w}
                      height={courseProfileSvg.plotH}
                      fill="#0F172A"
                      fill-opacity="0.08"
                    />
                  {/each}
                  {#if courseProfileSvg.y1500 !== null}
                    <line
                      x1={courseProfileSvg.padX}
                      y1={courseProfileSvg.y1500}
                      x2={courseProfileSvg.W - courseProfileSvg.padX}
                      y2={courseProfileSvg.y1500}
                      stroke="#F97316"
                      stroke-opacity="0.55"
                      stroke-width="1.2"
                      stroke-dasharray="6 4"
                    />
                  {/if}
                  <path d={courseProfileSvg.areaPath} fill="#15803D" fill-opacity="0.14" />
                  <path
                    d={courseProfileSvg.linePath}
                    fill="none"
                    stroke="#15803D"
                    stroke-width="2.2"
                    stroke-linejoin="round"
                  />
                  {#each courseProfileSvg.cpDots as dot}
                    <line
                      x1={dot.x}
                      y1={dot.y}
                      x2={dot.x}
                      y2={courseProfileSvg.baseY}
                      stroke="#F97316"
                      stroke-opacity="0.25"
                      stroke-width="1"
                      stroke-dasharray="2 2"
                    />
                    <circle
                      cx={dot.x}
                      cy={dot.y}
                      r={dot.isFinish ? 4.5 : 3.2}
                      fill={dot.isFinish ? '#15803D' : '#F97316'}
                      stroke="#FFFFFF"
                      stroke-width="1.2"
                    />
                  {/each}
                </svg>
              </div>
            {/if}

            {#if terrainSummary.hasDist || terrainSummary.topClimbs.length > 0}
              <div class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[2px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 font-mono text-[10px] tabular-nums text-[#0F172A]">
                {#if terrainSummary.hasDist}
                  <span>
                    <strong class="text-[#475569]">TERRAIN:</strong>
                    Climb {terrainSummary.climbPct}% · Flat {terrainSummary.flatPct}% · Desc {terrainSummary.descentPct}%
                  </span>
                {/if}
                {#if terrainSummary.topClimbs.length > 0}
                  <span class="text-[#C2410C]">
                    <strong>KEY CLIMBS:</strong>
                    {#each terrainSummary.topClimbs as c, ci (c.rank)}
                      {ci > 0 ? ' · ' : ' '}T{c.rank} KM {c.fromKm.toFixed(1)}–{c.toKm.toFixed(1)} (+{Math.round(c.gainM)}m @ {formatGrade(c.avgGrade)})
                    {/each}
                  </span>
                {/if}
              </div>
            {/if}

            {#if nutritionSummary}
              <div class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 font-mono text-[10px] tabular-nums text-[#0F172A]">
                <span>
                  <strong class="text-[#15803D]">FUEL:</strong>
                  {nutritionTargets.carbsPerHr}g/h · {nutritionTargets.fluidsMlPerHr}ml/h · {nutritionTargets.sodiumMgPerHr ?? 600}mg Na/h
                </span>
                <span>
                  <strong>CADENCE:</strong>
                  Carbs q{nutritionSummary.cadence.carbsEveryMin ?? 25}m · Sip {nutritionSummary.cadence.sipMlPer15Min}ml/15m · Salt q{nutritionSummary.cadence.saltEveryMin ?? 22}m
                </span>
                <span>
                  <strong>TOTAL:</strong>
                  {nutritionSummary.totalGels}g{nutritionSummary.totalSolidServings > 0 ? `+${nutritionSummary.totalSolidServings}s` : ''} · {(nutritionSummary.totalFluidsMl / 1000).toFixed(1)}L · {nutritionSummary.totalSaltCaps} Na
                </span>
              </div>
            {/if}

            <div class="mt-3 overflow-x-auto ta-print-overflow-visible">
              <table class="w-full min-w-[680px] border-collapse text-left text-[12px]">
                <thead>
                  <tr class="border-b border-[#0F172A] bg-[#F8FAFC] font-mono text-[10px] uppercase text-[#475569]">
                    <th class="px-2 py-2">Leg / Checkpoint</th>
                    <th class="px-2 py-2 text-right">KM</th>
                    <th class="px-2 py-2 text-right">+D / -D</th>
                    <th class="px-2 py-2 text-right">Pace / Dur</th>
                    <th class="px-2 py-2 text-right">ETA</th>
                    <th class="px-2 py-2 text-right">Rest</th>
                    <th class="px-2 py-2 text-right">ETD</th>
                    <th class="px-2 py-2 text-right">COT (Clock / Margin)</th>
                    <th class="px-2 py-2 text-right">Fuel &amp; Na Carry</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-dashed divide-[#0F172A]/20">
                  {#each result.legs as leg, i (leg.index)}
                    {@const nut = nutritionSummary?.legs[i]}
                    {@const wpNote = waypoints.find((w) => w.id === leg.waypointId)?.note?.trim() ?? ''}
                    {@const isNight = legTouchesNight(leg.fromKm, leg.toKm)}
                    <tr>
                      <td class="px-2 py-2">
                        <div class="flex items-center gap-1.5 font-sans font-semibold">
                          <span>{leg.toName}</span>
                          {#if isNight}
                            <span class="rounded-[2px] border border-[#0F172A]/30 bg-[#F1F5F9] px-1 py-0.25 font-mono text-[8.5px] font-bold uppercase text-[#0F172A]">
                              NIGHT
                            </span>
                          {/if}
                        </div>
                        <div class="font-mono text-[10px] text-[#475569]">
                          {formatMetric(leg.distKm, 1, ' km')}{wpNote ? ` · ${wpNote}` : ''}
                        </div>
                      </td>
                      <td class="px-2 py-2 text-right font-mono font-semibold tabular-nums">{formatMetric(leg.toKm, 1)}</td>
                      <td class="px-2 py-2 text-right font-mono text-[11px] tabular-nums leading-tight">
                        <div>{formatElevation(leg.gainM, { signed: true, unit: false })}</div>
                        <div class="text-[9.5px] text-[#475569]">-{Math.round(leg.lossM)}</div>
                      </td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums leading-tight">
                        <div class="font-semibold">{formatPace(leg.avgPaceSecPerKm, false)}</div>
                        <div class="text-[9.5px] text-[#475569]">{formatDuration(leg.movingSec, { compact: true })}</div>
                      </td>
                      <td class="px-2 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">{formatClockTime(startTimeISO, leg.arrivalSec)}</td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums">{leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}</td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">{formatClockTime(startTimeISO, leg.departureSec)}</td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap leading-tight">
                        {#if leg.cotSec !== null}
                          <div class="text-[11px] font-semibold text-[#0F172A]">
                            {formatClockTime(startTimeISO, leg.cotSec)}
                          </div>
                          <div class="text-[10px] font-semibold {printCotTextClass(leg.cotStatus)}">
                            {formatCotMargin(leg.cotMarginSec)}
                          </div>
                        {:else}
                          <span class="text-[#475569]">—</span>
                        {/if}
                      </td>
                      <td class="px-2 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                        {nut
                          ? `${nut.gelsCount}g${nut.solidServings > 0 ? `+${nut.solidServings}s` : ''} · ${nut.flasksCount}×500ml · ${nut.saltCapsCount} Na`
                          : '—'}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>

            {#if gearNotes.length > 0}
              <div class="ta-print-card mt-4 rounded-[2px] border border-[#0F172A]/35 bg-[#F8FAFC] p-3">
                <div class="font-mono text-[10px] font-bold uppercase tracking-wider text-[#0F172A]">
                  CREW &amp; DROP-BAG CHECKLIST
                </div>
                <div class="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-[11px]">
                  {#each gearNotes as wp (wp.id)}
                    <div class="flex items-start gap-1.5">
                      <span class="mt-0.5 inline-block h-3 w-3 shrink-0 rounded-[1px] border border-[#0F172A]"></span>
                      <span>
                        <strong class="font-mono tabular-nums">KM {wp.km.toFixed(1)}</strong> ({cleanCpName(wp.name)}): {wp.note}
                      </span>
                    </div>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {:else}
          <!-- Tab 4: Editable Pace Plan Link (#plan=), Read-Only Crew Link (#crew=), and Watch .GPX -->
          <div class="space-y-4">
            <!-- Card 1 (Full Width Featured): Editable Pace Studio State Link (#plan=...) -->
            <div class="rounded-md border border-trail-emerald/45 bg-sheet p-4 sm:p-5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 text-trail-emerald">
                  <span class="material-symbols-outlined text-[20px]">edit_note</span>
                  <h3 class="font-display text-lg font-bold uppercase text-ink">
                    {localeStore.t('Editable Pace Plan Link (Resume Editing)', 'Tautan Rencana Pace (Lanjut Edit)')}
                  </h3>
                </div>
                <span class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald">
                  {raceId && categoryId
                    ? localeStore.t('Auto-Loads Official GPX', 'Muat GPX Resmi Otomatis')
                    : localeStore.t('State Link (Re-drop Local GPX)', 'Tautan Status (Unggah Ulang GPX)')}
                </span>
              </div>
              <p class="mt-2 font-sans text-xs sm:text-sm text-ink-muted">
                {localeStore.t(
                  'Saves your full Pace Studio editing state — target finish, flag-off time, fatigue drift, altitude mode, fueling targets, custom checkpoints/COTs/notes, and segment overrides — inside a zero-backend URL so you can resume editing on any device or share an editable template without exporting GPX.',
                  'Menyimpan seluruh pengaturan Pace Studio Anda — target finis, jam flag-off, faktor kelelahan, mode ketinggian, target nutrisi, checkpoint/COT/catatan kustom, dan penyesuaian segmen — dalam URL tanpa server agar dapat dilanjutkan di perangkat lain.',
                )}
              </p>

              <div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  readonly
                  value={editablePlanUrl}
                  aria-label={localeStore.t('Editable Pace Studio state URL', 'URL status Pace Studio yang dapat diedit')}
                  class="w-full rounded-md border border-outline-variant bg-sheet-alt px-2.5 py-1.5 font-mono text-xs text-ink-muted"
                />
                <button
                  type="button"
                  onclick={copyPlanLink}
                  class="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-md bg-trail-emerald px-4 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover sm:w-auto transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">content_copy</span>
                  <span>{copyPlanSuccess ? localeStore.t('Copied Plan Link!', 'Tautan Tersalin!') : localeStore.t('Copy Plan Link', 'Salin Tautan Rencana')}</span>
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <!-- Card 2: Read-Only Crew Share Link (#crew=...) -->
              <div class="rounded-md border border-outline-variant bg-sheet p-4 sm:p-5">
                <div class="flex items-center gap-2 text-trail-emerald">
                  <span class="material-symbols-outlined text-[20px]">groups</span>
                  <h3 class="font-display text-lg font-bold uppercase text-ink">
                    {localeStore.t('Read-Only Crew Popup Link', 'Tautan Kru (Baca Saja)')}
                  </h3>
                </div>
                <p class="mt-2 font-sans text-xs sm:text-sm text-ink-muted">
                  {localeStore.t(
                    'Opens as a focused popup sheet for your crew with ETAs, ETDs, exact COT cut-off clocks, per-leg carry (gels · flasks · Na), drop-bag notes, and SOS contact.',
                    'Terbuka sebagai lembar ringkas untuk kru Anda berisi ETA, ETD, jam cut-off COT, bawaan per etape (gel · flask · Na), catatan drop-bag, dan kontak darurat SOS.',
                  )}
                </p>

                <div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    readonly
                    value={crewShareUrl}
                    aria-label={localeStore.t('Shareable crew URL', 'URL lembar kru')}
                    class="w-full rounded-md border border-outline-variant bg-sheet-alt px-2.5 py-1.5 font-mono text-xs text-ink-muted"
                  />
                  <button
                    type="button"
                    onclick={copyCrewLink}
                    class="w-full shrink-0 rounded-md bg-trail-emerald px-3.5 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover sm:w-auto transition-colors duration-100"
                  >
                    {copyCrewSuccess ? localeStore.t('Copied!', 'Tersalin!') : localeStore.t('Copy', 'Salin')}
                  </button>
                </div>

                {#if crewShareUrl}
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`TrailArc Crew Plan — ${planName} (Goal ${formatDuration(result.projectedTotalSec, { compact: true })}): ${crewShareUrl}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-3 py-1.5 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald sm:w-auto transition-colors duration-100"
                  >
                    <span class="material-symbols-outlined text-[15px]">send</span>
                    {localeStore.t('Share via WhatsApp', 'Bagikan via WhatsApp')}
                  </a>
                {/if}
              </div>

              <!-- Card 3: Watch-Ready Waypoint GPX -->
              <div class="rounded-md border border-outline-variant bg-sheet p-4 sm:p-5">
                <div class="flex items-center gap-2 text-trail-emerald">
                  <span class="material-symbols-outlined text-[20px]">watch</span>
                  <h3 class="font-display text-lg font-bold uppercase text-ink">
                    {localeStore.t('Waypoint-Enriched GPX (Watches)', 'GPX dengan Waypoint (Jam GPS)')}
                  </h3>
                </div>
                <p class="mt-2 font-sans text-xs sm:text-sm text-ink-muted">
                  {localeStore.t(
                    `Injects all ${waypoints.length} checkpoints with watch-safe ≤15-char Up-Ahead names, plus ETA, Rest, COT margin, and leg carry (gels/solids · 500ml flasks · Na) for COROS, Garmin, Suunto, and Polar.`,
                    `Menyematkan semua ${waypoints.length} checkpoint dengan nama pendek ≤15 karakter yang ramah jam GPS, lengkap dengan ETA, istirahat, margin COT, dan bawaan etape untuk COROS, Garmin, Suunto, dan Polar.`,
                  )}
                </p>
                <button
                  type="button"
                  onclick={downloadEnrichedGpx}
                  class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md bg-trail-emerald px-4 py-2 font-sans text-xs font-semibold text-white hover:bg-primary-hover sm:w-auto transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[16px]">download</span>
                  {localeStore.t('Download Watch .GPX', 'Unduh .GPX Jam GPS')}
                </button>
              </div>
            </div>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}
