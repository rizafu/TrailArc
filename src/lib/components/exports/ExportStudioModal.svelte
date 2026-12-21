<script lang="ts">
  import type {
    CotStatus,
    NutritionTargets,
    PaceStrategyResult,
    PlanWaypoint,
    PreprocessedCourse,
  } from '../../types/domain.ts';
  import {
    buildEnrichedGpx,
    buildRoadbookCsv,
    computeNutritionPlan,
    downloadTextFile,
    encodeCrewShareHash,
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
    type CrewSharePayload,
  } from '../../engine/index.ts';
  import { renderLockScreenCanvas } from '../../engine/lockScreenCanvas.ts';
  import { supportPromptStore } from '../../stores/supportPromptStore.svelte.ts';

  type ExportTab = 'lockscreen' | 'credit_card' | 'a4_sheet' | 'gpx_crew';

  interface Props {
    open: boolean;
    initialTab?: ExportTab;
    planName: string;
    subtitle: string;
    tzLabel?: string;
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
    startTimeISO,
    course,
    waypoints,
    result,
    nutritionTargets,
    onClose,
  }: Props = $props();

  let activeTab = $state<ExportTab>('lockscreen');
  let bibNumber = $state('1042');
  let sosContact = $state('Race HQ / ICE Contact');
  let copySuccess = $state(false);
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
      nutritionTargets,
      legs: result.legs.map((leg) => ({
        name: leg.toName,
        km: Number(leg.toKm.toFixed(1)),
        etaSec: Math.round(leg.arrivalSec),
        restSec: Math.round(leg.restSec),
        etdSec: Math.round(leg.departureSec),
        cotSec: leg.cotSec !== null ? Math.round(leg.cotSec) : null,
        marginSec: leg.cotMarginSec !== null ? Math.round(leg.cotMarginSec) : null,
        status: leg.cotStatus,
        note: leg.waypointId ? noteById.get(leg.waypointId) : undefined,
      })),
    };
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}${encodeCrewShareHash(payload)}`;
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

  // Render high-DPI 1170×2532 Lock-Screen canvas whenever inputs or tab change
  $effect(() => {
    if (!open || activeTab !== 'lockscreen' || !canvasEl || !result || !result.feasible) return;
    renderLockScreenCanvas(canvasEl, {
      planName,
      subtitle,
      startTimeISO,
      bibNumber,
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
      bibNumber,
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
      copySuccess = true;
      setTimeout(() => (copySuccess = false), 2500);
    } catch {
      copySuccess = false;
    }
  }

  function triggerPrint() {
    window.print();
    supportPromptStore.notifyExport('PDF Roadbook');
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
      class="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[2px] border border-ink bg-sheet"
    >
      <!-- Row 1: Title + Pinned Top-Right Square Close Button (hidden in @media print) -->
      <div class="ta-no-print border-b border-ink bg-sheet-alt px-3.5 py-2.5 sm:px-5 sm:py-3">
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
                Race-Day Exports &amp; Print
              </h2>
              <p class="truncate font-sans text-[11px] text-ink-muted">{planName}</p>
            </div>
          </div>

          <button
            type="button"
            onclick={onClose}
            aria-label="Close export studio"
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-ink/40 bg-sheet text-ink hover:border-ink transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
          </button>
        </div>

        <!-- Row 2: Compact Single-Row 4-Tab Bar -->
        <div
          class="mt-2.5 grid grid-cols-4 divide-x divide-ink/25 rounded-[2px] border border-ink bg-sheet"
          role="tablist"
          aria-label="Export format"
        >
          {#each [
            { id: 'lockscreen', short: 'PNG', full: 'Lock-Screen PNG', icon: 'smartphone' },
            { id: 'credit_card', short: 'Card', full: '2-Sided Card', icon: 'badge' },
            { id: 'a4_sheet', short: 'A4/CSV', full: 'A4 PDF / CSV', icon: 'description' },
            { id: 'gpx_crew', short: 'GPX/Crew', full: 'Watch GPX & Crew', icon: 'share' },
          ] as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onclick={() => (activeTab = tab.id as ExportTab)}
              class="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 font-sans text-[11px] sm:text-xs font-semibold transition-colors duration-100 {activeTab === tab.id
                ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
                : 'text-ink-muted hover:text-ink'}"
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

      <!-- Context-Aware Bib / SOS / Download Bar (Hidden on Watch GPX & Crew tab where cards own their actions) -->
      {#if activeTab !== 'gpx_crew'}
        <div
          class="ta-no-print flex flex-wrap items-center justify-between gap-2 border-b border-ink bg-sheet-alt px-3.5 py-2 sm:px-5"
        >
          <div class="flex flex-1 flex-wrap items-center gap-2 sm:flex-initial sm:gap-3">
            <label class="flex items-center gap-1.5 font-sans text-xs font-medium text-ink-muted">
              <span>Bib</span>
              <input
                type="text"
                bind:value={bibNumber}
                placeholder="1042"
                class="w-20 rounded-[2px] border border-ink/50 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
              />
            </label>

            {#if activeTab === 'credit_card' || activeTab === 'a4_sheet'}
              <label class="flex min-w-[140px] flex-1 items-center gap-1.5 font-sans text-xs font-medium text-ink-muted sm:flex-initial">
                <span class="shrink-0">SOS</span>
                <input
                  type="text"
                  bind:value={sosContact}
                  placeholder="Race HQ / ICE Phone"
                  class="w-full rounded-[2px] border border-ink/50 bg-sheet px-2 py-1 font-sans text-xs text-ink focus:border-ink focus:outline-none sm:w-48"
                />
              </label>
            {/if}
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            {#if activeTab === 'lockscreen'}
              <button
                type="button"
                onclick={downloadLockScreenPng}
                class="inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-3 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">download</span>
                <span>Download PNG</span>
              </button>
            {:else}
              <button
                type="button"
                onclick={downloadCsv}
                class="inline-flex items-center gap-1 rounded-[2px] border border-ink bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-sheet-alt"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">table_view</span>
                <span>CSV</span>
              </button>
              <button
                type="button"
                onclick={triggerPrint}
                class="inline-flex items-center gap-1.5 rounded-[2px] bg-ink px-3 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">print</span>
                <span>Print / PDF</span>
              </button>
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
              class="w-full max-w-[292px] sm:max-w-[312px] overflow-hidden rounded-[22px] border-4 border-[#1E293B] bg-[#060E20]"
            >
              <canvas
                bind:this={canvasEl}
                class="block h-auto w-full"
                aria-label="9:19.5 Mobile Lock-Screen Pace Card preview"
              ></canvas>
            </div>

            <div class="max-w-sm space-y-3 font-sans text-sm text-ink-muted">
              <h3 class="font-display text-xl font-bold uppercase text-ink">
                Permanently Dark Lock-Screen Card (1170×2532)
              </h3>
              <p>
                Rendered on Abyssal Midnight Navy (<code class="font-mono text-ink">#060E20</code>) with a top safe margin clearing iOS/Android lock-screen clocks for zero-glare dawn checks.
              </p>
              <ul class="list-disc space-y-1 pl-5 text-xs">
                <li>Tabular <strong>IBM Plex Mono</strong> splits (KM, ETA, Rest, COT Margin)</li>
                <li>High-contrast Emerald / Summit Orange / Danger Red COT badges</li>
                <li>
                  Target fueling strip (<span class="font-mono tabular-nums">{nutritionTargets.carbsPerHr}g/h · {nutritionTargets.fluidsMlPerHr}ml/h · {nutritionTargets.sodiumMgPerHr ?? 600}mg Na/h</span>)
                </li>
              </ul>
            </div>
          </div>
        {:else if activeTab === 'credit_card'}
          <!-- Printable Two-Sided Race-Day Credit Card (85.6×54mm scaled preview + print layout) -->
          <div class="ta-print-sheet space-y-4">
            <p class="ta-no-print font-sans text-xs text-ink-muted">
              Two-sided race-day lamination card (<strong>85.6 × 54 mm</strong> aspect ratio). Print on heavy stock, fold along the divider, and laminate for your vest pocket.
            </p>

            <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <!-- FRONT SIDE: Splits & COTs (Always light ink-on-white) -->
              <div class="ta-print-card rounded-[2px] border-2 border-[#0F172A] bg-white p-4 text-[#0F172A]">
                <div class="flex items-baseline justify-between gap-2 border-b border-[#0F172A] pb-2">
                  <div class="min-w-0">
                    <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                      FRONT · SPLITS &amp; COTS
                    </div>
                    <div class="truncate font-display text-[20px] font-extrabold uppercase leading-tight">
                      {planName}
                    </div>
                  </div>
                  <div class="shrink-0 text-right">
                    <div class="font-mono text-[15px] font-semibold tabular-nums text-[#15803D]">
                      {formatDuration(result.projectedTotalSec, { compact: true })}
                    </div>
                    <div class="font-mono text-[11px] tabular-nums text-[#475569]">
                      BIB #{bibNumber || '—'}
                    </div>
                  </div>
                </div>

                <div class="mt-2 overflow-x-auto ta-print-overflow-visible">
                  <table class="w-full border-collapse text-[11px]">
                    <thead>
                      <tr class="border-b border-[#0F172A] font-mono text-[9px] uppercase text-[#475569]">
                        <th class="py-1 text-left">CP</th>
                        <th class="py-1 text-right">KM</th>
                        <th class="py-1 text-right">ETA</th>
                        <th class="py-1 text-right">REST</th>
                        <th class="py-1 text-right">COT</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-dashed divide-[#0F172A]/25">
                      {#each result.legs as leg (leg.index)}
                        <tr>
                          <td class="max-w-[145px] truncate py-1 pr-2 font-sans font-medium">
                            {leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
                          </td>
                          <td class="py-1 px-1 text-right font-mono font-medium tabular-nums">
                            {formatMetric(leg.toKm, 1)}
                          </td>
                          <td class="py-1 px-1 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatClockTime(startTimeISO, leg.arrivalSec)}
                          </td>
                          <td class="py-1 px-1 text-right font-mono tabular-nums">
                            {leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}
                          </td>
                          <td
                            class="py-1 pl-1 text-right font-mono font-semibold tabular-nums whitespace-nowrap {printCotTextClass(leg.cotStatus)}"
                          >
                            {formatCotMargin(leg.cotMarginSec)}
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              </div>

              <!-- BACK SIDE: Fueling, Sodium, Drop-Bag & SOS -->
              <div class="ta-print-card flex flex-col justify-between rounded-[2px] border-2 border-[#0F172A] bg-white p-4 text-[#0F172A]">
                <div>
                  <div class="flex items-baseline justify-between gap-2 border-b border-[#0F172A] pb-2">
                    <div class="min-w-0">
                      <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                        BACK · FUELING, DROP-BAG &amp; SOS
                      </div>
                      <div class="font-mono text-[13px] font-semibold tabular-nums">
                        {formatMetric(result.totalDistKm, 1, ' KM')} · {formatElevation(result.totalGainM, { signed: true })}
                      </div>
                    </div>
                    <div class="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#475569]">
                      FLAG-OFF {formatClockTime(startTimeISO, 0)}{tzLabel ? ` ${tzLabel}` : ''}
                    </div>
                  </div>

                  <div class="mt-2.5 grid grid-cols-4 gap-1.5 rounded-[2px] border border-[#E2E8F0] bg-[#F8FAFC] p-2 text-center">
                    <div>
                      <div class="font-sans text-[9px] uppercase text-[#475569]">Carbs/h</div>
                      <div class="font-mono text-[13px] font-semibold tabular-nums">{nutritionTargets.carbsPerHr}g</div>
                    </div>
                    <div>
                      <div class="font-sans text-[9px] uppercase text-[#475569]">Fluids/h</div>
                      <div class="font-mono text-[13px] font-semibold tabular-nums">{nutritionTargets.fluidsMlPerHr}ml</div>
                    </div>
                    <div>
                      <div class="font-sans text-[9px] uppercase text-[#475569]">Sodium/h</div>
                      <div class="font-mono text-[13px] font-semibold tabular-nums">{nutritionTargets.sodiumMgPerHr ?? 600}mg</div>
                    </div>
                    <div>
                      <div class="font-sans text-[9px] uppercase text-[#475569]">Total</div>
                      <div class="font-mono text-[12px] font-semibold tabular-nums">
                        {#if nutritionSummary}
                          {nutritionSummary.totalGels}g{nutritionSummary.totalSolidServings > 0
                            ? `+${nutritionSummary.totalSolidServings}s`
                            : ''} · {nutritionSummary.totalSaltCaps}Na
                        {:else}
                          —
                        {/if}
                      </div>
                    </div>
                  </div>

                  <div class="mt-3">
                    <div class="font-sans text-[10px] font-semibold uppercase text-[#475569]">
                      Drop-Bag &amp; Aid-Station Notes
                    </div>
                    {#if gearNotes.length > 0}
                      <ul class="mt-1 space-y-1 text-[11px]">
                        {#each gearNotes.slice(0, 6) as wp (wp.id)}
                          <li>
                            <strong class="font-mono tabular-nums">KM {wp.km.toFixed(1)}</strong> ({wp.name.replace(/\s*\(KM\s*[\d.]+\)/i, '')}): {wp.note}
                          </li>
                        {/each}
                      </ul>
                    {:else}
                      <p class="mt-1 text-[11px] text-[#475569]">
                        Add checkpoint notes in GPX Pace Studio to print drop-bag &amp; mandatory gear reminders here.
                      </p>
                    {/if}
                  </div>
                </div>

                <div class="mt-4 flex items-center justify-between border-t border-dashed border-[#0F172A]/30 pt-2 text-[11px]">
                  <div class="truncate pr-2">
                    <span class="font-semibold text-[#DC2626]">SOS:</span> {sosContact || '—'}
                  </div>
                  <div class="shrink-0 font-mono font-medium text-[#475569]">trailarc.run</div>
                </div>
              </div>
            </div>
          </div>
        {:else if activeTab === 'a4_sheet'}
          <!-- Full A4 Printable Roadbook (Light ink-on-white; horizontally scrollable on narrow mobile screens) -->
          <div class="ta-print-sheet rounded-[2px] border border-[#0F172A] bg-white p-4 sm:p-6 text-[#0F172A]">
            <div class="flex flex-col gap-2 border-b-2 border-[#0F172A] pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
              <div class="min-w-0">
                <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                  TRAILARC RACE ROADBOOK · TRAILARC.RUN
                </div>
                <h3 class="font-display text-[26px] sm:text-[32px] font-extrabold uppercase leading-tight">
                  {planName}
                </h3>
                <div class="font-sans text-[12px] text-[#475569]">
                  {subtitle} · Bib #{bibNumber || '—'} · SOS: {sosContact || '—'}
                </div>
              </div>
              <div class="shrink-0 sm:text-right">
                <div class="font-sans text-[10px] uppercase text-[#475569]">Goal Finish · Base Flat</div>
                <div class="font-mono text-[18px] sm:text-[22px] font-semibold tabular-nums whitespace-nowrap text-[#15803D]">
                  {formatDuration(result.projectedTotalSec, { compact: true })} · {formatPace(result.baseFlatPaceSecPerKm)}
                </div>
              </div>
            </div>

            <div class="mt-4 overflow-x-auto ta-print-overflow-visible">
              <table class="w-full min-w-[640px] border-collapse text-left text-[12px]">
                <thead>
                  <tr class="border-b border-[#0F172A] bg-[#F8FAFC] font-mono text-[10px] uppercase text-[#475569]">
                    <th class="px-2 py-2">Leg / Checkpoint</th>
                    <th class="px-2 py-2 text-right">KM</th>
                    <th class="px-2 py-2 text-right">+D</th>
                    <th class="px-2 py-2 text-right">Pace</th>
                    <th class="px-2 py-2 text-right">ETA</th>
                    <th class="px-2 py-2 text-right">Rest</th>
                    <th class="px-2 py-2 text-right">ETD</th>
                    <th class="px-2 py-2 text-right">COT Margin</th>
                    <th class="px-2 py-2 text-right">Fuel &amp; Na Carry</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-dashed divide-[#0F172A]/20">
                  {#each result.legs as leg, i (leg.index)}
                    {@const nut = nutritionSummary?.legs[i]}
                    {@const wpNote = waypoints.find((w) => w.id === leg.waypointId)?.note?.trim() ?? ''}
                    <tr>
                      <td class="px-2 py-2">
                        <div class="font-sans font-semibold">{leg.toName}</div>
                        <div class="font-mono text-[10px] text-[#475569]">
                          {formatMetric(leg.distKm, 1, ' km')}{wpNote ? ` · ${wpNote}` : ''}
                        </div>
                      </td>
                      <td class="px-2 py-2 text-right font-mono font-semibold tabular-nums">{formatMetric(leg.toKm, 1)}</td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums">{formatElevation(leg.gainM, { signed: true, unit: false })}</td>
                      <td class="px-2 py-2 text-right font-mono font-semibold tabular-nums">{formatPace(leg.avgPaceSecPerKm, false)}</td>
                      <td class="px-2 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">{formatClockTime(startTimeISO, leg.arrivalSec)}</td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums">{leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}</td>
                      <td class="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">{formatClockTime(startTimeISO, leg.departureSec)}</td>
                      <td
                        class="px-2 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap {printCotTextClass(leg.cotStatus)}"
                      >
                        {formatCotMargin(leg.cotMarginSec)}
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
          </div>
        {:else}
          <!-- Watch GPX & Zero-Backend lz-string Crew Share (Single Watch GPX CTA, zero duplicate toolbar button) -->
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div class="rounded-[2px] border border-ink bg-sheet p-4 sm:p-5">
              <div class="flex items-center gap-2 text-trail-emerald">
                <span class="material-symbols-outlined text-[20px]">watch</span>
                <h3 class="font-display text-lg font-bold uppercase text-ink">
                  Waypoint-Enriched GPX (Watches)
                </h3>
              </div>
              <p class="mt-2 font-sans text-xs sm:text-sm text-ink-muted">
                Injects all {waypoints.length} checkpoints (with ETA, Rest, COT margin, and watch symbols) into a clean GPX 1.1 file ready for <strong>COROS</strong>, <strong>Garmin</strong>, <strong>Suunto</strong>, and <strong>Polar</strong> navigation alerts.
              </p>
              <button
                type="button"
                onclick={downloadEnrichedGpx}
                class="mt-4 inline-flex items-center gap-2 rounded-[2px] bg-ink px-4 py-2 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[16px]">download</span>
                Download Watch .GPX
              </button>
            </div>

            <div class="rounded-[2px] border border-ink bg-sheet p-4 sm:p-5">
              <div class="flex items-center gap-2 text-trail-emerald">
                <span class="material-symbols-outlined text-[20px]">groups</span>
                <h3 class="font-display text-lg font-bold uppercase text-ink">
                  Zero-Backend Crew Share Link
                </h3>
              </div>
              <p class="mt-2 font-sans text-xs sm:text-sm text-ink-muted">
                Compresses your race splits, ETAs, ETDs, COT margins, and drop-bag notes into the URL hash via <code class="font-mono text-ink">lz-string</code> — no server or login required.
              </p>

              <div class="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  readonly
                  value={crewShareUrl}
                  aria-label="Shareable crew URL"
                  class="w-full rounded-[2px] border border-ink/40 bg-sheet-alt px-2.5 py-1.5 font-mono text-xs text-ink-muted"
                />
                <button
                  type="button"
                  onclick={copyCrewLink}
                  class="shrink-0 rounded-[2px] bg-ink px-3.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald dark:bg-white dark:text-slate-950 transition-colors duration-100"
                >
                  {copySuccess ? 'Copied!' : 'Copy'}
                </button>
              </div>

              {#if crewShareUrl}
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`TrailArc Crew Plan — ${planName} (Goal ${formatDuration(result.projectedTotalSec, { compact: true })}): ${crewShareUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-3 inline-flex items-center gap-1.5 rounded-[2px] border border-ink px-3 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-sheet-alt"
                >
                  <span class="material-symbols-outlined text-[15px]">send</span>
                  Share via WhatsApp
                </a>
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}
