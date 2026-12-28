<script lang="ts">
  import { pwaStore } from '../stores/pwaStore.svelte.ts';
</script>

{#if pwaStore.showIosInstallBanner}
  <aside
    aria-label="Install TrailArc on iOS"
    class="ta-no-print border-b border-ink bg-sheet-alt px-3 py-2 text-xs text-ink"
  >
    <div class="mx-auto flex max-w-[1440px] items-center justify-between gap-2.5">
      <div class="flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined shrink-0 text-[18px] text-trail-emerald" aria-hidden="true">
          ios_share
        </span>
        <p class="font-sans leading-snug text-ink">
          <strong class="font-semibold">Install TrailArc for offline trail use:</strong>
          tap <strong class="font-semibold">Share</strong> →
          <strong class="font-semibold">Add to Home Screen</strong>
          <span class="text-ink-muted">(enable Open as Web App)</span>
        </p>
      </div>
      <button
        type="button"
        onclick={() => pwaStore.dismissIosInstallBanner()}
        aria-label="Dismiss iOS install banner"
        class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-ink/35 bg-sheet text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
      </button>
    </div>
  </aside>
{/if}
