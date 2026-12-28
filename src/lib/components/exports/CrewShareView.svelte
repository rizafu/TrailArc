<script lang="ts">
  import type { CotStatus } from '../../types/domain.ts';
  import {
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatElevation,
    formatMetric,
    formatPace,
    type CrewSharePayload,
  } from '../../engine/index.ts';
  import { localeStore } from '../../stores/locale.svelte.ts';

  interface Props {
    payload: CrewSharePayload;
    onDismiss: () => void;
    onOpenInStudio?: () => void;
  }

  let { payload, onDismiss, onOpenInStudio }: Props = $props();

  const hasCarry = $derived(payload.legs.some((leg) => Boolean(leg.carry)));

  function cotBadgeClasses(status: CotStatus): string {
    switch (status) {
      case 'safe':
        return 'bg-status-safe-bg text-status-safe';
      case 'tight':
        return 'bg-status-caution-bg text-status-caution';
      case 'missed':
        return 'bg-status-danger-bg text-status-danger';
      default:
        return 'bg-sheet-alt text-ink-muted';
    }
  }

  $effect(() => {
    if (typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (!e.defaultPrevented && e.key === 'Escape') {
      onDismiss();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="ta-print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 sm:p-4"
  role="dialog"
  aria-modal="true"
  aria-labelledby="crew-share-title"
  tabindex="-1"
  onclick={(e) => {
    if (e.target === e.currentTarget) onDismiss();
  }}
>
  <div
    class="ta-print-sheet flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-outline-variant bg-sheet"
  >
    <!-- Header -->
    <div class="border-b border-grid-line bg-sheet-alt px-4 py-3 sm:px-5 sm:py-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rounded-sm bg-trail-emerald px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-white"
            >
              {localeStore.t('Read-Only Crew Sheet', 'Lembar Kru (Baca Saja)')}
            </span>
            {#if payload.bibNumber}
              <span class="rounded-sm border border-outline-variant bg-sheet px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink">
                BIB #{payload.bibNumber}
              </span>
            {/if}
            {#if payload.sosContact}
              <span class="rounded-sm border border-danger-red/40 bg-status-danger-bg px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-danger-red">
                SOS: {payload.sosContact}
              </span>
            {/if}
          </div>
          <h2
            id="crew-share-title"
            class="mt-1.5 font-display text-2xl font-extrabold uppercase leading-tight text-ink sm:text-3xl"
          >
            {payload.planName}
          </h2>
          <div class="mt-0.5 font-mono text-[11px] sm:text-xs tabular-nums text-ink-muted">
            {formatMetric(payload.distanceKm, 1, ' km')} · {formatElevation(payload.elevationGainM, { signed: true })} · {localeStore.t('Start', 'Mulai')} {formatClockTime(payload.startTimeISO, 0)} · {localeStore.t('Goal', 'Target')} {formatDuration(payload.targetTotalSec, { compact: true })} · {localeStore.t('Base', 'Dasar')} {formatPace(payload.baseFlatPaceSecPerKm)}
          </div>
        </div>

        <button
          type="button"
          onclick={onDismiss}
          aria-label={localeStore.t('Close crew sheet', 'Tutup lembar kru')}
          class="ta-no-print inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <!-- Action Strip -->
      <div class="ta-no-print mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-grid-line pt-2.5">
        <div class="font-mono text-[11px] tabular-nums text-ink-muted">
          {localeStore.t('Fuel', 'Nutrisi')} {payload.nutritionTargets.carbsPerHr}g/h · {payload.nutritionTargets.fluidsMlPerHr}ml/h · {payload.nutritionTargets.sodiumMgPerHr ?? 600}mg Na/h
        </div>
        <div class="flex flex-wrap items-center gap-2">
          {#if onOpenInStudio}
            <button
              type="button"
              onclick={onOpenInStudio}
              class="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">edit</span>
              <span>{localeStore.t('Edit in Studio', 'Edit di Studio')}</span>
            </button>
          {/if}
          <button
            type="button"
            onclick={() => window.print()}
            class="inline-flex items-center gap-1.5 rounded-md bg-trail-emerald px-3 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">print</span>
            <span>{localeStore.t('Print Crew Sheet', 'Cetak Lembar Kru')}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Scrollable Split Sheet -->
    <div class="ta-print-body flex-1 overflow-y-auto">
      <div class="overflow-x-auto ta-print-overflow-visible">
        <table class="w-full min-w-[600px] border-collapse text-left">
          <thead>
            <tr class="border-b border-grid-line bg-sheet-alt font-mono text-[10px] uppercase text-ink-muted">
              <th class="px-3.5 py-2.5">Checkpoint</th>
              <th class="px-2.5 py-2.5 text-right">KM</th>
              <th class="px-2.5 py-2.5 text-right">ETA</th>
              <th class="px-2.5 py-2.5 text-right">{localeStore.t('Rest', 'Ist')}</th>
              <th class="px-2.5 py-2.5 text-right">ETD</th>
              <th class="px-2.5 py-2.5 text-right">{localeStore.t('COT (Clock / Margin)', 'COT (Jam / Margin)')}</th>
              {#if hasCarry}
                <th class="px-2.5 py-2.5 text-right">{localeStore.t('Carry', 'Bawaan')}</th>
              {/if}
              <th class="px-3.5 py-2.5">{localeStore.t('Crew / Drop-Bag Note', 'Catatan Kru / Drop-Bag')}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-grid-line text-sm">
            {#each payload.legs as leg, i (`${leg.name}-${i}`)}
              <tr>
                <td class="px-3.5 py-2.5 font-sans text-xs sm:text-sm font-medium text-ink">
                  {leg.name}
                </td>
                <td class="px-2.5 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
                  {formatMetric(leg.km, 1)}
                </td>
                <td class="px-2.5 py-2.5 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap text-ink">
                  {formatClockTime(payload.startTimeISO, leg.etaSec)}
                </td>
                <td class="px-2.5 py-2.5 text-right font-mono text-xs tabular-nums text-ink-muted">
                  {leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—'}
                </td>
                <td class="px-2.5 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap text-ink">
                  {formatClockTime(payload.startTimeISO, leg.etdSec)}
                </td>
                <td class="px-2.5 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                  {#if leg.cotSec !== null}
                    <div class="text-[11px] font-semibold text-ink">
                      {formatClockTime(payload.startTimeISO, leg.cotSec)}
                    </div>
                    <span
                      class="mt-0.5 inline-flex rounded-sm px-1.5 py-0.25 text-[10px] font-semibold {cotBadgeClasses(leg.status)}"
                    >
                      {formatCotMargin(leg.marginSec)}
                    </span>
                  {:else}
                    <span class="text-ink-muted">—</span>
                  {/if}
                </td>
                {#if hasCarry}
                  <td class="px-2.5 py-2.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap text-ink-muted">
                    {leg.carry ?? '—'}
                  </td>
                {/if}
                <td class="px-3.5 py-2.5 font-sans text-xs text-ink-muted">
                  {leg.note ?? '—'}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</div>
