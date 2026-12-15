<script lang="ts">
  import type {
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
    planName: string;
    subtitle: string;
    startTimeISO: string;
    course: PreprocessedCourse | null;
    waypoints: PlanWaypoint[];
    result: PaceStrategyResult | null;
    nutritionTargets: NutritionTargets;
    onClose: () => void;
  }

  let {
    open,
    planName,
    subtitle,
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
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'trailarc-plan';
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
      // Fallback select
      copySuccess = false;
    }
  }

  function triggerPrint() {
    window.print();
    supportPromptStore.notifyExport('PDF Roadbook');
  }

  function handleKeydown(e: KeyboardEvent) {
    if (open && !e.defaultPrevented && e.key === 'Escape' && !supportPromptStore.modalOpen) {
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && result && result.feasible}
  <div
    class="ta-print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="export-studio-title"
  >
    <div
      class="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
    >
      <!-- Header + Format Switcher (hidden in @media print) -->
      <div
        class="ta-no-print flex flex-col gap-3 border-b border-outline-variant px-5 py-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[22px] text-primary">ios_share</span>
          <div>
            <h2 id="export-studio-title" class="text-title-md text-on-surface">
              Race-Day Exports &amp; Print Studio
            </h2>
            <p class="text-body-sm text-on-surface-variant">{planName}</p>
          </div>
        </div>

        <div class="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto">
          <div
            class="grid w-full grid-cols-2 gap-1 rounded border border-outline-variant bg-surface-container p-1 sm:inline-flex sm:w-auto sm:flex-wrap sm:items-center"
            role="tablist"
            aria-label="Export format"
          >
            {#each [
              { id: 'lockscreen', label: 'Lock-Screen PNG', icon: 'smartphone' },
              { id: 'credit_card', label: '2-Sided Card', icon: 'badge' },
              { id: 'a4_sheet', label: 'A4 PDF / CSV', icon: 'description' },
              { id: 'gpx_crew', label: 'Watch GPX & Crew', icon: 'share' },
            ] as tab (tab.id)}
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onclick={() => (activeTab = tab.id as ExportTab)}
                class="inline-flex items-center justify-center gap-1 rounded-sm px-2.5 py-1.5 text-label-md transition-colors duration-state-change sm:py-1 {activeTab === tab.id
                  ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface'}"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">{tab.icon}</span>
                <span class="truncate">{tab.label}</span>
              </button>
            {/each}
          </div>

          <button
            type="button"
            onclick={onClose}
            aria-label="Close export studio"
            class="rounded p-1 text-on-surface-variant hover:bg-surface-container-low dark:hover:bg-surface-container hover:text-on-surface"
          >
            <span class="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>
      </div>

      <!-- Bib & SOS Controls Strip (hidden in @media print) -->
      <div
        class="ta-no-print flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container px-4 py-2.5 sm:px-5"
      >
        <div class="flex w-full flex-wrap items-center gap-3 sm:w-auto sm:gap-4">
          <label class="flex items-center gap-1.5 text-label-md text-on-surface-variant">
            <span>Bib #</span>
            <input
              type="text"
              bind:value={bibNumber}
              placeholder="1042"
              class="w-24 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
            />
          </label>

          <label class="flex flex-1 items-center gap-1.5 text-label-md text-on-surface-variant sm:flex-initial">
            <span class="shrink-0">SOS / ICE</span>
            <input
              type="text"
              bind:value={sosContact}
              placeholder="Race HQ / Family Phone"
              class="w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1 text-body-sm text-on-surface focus:border-primary focus:outline-none sm:w-56"
            />
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          {#if activeTab === 'lockscreen'}
            <button
              type="button"
              onclick={downloadLockScreenPng}
              class="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
            >
              <span class="material-symbols-outlined text-[18px]">download</span>
              Download PNG (9:19.5)
            </button>
          {:else if activeTab === 'credit_card' || activeTab === 'a4_sheet'}
            <button
              type="button"
              onclick={downloadCsv}
              class="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
            >
              <span class="material-symbols-outlined text-[16px]">table_view</span>
              CSV Roadbook
            </button>
            <button
              type="button"
              onclick={triggerPrint}
              class="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
            >
              <span class="material-symbols-outlined text-[18px]">print</span>
              Print / Save PDF
            </button>
          {:else}
            <button
              type="button"
              onclick={downloadEnrichedGpx}
              class="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-label-lg text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
            >
              <span class="material-symbols-outlined text-[18px]">watch</span>
              Download Watch .GPX
            </button>
          {/if}
        </div>
      </div>

      <!-- Preview Body -->
      <div class="flex-1 overflow-y-auto p-4 sm:p-5">
        {#if activeTab === 'lockscreen'}
          <div class="flex flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center">
            <!-- Permanently Dark 9:19.5 Lock-Screen Preview -->
            <div
              class="overflow-hidden rounded-[28px] border-4 border-[#222A3D] bg-[#060E20]"
              style="width: 312px;"
            >
              <canvas
                bind:this={canvasEl}
                class="block h-auto w-full"
                aria-label="9:19.5 Mobile Lock-Screen Pace Card preview"
              ></canvas>
            </div>

            <div class="max-w-sm space-y-3 text-body-md text-on-surface-variant">
              <h3 class="text-title-md text-on-surface">
                Permanently Dark Lock-Screen Card (1170×2532)
              </h3>
              <p>
                Rendered on Abyssal Midnight Navy (<code class="text-on-surface">#060E20</code>) with a top safe margin clearing iOS/Android lock-screen clocks for zero-glare dawn checks.
              </p>
              <ul class="list-disc space-y-1 pl-5 text-body-sm">
                <li>Tabular <strong>Barlow Condensed</strong> splits (KM, ETA, Rest, COT Margin)</li>
                <li>High-contrast Mint / Amber / Crimson COT pills</li>
                <li>Target fueling strip ({nutritionTargets.carbsPerHr} g/hr · {nutritionTargets.fluidsMlPerHr} ml/hr)</li>
              </ul>
              <button
                type="button"
                onclick={downloadLockScreenPng}
                class="inline-flex items-center gap-2 rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover"
              >
                <span class="material-symbols-outlined text-[18px]">download</span>
                Save High-Res PNG
              </button>
            </div>
          </div>
        {:else if activeTab === 'credit_card'}
          <!-- Printable Two-Sided Race-Day Credit Card (85.6×54mm scaled preview + print layout) -->
          <div class="ta-print-sheet space-y-6">
            <p class="ta-no-print text-body-sm text-on-surface-variant">
              Two-sided race-day lamination card (<strong>85.6 × 54 mm</strong> aspect ratio). Print on heavy stock, fold along the divider, and laminate for your vest pocket.
            </p>

            <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <!-- FRONT SIDE: Splits & COTs (Always light ink-on-white per DESIGN.md) -->
              <div class="rounded border-2 border-[#131B2E] bg-white p-4 text-[#0F172A]">
                <div class="flex items-baseline justify-between border-b border-[#BECABC] pb-2">
                  <div>
                    <div class="text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                      FRONT · SPLITS &amp; COTS
                    </div>
                    <div class="telemetry text-[20px] font-bold leading-tight">{planName}</div>
                  </div>
                  <div class="text-right">
                    <div class="telemetry text-[18px] font-bold text-[#15803D]">
                      {formatDuration(result.projectedTotalSec)}
                    </div>
                    <div class="telemetry text-[11px] text-[#3F493F]">
                      BIB #{bibNumber || '—'}
                    </div>
                  </div>
                </div>

                <div class="mt-2 overflow-x-auto">
                  <table class="w-full border-collapse text-[11px]">
                    <thead>
                      <tr class="border-b border-[#BECABC] text-[9px] uppercase text-[#3F493F]">
                        <th class="py-1 text-left">WP</th>
                        <th class="py-1 text-right">KM</th>
                        <th class="py-1 text-right">ETA</th>
                        <th class="py-1 text-right">REST</th>
                        <th class="py-1 text-right">COT</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-[#E2E7FF]">
                      {#each result.legs as leg (leg.index)}
                        <tr>
                          <td class="py-1 pr-2 font-medium">
                            {leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '').slice(0, 18)}
                          </td>
                          <td class="py-1 px-1 text-right telemetry font-semibold">
                            {formatMetric(leg.toKm, 1)}
                          </td>
                          <td class="py-1 px-1 text-right telemetry font-bold">
                            {formatClockTime(startTimeISO, leg.arrivalSec)}
                          </td>
                          <td class="py-1 px-1 text-right telemetry">
                            {leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}
                          </td>
                          <td
                            class="py-1 pl-1 text-right telemetry font-bold {leg.cotStatus === 'missed'
                              ? 'text-[#BF0715]'
                              : leg.cotStatus === 'tight'
                                ? 'text-[#904D00]'
                                : 'text-[#15803D]'}"
                          >
                            {formatCotMargin(leg.cotMarginSec)}
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              </div>

              <!-- BACK SIDE: Fueling, Drop-Bag & SOS -->
              <div class="flex flex-col justify-between rounded border-2 border-[#131B2E] bg-white p-4 text-[#0F172A]">
                <div>
                  <div class="flex items-baseline justify-between border-b border-[#BECABC] pb-2">
                    <div>
                      <div class="text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                        BACK · FUELING, DROP-BAG &amp; SOS
                      </div>
                      <div class="telemetry text-[18px] font-bold">
                        {formatMetric(result.totalDistKm, 1, ' KM')} · {formatElevation(result.totalGainM, { signed: true })}
                      </div>
                    </div>
                    <div class="telemetry text-[12px] font-semibold text-[#3F493F]">
                      FLAG-OFF {formatClockTime(startTimeISO, 0)}
                    </div>
                  </div>

                  <div class="mt-2.5 grid grid-cols-3 gap-2 rounded bg-[#F2F3FF] p-2 text-center">
                    <div>
                      <div class="text-[9px] uppercase text-[#3F493F]">Carbs/hr</div>
                      <div class="telemetry text-[16px] font-bold">{nutritionTargets.carbsPerHr} g</div>
                    </div>
                    <div>
                      <div class="text-[9px] uppercase text-[#3F493F]">Fluids/hr</div>
                      <div class="telemetry text-[16px] font-bold">{nutritionTargets.fluidsMlPerHr} ml</div>
                    </div>
                    <div>
                      <div class="text-[9px] uppercase text-[#3F493F]">Total Gels</div>
                      <div class="telemetry text-[16px] font-bold">
                        {nutritionSummary ? `${nutritionSummary.totalGels}×` : '—'}
                      </div>
                    </div>
                  </div>

                  <div class="mt-3">
                    <div class="text-[10px] font-semibold uppercase text-[#3F493F]">
                      Drop-Bag &amp; Aid-Station Notes
                    </div>
                    {#if gearNotes.length > 0}
                      <ul class="mt-1 space-y-1 text-[11px]">
                        {#each gearNotes.slice(0, 6) as wp (wp.id)}
                          <li>
                            <strong class="telemetry">KM {wp.km.toFixed(1)}</strong> ({wp.name.replace(/\s*\(KM\s*[\d.]+\)/i, '')}): {wp.note}
                          </li>
                        {/each}
                      </ul>
                    {:else}
                      <p class="mt-1 text-[11px] text-[#3F493F]">
                        Add checkpoint notes in GPX Pace Studio to print drop-bag &amp; mandatory gear reminders here.
                      </p>
                    {/if}
                  </div>
                </div>

                <div class="mt-4 flex items-center justify-between border-t border-[#BECABC] pt-2 text-[11px]">
                  <div>
                    <span class="font-semibold text-[#BF0715]">SOS:</span> {sosContact || '—'}
                  </div>
                  <div class="font-medium text-[#3F493F]">trailarc.run</div>
                </div>
              </div>
            </div>
          </div>
        {:else if activeTab === 'a4_sheet'}
          <!-- Full A4 Printable Roadbook (Light ink-on-white) -->
          <div class="ta-print-sheet rounded border border-[#BECABC] bg-white p-6 text-[#0F172A]">
            <div class="flex flex-wrap items-end justify-between gap-4 border-b-2 border-[#131B2E] pb-3">
              <div>
                <div class="text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
                  TRAILARC RACE ROADBOOK · TRAILARC.RUN
                </div>
                <h3 class="telemetry text-[32px] font-bold leading-tight">{planName}</h3>
                <div class="text-[12px] text-[#3F493F]">
                  {subtitle} · Bib #{bibNumber || '—'} · SOS: {sosContact || '—'}
                </div>
              </div>
              <div class="text-right">
                <div class="text-[10px] uppercase text-[#3F493F]">Goal Finish / Base Flat</div>
                <div class="telemetry text-[28px] font-bold text-[#15803D]">
                  {formatDuration(result.projectedTotalSec)} · {formatPace(result.baseFlatPaceSecPerKm)}
                </div>
              </div>
            </div>

            <table class="mt-4 w-full border-collapse text-left text-[12px]">
              <thead>
                <tr class="border-b border-[#131B2E] bg-[#F2F3FF] text-[10px] uppercase text-[#3F493F]">
                  <th class="px-2 py-2">Leg / Checkpoint</th>
                  <th class="px-2 py-2 text-right">KM</th>
                  <th class="px-2 py-2 text-right">+D</th>
                  <th class="px-2 py-2 text-right">Pace</th>
                  <th class="px-2 py-2 text-right">ETA</th>
                  <th class="px-2 py-2 text-right">Rest</th>
                  <th class="px-2 py-2 text-right">ETD</th>
                  <th class="px-2 py-2 text-right">COT Margin</th>
                  <th class="px-2 py-2 text-right">Fuel Carry</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#BECABC]">
                {#each result.legs as leg, i (leg.index)}
                  {@const nut = nutritionSummary?.legs[i]}
                  <tr>
                    <td class="px-2 py-2">
                      <div class="font-semibold">{leg.toName}</div>
                      <div class="text-[10px] text-[#3F493F]">
                        {formatMetric(leg.distKm, 1, ' km')} · {waypoints.find((w) => w.id === leg.waypointId)?.note ?? ''}
                      </div>
                    </td>
                    <td class="px-2 py-2 text-right telemetry font-semibold">{formatMetric(leg.toKm, 1)}</td>
                    <td class="px-2 py-2 text-right telemetry">{formatElevation(leg.gainM, { signed: true, unit: false })}</td>
                    <td class="px-2 py-2 text-right telemetry font-semibold">{formatPace(leg.avgPaceSecPerKm, false)}</td>
                    <td class="px-2 py-2 text-right telemetry font-bold">{formatClockTime(startTimeISO, leg.arrivalSec)}</td>
                    <td class="px-2 py-2 text-right telemetry">{leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}</td>
                    <td class="px-2 py-2 text-right telemetry">{formatClockTime(startTimeISO, leg.departureSec)}</td>
                    <td
                      class="px-2 py-2 text-right telemetry font-bold {leg.cotStatus === 'missed'
                        ? 'text-[#BF0715]'
                        : leg.cotStatus === 'tight'
                          ? 'text-[#904D00]'
                          : 'text-[#15803D]'}"
                    >
                      {formatCotMargin(leg.cotMarginSec)}
                    </td>
                    <td class="px-2 py-2 text-right telemetry text-[11px]">
                      {nut ? `${nut.gelsCount} gels · ${nut.flasksCount}×500ml` : '—'}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <!-- Watch GPX & Zero-Backend lz-string Crew Share -->
          <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div class="rounded-md border border-outline-variant p-5">
              <div class="flex items-center gap-2 text-primary">
                <span class="material-symbols-outlined text-[22px]">watch</span>
                <h3 class="text-title-md text-on-surface">Waypoint-Enriched GPX (Watches)</h3>
              </div>
              <p class="mt-2 text-body-md text-on-surface-variant">
                Injects all {waypoints.length} checkpoints (with ETA, Rest, COT margin, and watch symbols) into a clean GPX 1.1 file ready for <strong>COROS</strong>, <strong>Garmin</strong>, <strong>Suunto</strong>, and <strong>Polar</strong> navigation alerts.
              </p>
              <button
                type="button"
                onclick={downloadEnrichedGpx}
                class="mt-4 inline-flex items-center gap-2 rounded bg-primary px-4 py-2 text-label-lg text-primary-on hover:bg-primary-hover"
              >
                <span class="material-symbols-outlined text-[18px]">download</span>
                Download Enriched .GPX
              </button>
            </div>

            <div class="rounded-md border border-outline-variant p-5">
              <div class="flex items-center gap-2 text-primary">
                <span class="material-symbols-outlined text-[22px]">groups</span>
                <h3 class="text-title-md text-on-surface">Zero-Backend Crew Share Link</h3>
              </div>
              <p class="mt-2 text-body-md text-on-surface-variant">
                Compresses your race splits, ETAs, ETDs, COT margins, and drop-bag notes into the URL hash via <code class="text-on-surface">lz-string</code> — no server or login required.
              </p>

              <div class="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  readonly
                  value={crewShareUrl}
                  aria-label="Shareable crew URL"
                  class="w-full rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container px-2.5 py-1.5 text-body-sm text-on-surface-variant"
                />
                <button
                  type="button"
                  onclick={copyCrewLink}
                  class="shrink-0 rounded bg-primary px-3.5 py-1.5 text-label-md text-primary-on hover:bg-primary-hover"
                >
                  {copySuccess ? 'Copied!' : 'Copy'}
                </button>
              </div>

              {#if crewShareUrl}
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`TrailArc Crew Plan — ${planName} (Goal ${formatDuration(result.projectedTotalSec)}): ${crewShareUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-3 inline-flex items-center gap-1.5 rounded border border-outline-variant px-3 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary"
                >
                  <span class="material-symbols-outlined text-[16px]">send</span>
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
