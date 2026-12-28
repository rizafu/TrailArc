<script lang="ts">
  import { supportPromptStore } from '../../stores/supportPromptStore.svelte.ts';
  import { localeStore } from '../../stores/locale.svelte.ts';
</script>

{#if supportPromptStore.toastVisible}
  <aside
    role="status"
    aria-live="polite"
    class="ta-no-print fixed bottom-20 left-3 right-3 z-[60] sm:left-auto sm:right-4 sm:w-[400px] md:bottom-4"
  >
    <div
      class="rounded-lg border border-outline-variant border-l-4 border-l-trail-emerald bg-sheet p-3.5"
    >
      <div class="flex items-start justify-between gap-2.5">
        <div class="flex items-start gap-2.5 min-w-0">
          <span
            class="material-symbols-outlined mt-0.5 shrink-0 text-[20px] text-trail-emerald"
            aria-hidden="true"
          >
            check_circle
          </span>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-sans text-xs font-semibold text-ink">
                {localeStore.t('Pace plan exported — have a strong race!', 'Rencana pace diekspor — semoga sukses di race!')}
              </span>
              {#if supportPromptStore.lastExportLabel}
                <span
                  class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald"
                >
                  {supportPromptStore.lastExportLabel}
                </span>
              {/if}
            </div>
            <p class="mt-1 font-sans text-xs text-ink-muted">
              {localeStore.t('TrailArc is 100% free & open-source. Help keep', 'TrailArc 100% gratis & open-source. Bantu jaga')} <span class="font-mono font-medium text-ink">trailarc.run</span> {localeStore.t('online?', 'tetap online?')}
            </p>
            <div class="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onclick={() => supportPromptStore.openModal()}
                class="inline-flex items-center gap-1.5 rounded-md bg-trail-emerald px-3 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                  volunteer_activism
                </span>
                <span>{localeStore.t('Support TrailArc', 'Dukung TrailArc')}</span>
              </button>
              <button
                type="button"
                onclick={() => supportPromptStore.dismissToast()}
                class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
              >
                {localeStore.t('Maybe later', 'Nanti saja')}
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onclick={() => supportPromptStore.dismissToast()}
          aria-label={localeStore.t('Dismiss support message', 'Tutup pesan dukungan')}
          class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-outline-variant text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
        </button>
      </div>
    </div>
  </aside>
{/if}
