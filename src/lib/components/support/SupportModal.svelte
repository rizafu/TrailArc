<script lang="ts">
  import { tick } from 'svelte';
  import {
    computeFundingProgress,
    FALLBACK_FUNDING_STATUS,
    formatIdr,
    parseFundingStatus,
    SUPPORT_TIERS,
    type FundingStatus,
  } from '../../engine/index.ts';

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();

  let funding = $state<FundingStatus>({ ...FALLBACK_FUNDING_STATUS });
  let hasLoadedRemote = $state(false);
  let isLoading = $state(false);
  let dialogEl: HTMLDivElement | null = $state(null);
  let previousFocus: HTMLElement | null = null;

  const progress = $derived(computeFundingProgress(funding));

  const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  async function loadFundingStatus() {
    if (hasLoadedRemote || isLoading) return;
    isLoading = true;
    try {
      const res = await fetch('./data/funding.json', { cache: 'no-store' });
      if (res.ok) {
        const json: unknown = await res.json();
        funding = parseFundingStatus(json);
        hasLoadedRemote = true;
      }
    } catch {
      // Graceful offline fallback already loaded in funding state
    } finally {
      isLoading = false;
    }
  }

  $effect(() => {
    if (!open) return;

    previousFocus =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    void loadFundingStatus();

    void tick().then(() => {
      if (!dialogEl) return;
      const focusables = dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      (focusables[0] ?? dialogEl).focus();
    });

    return () => {
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (!open) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
      return;
    }

    if (e.key === 'Tab' && dialogEl) {
      const focusables = Array.from(
        dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      e.preventDefault();
      const active = document.activeElement as HTMLElement | null;
      const currentIdx = active ? focusables.indexOf(active) : -1;
      const nextIdx = e.shiftKey
        ? currentIdx <= 0
          ? focusables.length - 1
          : currentIdx - 1
        : (currentIdx + 1) % focusables.length;
      focusables[nextIdx]!.focus();
    }
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) {
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    onclick={handleBackdropClick}
    class="ta-no-print fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3 sm:p-4"
  >
    <div
      bind:this={dialogEl}
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
      class="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low focus:outline-none"
    >
      <!-- High-Contrast Cartographic Header -->
      <div class="flex items-start justify-between gap-3 border-b border-ink bg-[#0F172A] px-4 py-4 text-white sm:px-5">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="inline-flex items-center gap-1 rounded-[2px] bg-[#15803D] px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-white"
            >
              <span class="h-1.5 w-1.5 rounded-full bg-[#F97316]" aria-hidden="true"></span>
              100% Free &amp; Open-Source
            </span>
            <span class="font-mono text-[10px] uppercase tracking-wider text-[#94A3B8]">
              Zero Paywalls · Zero Ads
            </span>
          </div>
          <h2
            id="support-modal-title"
            class="mt-1.5 font-display text-[26px] font-extrabold uppercase leading-tight tracking-tight text-white"
          >
            Support TrailArc <span class="font-normal text-[#4ADE80]">· trailarc.run</span>
          </h2>
          <p class="mt-0.5 font-sans text-xs text-[#E2E8F0]">
            Client-side trail planning with <span class="font-mono font-semibold text-[#4ADE80]">Rp 0</span> server bills — tips go straight to annual domain renewal.
          </p>
        </div>

        <button
          type="button"
          onclick={onClose}
          aria-label="Close support dialog"
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-white/25 text-[#E2E8F0] hover:bg-white/10 hover:text-white transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <!-- Scrollable Body -->
      <div class="space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        <!-- Annual Domain Fund Progress -->
        <section
          aria-label="Annual domain renewal fund progress"
          class="rounded-[2px] border border-ink bg-sheet-alt p-3.5"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <span class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {funding.label}
            </span>
            <span class="font-mono text-xs font-semibold tabular-nums text-trail-emerald">
              {progress.percent}% funded
            </span>
          </div>

          <div
            class="mt-2 h-2 w-full overflow-hidden rounded-[2px] border border-ink/20 bg-grid-line"
            role="progressbar"
            aria-valuenow={progress.clampedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={funding.label}
          >
            <div
              class="h-full bg-trail-emerald transition-all duration-300"
              style="width: {progress.clampedPercent}%"
            ></div>
          </div>

          <div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-mono font-semibold tabular-nums text-ink">
              {formatIdr(funding.raisedIdr)}
              <span class="font-normal text-ink-muted">
                / {formatIdr(funding.targetIdr)} goal
              </span>
            </span>
            <span class="font-mono tabular-nums text-ink-muted">
              {#if progress.isFunded}
                {funding.year} goal reached — thank you!
              {:else}
                {formatIdr(progress.remainingIdr)} remaining
              {/if}
            </span>
          </div>

          <div class="mt-3 grid grid-cols-2 gap-2 border-t border-outline-variant pt-3">
            <div class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-2.5 py-2">
              <div class="text-label-sm uppercase text-on-surface-variant">Hosting &amp; CDN</div>
              <div class="mt-0.5 flex items-baseline gap-1 telemetry text-[19px] sm:text-metric-md font-bold text-status-safe">
                <span>{formatIdr(funding.hostingCostIdr)}</span>
                <span class="whitespace-nowrap text-[12px] font-normal text-on-surface-variant">/ yr</span>
              </div>
              <div class="text-[11px] text-on-surface-variant">GitHub Pages + Cloudflare Free</div>
            </div>

            <div class="rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-2.5 py-2">
              <div class="text-label-sm uppercase text-on-surface-variant">Domain Renewal</div>
              <div class="mt-0.5 flex items-baseline gap-1 telemetry text-[19px] sm:text-metric-md font-bold text-telemetry-ink">
                <span>{formatIdr(funding.targetIdr)}</span>
                <span class="whitespace-nowrap text-[12px] font-normal text-on-surface-variant">/ yr</span>
              </div>
              <div class="text-[11px] text-on-surface-variant">trailarc.run + ICANN fees</div>
            </div>
          </div>
        </section>

        <!-- Trail-Themed Micro-Tiers -->
        <section aria-label="Trail support tiers">
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-label-sm uppercase text-on-surface-variant">
              Trail-Sized Community Tips
            </h3>
            <span class="text-[11px] text-on-surface-variant">
              Updated {funding.lastUpdated}
            </span>
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {#each SUPPORT_TIERS as tier (tier.id)}
              <div
                class="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container p-3"
              >
                <div>
                  <div class="flex items-center justify-between gap-1.5">
                    <span class="material-symbols-outlined text-[18px] text-[#F97316]" aria-hidden="true">
                      {tier.icon}
                    </span>
                    <span class="telemetry text-metric-sm font-bold text-primary">
                      {formatIdr(tier.amountIdr)}
                    </span>
                  </div>
                  <div class="mt-1.5 text-label-md font-semibold text-on-surface">
                    {tier.title}
                  </div>
                </div>
                <p class="mt-1 text-[12px] leading-snug text-on-surface-variant">
                  “{tier.note}”
                </p>
              </div>
            {/each}
          </div>
        </section>

        <!-- Dual-Channel Donation CTAs -->
        <section aria-label="Donation platforms" class="space-y-2.5 pt-1">
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {#if funding.trakteerUrl}
              <a
                href={funding.trakteerUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-between gap-2 rounded bg-primary px-4 py-3 text-primary-on hover:bg-primary-hover transition-colors duration-state-change"
              >
                <div class="min-w-0">
                  <div class="text-label-lg font-semibold leading-tight">
                    Support via Trakteer
                  </div>
                  <div class="mt-0.5 text-[11px] opacity-90">
                    QRIS · GoPay · OVO · DANA · Bank VA
                  </div>
                </div>
                <span class="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">
                  open_in_new
                </span>
              </a>
            {/if}

            {#if funding.kofiUrl}
              <a
                href={funding.kofiUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-between gap-2 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-4 py-3 text-on-surface hover:border-primary hover:text-primary transition-colors duration-state-change"
              >
                <div class="min-w-0">
                  <div class="text-label-lg font-semibold leading-tight">
                    Support via Ko-fi
                  </div>
                  <div class="mt-0.5 text-[11px] text-on-surface-variant">
                    International · Cards / PayPal · 0% tip fee
                  </div>
                </div>
                <span class="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">
                  open_in_new
                </span>
              </a>
            {/if}
          </div>

          {#if funding.githubSponsorsUrl}
            <a
              href={funding.githubSponsorsUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="flex w-full items-center justify-center gap-2 rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container px-4 py-2 text-label-md text-on-surface hover:border-primary hover:text-primary transition-colors duration-state-change"
            >
              <span class="material-symbols-outlined text-[16px]" aria-hidden="true">favorite</span>
              <span>GitHub Sponsors</span>
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">open_in_new</span>
            </a>
          {/if}

          <p class="text-center text-[11px] text-on-surface-variant">
            Every TrailArc feature — GPX Pace Studio, 3D maps, Lock-Screen Cards, and Race Calendar — stays 100% free forever.
          </p>
        </section>
      </div>
    </div>
  </div>
{/if}
