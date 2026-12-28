<script lang="ts">
  import { localeStore } from '../stores/locale.svelte.ts';
  import { supportPromptStore } from '../stores/supportPromptStore.svelte.ts';

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();

  $effect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="ta-no-print fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="about-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div
      class="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-lg border-t border-outline-variant bg-sheet sm:rounded-lg sm:border"
    >
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-grid-line bg-sheet-alt px-4 py-4 sm:px-5">
        <div class="flex items-center gap-3 min-w-0">
          <img
            src="/brand/trailarc-logo.png"
            alt="TrailArc logo"
            width="36"
            height="36"
            class="h-9 w-9 shrink-0 rounded-full border border-outline-variant dark:bg-[#F5F3EE] dark:p-0.5"
          />
          <div class="min-w-0">
            <h2
              id="about-modal-title"
              class="font-display text-2xl font-extrabold uppercase leading-tight tracking-tight text-ink"
            >
              {localeStore.t('About TrailArc', 'Tentang TrailArc')}
            </h2>
            <p class="font-mono text-[11px] text-ink-muted">
              trailarc.run · {localeStore.t('Open-Source Trail & Ultra Planner', 'Perencana Trail & Ultra Open-Source')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label={localeStore.t('Close about dialog', 'Tutup dialog tentang')}
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        <!-- Mission -->
        <section class="space-y-2 font-sans text-xs sm:text-[13px] leading-relaxed text-ink-muted">
          <p>
            {localeStore.t(
              'TrailArc is an independent, 100% static ultramarathon and trail running planner built for runners and support crews across Indonesia and Asia. It brings together verified race calendars, Minetti grade-adjusted GPX pacing, Bassett >1,500m altitude modeling, fueling & sodium strategy, and race-day exports — with zero accounts, zero paywalls, and zero ads or tracking cookies.',
              'TrailArc adalah perencana lari trail dan ultramarathon yang 100% statis dan independen, dibuat untuk pelari dan kru pendukung di Indonesia dan Asia. Menggabungkan kalender lomba terverifikasi, pacing GPX berbasis gradien Minetti, penalti ketinggian Bassett >1.500m, strategi nutrisi & natrium, serta ekspor hari-H lomba — tanpa akun, tanpa paywall, dan tanpa iklan atau cookie pelacak.',
            )}
          </p>
        </section>

        <!-- Developer Credit -->
        <section class="rounded-md border border-outline-variant bg-sheet-alt p-3.5">
          <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {localeStore.t('Developer Behind TrailArc', 'Pengembang di Balik TrailArc')}
          </div>
          <div class="mt-2 flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="font-sans text-sm font-semibold text-ink">
                Riza Fu <span class="font-mono text-xs font-normal text-ink-muted">(@rizafu)</span>
              </div>
              <p class="mt-0.5 font-sans text-xs text-ink-muted">
                {localeStore.t(
                  'Independent developer & trail runner building open tools for the mountain running community.',
                  'Pengembang independen & pelari trail yang membangun alat terbuka untuk komunitas lari gunung.',
                )}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <a
                href="https://github.com/rizafu"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
              >
                <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                </svg>
                <span>github.com/rizafu</span>
              </a>
              <a
                href="https://github.com/rizafu/TrailArc"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 font-sans text-xs font-medium text-ink-muted hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
              >
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">code</span>
                <span>{localeStore.t('Source Repo', 'Repositori')}</span>
              </a>
            </div>
          </div>
        </section>

        <!-- Social & Contact Channels -->
        <section aria-label={localeStore.t('Social and contact links', 'Tautan sosial dan kontak')}>
          <div class="mb-2 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {localeStore.t('Connect & Follow TrailArc', 'Terhubung & Ikuti TrailArc')}
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <!-- Instagram -->
            <a
              href="https://instagram.com/trailarc"
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center justify-between gap-2.5 rounded-md border border-outline-variant bg-sheet p-3 hover:border-trail-emerald transition-colors duration-100"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet-alt text-ink">
                  <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                  </svg>
                </span>
                <div class="min-w-0">
                  <div class="font-sans text-xs font-semibold text-ink">Instagram</div>
                  <div class="truncate font-mono text-[11px] text-ink-muted">@trailarc</div>
                </div>
              </div>
              <span class="material-symbols-outlined shrink-0 text-[16px] text-ink-muted" aria-hidden="true">open_in_new</span>
            </a>

            <!-- Threads -->
            <a
              href="https://www.threads.net/@trailarc"
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center justify-between gap-2.5 rounded-md border border-outline-variant bg-sheet p-3 hover:border-trail-emerald transition-colors duration-100"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet-alt text-ink">
                  <svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221Z" />
                  </svg>
                </span>
                <div class="min-w-0">
                  <div class="font-sans text-xs font-semibold text-ink">Threads</div>
                  <div class="truncate font-mono text-[11px] text-ink-muted">@trailarc</div>
                </div>
              </div>
              <span class="material-symbols-outlined shrink-0 text-[16px] text-ink-muted" aria-hidden="true">open_in_new</span>
            </a>

            <!-- Email -->
            <a
              href="mailto:trailarcrun@gmail.com"
              class="flex items-center justify-between gap-2.5 rounded-md border border-outline-variant bg-sheet p-3 hover:border-trail-emerald transition-colors duration-100 sm:col-span-2"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet-alt text-ink">
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">mail</span>
                </span>
                <div class="min-w-0">
                  <div class="font-sans text-xs font-semibold text-ink">
                    {localeStore.t('Email (Feedback, Race Updates & GPX Submissions)', 'Email (Masukan, Update Lomba & Kirim GPX)')}
                  </div>
                  <div class="truncate font-mono text-[11px] text-trail-emerald">trailarcrun@gmail.com</div>
                </div>
              </div>
              <span class="material-symbols-outlined shrink-0 text-[16px] text-ink-muted" aria-hidden="true">arrow_outward</span>
            </a>
          </div>
        </section>
      </div>

      <!-- Footer -->
      <div class="flex items-center justify-between gap-2 border-t border-grid-line bg-sheet-alt px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5">
        <button
          type="button"
          onclick={() => {
            onClose();
            supportPromptStore.openModal();
          }}
          class="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-sheet px-3 py-1.5 font-sans text-xs font-semibold text-ink hover:border-trail-emerald hover:text-trail-emerald transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">volunteer_activism</span>
          <span>{localeStore.t('Support TrailArc', 'Dukung TrailArc')}</span>
        </button>

        <button
          type="button"
          onclick={onClose}
          class="rounded-md bg-trail-emerald px-4 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          {localeStore.t('Close', 'Tutup')}
        </button>
      </div>
    </div>
  </div>
{/if}
