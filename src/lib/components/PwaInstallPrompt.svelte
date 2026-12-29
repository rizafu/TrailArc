<script lang="ts">
  import { pwaStore } from '../stores/pwaStore.svelte.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  const visible = $derived(pwaStore.showAndroidInstallPopup || pwaStore.showIosInstallBanner);
</script>

{#if visible}
  <aside
    aria-label={localeStore.t('Install TrailArc app', 'Pasang aplikasi TrailArc')}
    class="ta-no-print fixed z-40 inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:inset-x-auto md:right-5 md:bottom-5 md:w-[360px] rounded-md border border-ink/25 dark:border-outline-variant bg-sheet p-3.5"
  >
    <div class="flex items-start gap-3">
      <img
        src="/brand/trailarc-logo.png"
        alt="TrailArc"
        width="36"
        height="36"
        class="mt-0.5 h-9 w-9 shrink-0 rounded-full border border-outline-variant dark:bg-[#F5F3EE] dark:p-0.5"
      />

      <div class="min-w-0 flex-1">
        <div class="flex items-start justify-between gap-2">
          <p class="font-sans text-sm font-semibold leading-tight text-ink">
            {localeStore.t('Install TrailArc App', 'Pasang Aplikasi TrailArc')}
          </p>
          <button
            type="button"
            onclick={() =>
              pwaStore.showAndroidInstallPopup
                ? pwaStore.dismissAndroidInstallPopup()
                : pwaStore.dismissIosInstallBanner()}
            aria-label={localeStore.t('Dismiss install prompt', 'Tutup ajakan pasang aplikasi')}
            class="-mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-sheet-alt hover:text-ink transition-colors duration-100"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
          </button>
        </div>

        {#if pwaStore.showAndroidInstallPopup}
          <p class="mt-1 font-sans text-xs leading-snug text-ink-muted">
            {localeStore.t(
              'Offline GPX maps, pace splits & faster launch from your home screen.',
              'Peta GPX offline, split pace & akses lebih cepat dari layar utama.',
            )}
          </p>

          <div class="mt-3 flex items-center gap-2">
            <button
              type="button"
              onclick={() => pwaStore.promptInstall()}
              class="inline-flex h-8 items-center gap-1.5 rounded-md bg-trail-emerald px-3 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">
                install_mobile
              </span>
              <span>{localeStore.t('Install', 'Pasang')}</span>
            </button>

            <button
              type="button"
              onclick={() => pwaStore.dismissAndroidInstallPopup()}
              class="inline-flex h-8 items-center rounded-md border border-outline-variant bg-sheet-alt px-3 font-sans text-xs font-medium text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
            >
              {localeStore.t('Later', 'Nanti')}
            </button>
          </div>
        {:else}
          <p class="mt-1 font-sans text-xs leading-snug text-ink-muted">
            {localeStore.t('Tap', 'Ketuk')}
            <strong class="font-semibold text-ink">
              {localeStore.t('Share', 'Bagikan')}
            </strong>
            →
            <strong class="font-semibold text-ink">
              {localeStore.t('Add to Home Screen', 'Tambah ke Layar Utama')}
            </strong>
            ({localeStore.t('Open as Web App', 'Buka sebagai App Web')})
            {localeStore.t('for offline trail access.', 'untuk akses trail offline.')}
          </p>
        {/if}
      </div>
    </div>
  </aside>
{/if}
