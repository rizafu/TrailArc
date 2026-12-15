<script lang="ts">
  import { supportPromptStore } from '../../stores/supportPromptStore.svelte.ts';
</script>

{#if supportPromptStore.toastVisible}
  <aside
    role="status"
    aria-live="polite"
    class="ta-no-print fixed bottom-20 left-3 right-3 z-[60] sm:left-auto sm:right-4 sm:w-[400px] md:bottom-4"
  >
    <div
      class="rounded-md border border-outline-variant border-l-4 border-l-primary bg-surface-container-lowest dark:bg-surface-container-low p-3.5"
    >
      <div class="flex items-start justify-between gap-2.5">
        <div class="flex items-start gap-2.5 min-w-0">
          <span
            class="material-symbols-outlined mt-0.5 shrink-0 text-[20px] text-primary"
            aria-hidden="true"
          >
            check_circle
          </span>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-label-md font-semibold text-on-surface">
                Pace plan exported — have a strong race!
              </span>
              {#if supportPromptStore.lastExportLabel}
                <span
                  class="rounded-sm bg-secondary-container px-1.5 py-0.5 telemetry text-[11px] font-semibold uppercase text-secondary-on-container"
                >
                  {supportPromptStore.lastExportLabel}
                </span>
              {/if}
            </div>
            <p class="mt-1 text-body-sm text-on-surface-variant">
              TrailArc is 100% free &amp; open-source. Help keep <span class="font-medium text-on-surface">trailarc.run</span> online?
            </p>
            <div class="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onclick={() => supportPromptStore.openModal()}
                class="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 text-label-md text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                  volunteer_activism
                </span>
                <span>Support TrailArc</span>
              </button>
              <button
                type="button"
                onclick={() => supportPromptStore.dismissToast()}
                class="rounded border border-outline-variant px-2.5 py-1.5 text-label-md text-on-surface-variant hover:text-on-surface transition-colors duration-state-change"
              >
                Maybe later
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onclick={() => supportPromptStore.dismissToast()}
          aria-label="Dismiss support message"
          class="shrink-0 rounded p-0.5 text-on-surface-variant hover:bg-surface-container-low dark:hover:bg-surface-container hover:text-on-surface"
        >
          <span class="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>
    </div>
  </aside>
{/if}
