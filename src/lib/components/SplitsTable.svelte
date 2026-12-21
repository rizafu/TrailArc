<script lang="ts">
  import type { CotStatus, PaceStrategyResult } from '../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatElevation,
    formatMetric,
    formatPace,
  } from '../engine/index.ts';

  interface Props {
    result: PaceStrategyResult | null;
    startTimeISO: string;
    isParsing: boolean;
    summitLegIndex?: number | null;
    selectedLegIndex?: number | null;
    onSelectLeg?: (legIndex: number, km: number) => void;
    onUpdateRest: (waypointId: string, restMinutes: number) => void;
    onAddCheckpoint: () => void;
    onEditCheckpoint: (waypointId: string, focusCot?: boolean) => void;
    onEditFinishCot: () => void;
    onHoverKm: (km: number | null) => void;
    onExportLockScreen?: () => void;
    onPrintRoadbook?: () => void;
  }

  let {
    result,
    startTimeISO,
    isParsing,
    summitLegIndex = null,
    selectedLegIndex = null,
    onSelectLeg,
    onUpdateRest,
    onAddCheckpoint,
    onEditCheckpoint,
    onEditFinishCot,
    onHoverKm,
    onExportLockScreen,
    onPrintRoadbook,
  }: Props = $props();

  function cotTextClass(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'text-trail-emerald';
      case 'tight':
        return 'text-summit-orange';
      case 'missed':
        return 'text-danger-red';
      default:
        return 'text-ink-muted';
    }
  }

  function shortCpName(name: string): string {
    return name.replace(/\s*\(KM\s*[\d.]+\)/i, '').trim();
  }
</script>

<section
  class="flex w-full flex-col bg-sheet lg:h-full lg:max-h-[754px] lg:rounded-[2px] lg:border lg:border-ink"
>
  <!-- Desktop Roadbook Header (mobile uses the parent accordion header) -->
  <div
    class="hidden lg:flex items-center justify-between gap-2 border-b border-ink bg-sheet-alt px-3.5 py-2.5 shrink-0"
  >
    <div class="flex items-center gap-2">
      <h2 class="font-display text-lg font-extrabold uppercase tracking-wide text-ink">
        CHECKPOINT ROADBOOK
      </h2>
      {#if result && result.feasible}
        <span class="font-mono text-[11px] tabular-nums text-ink-muted">
          {result.legs.length} {result.legs.length === 1 ? 'leg' : 'legs'}
        </span>
      {/if}
    </div>

    <button
      type="button"
      onclick={onAddCheckpoint}
      class="inline-flex items-center gap-1 rounded-[2px] border border-ink bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[14px]" aria-hidden="true">add</span>
      <span>Add CP</span>
    </button>
  </div>

  <!-- Sticky 5-Column Header: CP | KM | ETA | REST | COT MARGIN -->
  <div
    class="sticky top-12 z-10 grid grid-cols-[minmax(0,1fr)_40px_44px_38px_56px] sm:grid-cols-[minmax(0,1fr)_48px_52px_46px_74px] items-center gap-1.5 border-b border-ink bg-sheet-alt px-2.5 py-2 font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:static lg:px-3"
  >
    <div>CP</div>
    <div class="text-right">KM</div>
    <div class="text-right">ETA</div>
    <div class="text-right">REST</div>
    <div class="text-right">
      <span class="lg:hidden">COT</span>
      <span class="hidden lg:inline">COT MARGIN</span>
    </div>
  </div>

  <!-- Scrollable Dashed Checkpoint Rows -->
  <div class="flex-1 lg:overflow-y-auto">
    {#if result && result.feasible}
      <div class="divide-y divide-dashed divide-ink/20">
        {#each result.legs as leg (leg.index)}
          {@const isFinishRow = leg.index === result.legs.length - 1}
          {@const isSummit = summitLegIndex !== null && leg.index === summitLegIndex}
          {@const isSelected = selectedLegIndex !== null && leg.index === selectedLegIndex}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            onclick={() => onSelectLeg?.(leg.index, leg.toKm)}
            onmouseenter={() => onHoverKm(leg.toKm)}
            onmouseleave={() => onHoverKm(null)}
            class="grid grid-cols-[minmax(0,1fr)_40px_44px_38px_56px] sm:grid-cols-[minmax(0,1fr)_48px_52px_46px_74px] items-center gap-1.5 px-2.5 py-2.5 lg:px-3 transition-colors duration-100 cursor-pointer {isSummit
              ? 'border-l-[3px] border-l-summit-orange bg-summit-orange/5 pl-[7px] lg:pl-[9px]'
              : isSelected
                ? 'bg-sheet-alt'
                : 'hover:bg-sheet-alt/70'}"
          >
            <!-- CP Name + compact sub-telemetry -->
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 min-w-0">
                <span
                  class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[9px] font-semibold text-white {isFinishRow
                    ? 'bg-ink dark:bg-white dark:text-slate-950'
                    : isSummit
                      ? 'bg-summit-orange'
                      : 'bg-summit-orange/85'}"
                >
                  {isFinishRow ? 'F' : leg.index + 1}
                </span>
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    if (leg.waypointId) onEditCheckpoint(leg.waypointId, false);
                    else onEditFinishCot();
                  }}
                  class="truncate text-left font-sans text-xs font-semibold text-ink hover:text-trail-emerald"
                  title={`${leg.toName} · Click to edit`}
                >
                  {shortCpName(leg.toName)}
                </button>
              </div>
              <div class="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 font-mono text-[10px] tabular-nums text-ink-muted pl-5 min-w-0">
                <span>+{formatMetric(leg.distKm, 1)}k</span>
                <span aria-hidden="true">·</span>
                <span>{formatElevation(leg.gainM, { signed: true, unit: false })}m</span>
                <span aria-hidden="true">·</span>
                <span class="font-semibold text-ink">{formatPace(leg.avgPaceSecPerKm, false)}/k</span>
                {#if isSummit}
                  <span class="shrink-0 font-semibold uppercase text-summit-orange">· PEAK</span>
                {/if}
              </div>
            </div>

            <!-- KM -->
            <div class="text-right font-mono text-[11px] sm:text-xs font-medium tabular-nums text-ink">
              {formatMetric(leg.toKm, 1)}
            </div>

            <!-- ETA -->
            <div class="text-right font-mono text-[11px] sm:text-xs font-semibold tabular-nums text-ink">
              {formatClockTime(startTimeISO, leg.arrivalSec)}
            </div>

            <!-- REST -->
            <div class="text-right font-mono text-[11px] sm:text-xs tabular-nums text-ink-muted">
              {#if leg.waypointId && !isFinishRow}
                <input
                  type="number"
                  inputmode="numeric"
                  min="0"
                  max="180"
                  step="1"
                  value={Math.round(leg.restSec / 60)}
                  onclick={(e) => e.stopPropagation()}
                  oninput={(e) =>
                    onUpdateRest(
                      leg.waypointId!,
                      Number((e.currentTarget as HTMLInputElement).value),
                    )}
                  aria-label={`Rest minutes at ${leg.toName}`}
                  class="w-9 sm:w-11 rounded-[2px] border border-ink/30 bg-sheet px-1 py-0.5 text-center font-mono text-[11px] sm:text-xs tabular-nums text-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:border-ink focus:outline-none"
                />
              {:else}
                <span>—</span>
              {/if}
            </div>

            <!-- COT MARGIN -->
            <div class="text-right">
              {#if leg.cotStatus !== 'none' && leg.cotSec !== null}
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    if (leg.waypointId) onEditCheckpoint(leg.waypointId, true);
                    else onEditFinishCot();
                  }}
                  title={`Cut-off ${formatClockTime(startTimeISO, leg.cotSec)} · Click to edit`}
                  class="font-mono text-[11px] sm:text-xs font-semibold tabular-nums hover:underline {cotTextClass(leg.cotStatus)}"
                >
                  {formatCotMargin(leg.cotMarginSec)}
                </button>
              {:else}
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    if (leg.waypointId) onEditCheckpoint(leg.waypointId, true);
                    else onEditFinishCot();
                  }}
                  class="rounded-[2px] border border-dashed border-ink/30 px-1 py-0.5 font-mono text-[10px] text-ink-muted hover:border-ink hover:text-ink"
                >
                  +COT
                </button>
              {/if}
            </div>
          </div>
        {/each}
      </div>

      <!-- Mobile-only inline + Add Checkpoint strip at bottom of split sheet -->
      <div class="lg:hidden border-t border-dashed border-ink/20 px-2.5 py-2.5">
        <button
          type="button"
          onclick={onAddCheckpoint}
          class="flex w-full items-center justify-center gap-1 rounded-[2px] border border-dashed border-ink/50 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink-muted hover:border-ink hover:text-ink"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">add_location_alt</span>
          <span>Add Checkpoint</span>
        </button>
      </div>
    {:else}
      <div class="px-4 py-10 text-center font-sans text-xs text-ink-muted">
        {#if isParsing}
          Preprocessing GPX track in Web Worker…
        {:else if result && !result.feasible}
          {result.warnings[0] ?? 'Target finish time is not feasible with current rest stops.'}
        {:else}
          Select an official race course or upload a .gpx file to compute pace splits.
        {/if}
      </div>
    {/if}
  </div>

  <!-- Desktop Bottom Export Footer Bar -->
  <div
    class="hidden lg:grid shrink-0 grid-cols-2 gap-2 border-t border-ink bg-sheet-alt p-3"
  >
    <button
      type="button"
      disabled={!result || !result.feasible}
      onclick={() => onExportLockScreen?.()}
      class="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-ink px-2.5 py-2 font-sans text-[11px] font-semibold uppercase tracking-wider text-white hover:bg-trail-emerald disabled:opacity-45 dark:bg-white dark:text-slate-950 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">smartphone</span>
      <span>EXPORT LOCK-SCREEN PNG</span>
    </button>

    <button
      type="button"
      disabled={!result || !result.feasible}
      onclick={() => onPrintRoadbook?.()}
      class="inline-flex items-center justify-center gap-1.5 rounded-[2px] border border-ink bg-sheet px-2.5 py-2 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white disabled:opacity-45 dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
    >
      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">print</span>
      <span>PRINT ROADBOOK</span>
    </button>
  </div>
</section>
