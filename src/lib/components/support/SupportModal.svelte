<script lang="ts">
  import { tick } from 'svelte';
  import {
    FALLBACK_FUNDING_STATUS,
    formatIdr,
    parseFundingStatus,
    SUPPORT_TIERS,
    type FundingStatus,
  } from '../../engine/index.ts';
  import { localeStore } from '../../stores/locale.svelte.ts';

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
      class="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-outline-variant bg-sheet focus:outline-none"
    >
      <!-- Calm Editorial Header -->
      <div class="flex items-start justify-between gap-3 border-b border-grid-line bg-sheet-alt px-4 py-4 sm:px-5">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="inline-flex items-center rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-trail-emerald"
            >
              {localeStore.t('100% Free & Open-Source', '100% Gratis & Open-Source')}
            </span>
            <span class="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {localeStore.t('Zero Paywalls · Zero Ads', 'Tanpa Paywall · Tanpa Iklan')}
            </span>
          </div>
          <h2
            id="support-modal-title"
            class="mt-1.5 font-display text-[26px] font-extrabold uppercase leading-tight tracking-tight text-ink"
          >
            {localeStore.t('Support TrailArc', 'Dukung TrailArc')} <span class="font-normal text-trail-emerald">· trailarc.run</span>
          </h2>
          <p class="mt-0.5 font-sans text-xs text-ink-muted">
            {localeStore.t(
              'Built independently for the trail running community. Optional tips help keep trailarc.run online, ad-free, and actively maintained.',
              'Dibangun secara independen untuk komunitas lari trail. Dukungan sukarela membantu menjaga trailarc.run tetap online, bebas iklan, dan terus diperbarui.',
            )}
          </p>
        </div>

        <button
          type="button"
          onclick={onClose}
          aria-label={localeStore.t('Close support dialog', 'Tutup dialog dukungan')}
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <!-- Scrollable Body -->
      <div class="space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        <!-- Trail-Themed Micro-Tiers -->
        <section aria-label={localeStore.t('Trail support tiers', 'Pilihan dukungan komunitas')}>
          <div class="mb-2 flex items-center justify-between">
            <h3 class="font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              {localeStore.t('Trail-Sized Community Tips', 'Dukungan Ala Pelari Trail')}
            </h3>
            <span class="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {localeStore.t('100% Optional', '100% Sukarela')}
            </span>
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {#each SUPPORT_TIERS as tier (tier.id)}
              <div
                class="flex flex-col justify-between rounded-md border border-outline-variant bg-sheet-alt p-3"
              >
                <div>
                  <div class="flex items-center justify-between gap-1.5">
                    <span class="material-symbols-outlined text-[18px] text-summit-orange" aria-hidden="true">
                      {tier.icon}
                    </span>
                    <span class="font-mono text-sm font-bold tabular-nums text-trail-emerald">
                      {formatIdr(tier.amountIdr)}
                    </span>
                  </div>
                  <div class="mt-1.5 font-sans text-xs font-semibold text-ink">
                    {tier.title}
                  </div>
                </div>
                <p class="mt-1 font-sans text-[11.5px] leading-snug text-ink-muted">
                  “{tier.note}”
                </p>
              </div>
            {/each}
          </div>
        </section>

        <!-- Dual-Channel Donation CTAs -->
        <section aria-label={localeStore.t('Donation platforms', 'Platform donasi')} class="space-y-2.5 pt-1">
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {#if funding.trakteerUrl}
              <a
                href={funding.trakteerUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-between gap-2 rounded-md bg-trail-emerald px-4 py-3 text-white hover:bg-primary-hover transition-colors duration-100"
              >
                <div class="min-w-0">
                  <div class="font-sans text-sm font-semibold leading-tight">
                    {localeStore.t('Support via Trakteer', 'Dukung via Trakteer')}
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
                class="flex items-center justify-between gap-2 rounded-md border border-outline-variant bg-sheet px-4 py-3 text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
              >
                <div class="min-w-0">
                  <div class="font-sans text-sm font-semibold leading-tight">
                    {localeStore.t('Support via Ko-fi', 'Dukung via Ko-fi')}
                  </div>
                  <div class="mt-0.5 text-[11px] text-ink-muted">
                    {localeStore.t('International · Cards / PayPal · 0% tip fee', 'Internasional · Kartu / PayPal · 0% potongan')}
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
              class="flex w-full items-center justify-center gap-2 rounded-md border border-outline-variant bg-sheet-alt px-4 py-2 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[16px]" aria-hidden="true">favorite</span>
              <span>GitHub Sponsors</span>
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">open_in_new</span>
            </a>
          {/if}

          <p class="text-center font-sans text-[11px] text-ink-muted">
            {localeStore.t(
              'Every TrailArc feature — GPX Pace Studio, 3D maps, Lock-Screen Cards, and Race Calendar — stays 100% free forever.',
              'Semua fitur TrailArc — GPX Pace Studio, peta 3D, Kartu Lock-Screen, dan Kalender Lomba — tetap 100% gratis selamanya.',
            )}
          </p>
        </section>
      </div>
    </div>
  </div>
{/if}
