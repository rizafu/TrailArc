<script lang="ts">
  export type LegalTab = 'privacy' | 'tnc' | 'disclaimer';

  interface Props {
    open: boolean;
    initialTab?: LegalTab;
    onClose: () => void;
  }

  let { open, initialTab = 'privacy', onClose }: Props = $props();

  let activeTab = $state<LegalTab>('privacy');

  $effect(() => {
    if (open) {
      activeTab = initialTab;
    }
  });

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

  const TABS: Array<{ id: LegalTab; label: string }> = [
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'tnc', label: 'Terms & Conditions' },
    { id: 'disclaimer', label: 'Disclaimer' },
  ];
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="ta-no-print fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="legal-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div
      class="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-lg border-t border-outline-variant bg-sheet sm:rounded-lg sm:border"
    >
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-grid-line bg-sheet-alt px-4 py-3.5 sm:px-5">
        <div class="flex items-start gap-2.5 min-w-0">
          <span class="material-symbols-outlined mt-0.5 text-[20px] text-trail-emerald" aria-hidden="true">
            gavel
          </span>
          <div>
            <h2
              id="legal-modal-title"
              class="font-display text-xl font-extrabold uppercase tracking-tight text-ink"
            >
              Trust, Privacy &amp; Legal
            </h2>
            <p class="mt-0.5 font-sans text-xs text-ink-muted">
              TrailArc (trailarc.run) · 100% Static, Zero-Backend Trail Planner
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label="Close legal dialog"
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <!-- Segmented Tabs -->
      <div class="border-b border-grid-line bg-sheet px-4 py-2.5 sm:px-5">
        <div
          class="grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
          role="tablist"
          aria-label="Legal sections"
        >
          {#each TABS as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onclick={() => (activeTab = tab.id)}
              class="rounded px-2 py-1.5 font-sans text-xs font-semibold transition-colors duration-100 {activeTab === tab.id
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
            >
              {tab.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-4 overflow-y-auto px-4 py-4 font-sans text-xs leading-relaxed text-ink-muted sm:px-5 sm:text-[13px]">
        {#if activeTab === 'privacy'}
          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              100% Client-Side &amp; Zero Tracking
            </h3>
            <p>
              TrailArc operates entirely in your browser as a static web application hosted on GitHub Pages. We do not run a backend server or database, do not require accounts or logins, and do not use advertising trackers or third-party behavioral analytics cookies.
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Local Browser Storage &amp; Uploaded GPX Files
            </h3>
            <p>
              Your ITRA/Road readiness profile, Season Arc races, and edited GPX pace plans are stored locally on your device using <code class="font-mono text-ink">localStorage</code> and IndexedDB. Any custom <code class="font-mono text-ink">.gpx</code> file you drop into Pace Studio is parsed on-device inside a local Web Worker and is never uploaded to any server.
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Shareable URL Links &amp; External Requests
            </h3>
            <p>
              When you generate a <code class="font-mono text-ink">#plan=</code>, <code class="font-mono text-ink">#crew=</code>, or <code class="font-mono text-ink">#season=</code> link, your plan data is compressed directly inside the URL fragment (which is never sent to web servers). When viewing interactive maps or fetching route weather, your browser requests public map tiles (OpenTopoMap / Esri World Imagery) or forecasts (Open-Meteo) using only route coordinates.
            </p>
          </section>
        {:else if activeTab === 'tnc'}
          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Free &amp; Open Use
            </h3>
            <p>
              TrailArc (<code class="font-mono text-ink">trailarc.run</code>) is provided free of charge, “as is” and “as available”, without warranties of any kind. You may freely use, print, export, and share your generated pace plans, OLED lock-screen cards, vest cards, wristbands, and crew sheets for personal race preparation and crewing.
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Race Catalog, GPX Attribution &amp; Trademarks
            </h3>
            <p>
              Event names, logos, ITRA, UTMB, World Trail Majors, Asia Trail Master, and Skyrunner references belong to their respective organizers and federations. TrailArc is an independent community planning tool and is not officially affiliated with or endorsed by any race organizer. Hosted GPX files link directly to official organizer sources.
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Limitation of Liability
            </h3>
            <p>
              By using TrailArc, you agree that the authors and contributors are not liable for missed cut-offs, race DNFs, route changes, equipment failures, or personal injury resulting from reliance on computed estimates or third-party data.
            </p>
          </section>
        {:else}
          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Planning Aid Only — Official Briefings Govern
            </h3>
            <p>
              All predicted splits, cut-off (COT/COP) margins, altitude penalties, and readiness verdicts are mathematical approximations based on GPX elevation geometry and published sports-science models. Race organizers frequently adjust course routing, flag-off times, aid-station locations, and cut-offs due to weather or safety. Always follow the official race briefing and marshal instructions.
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Mountain Safety &amp; Nutrition Guidance
            </h3>
            <p>
              Trail ultramarathons involve serious environmental risks including altitude illness, hypothermia, lightning, dehydration, and technical terrain. Fueling, hydration, and sodium calculations in Pace Studio are general endurance benchmarks — not medical advice. Adjust for heat, sweat rate, and personal tolerance, and consult a qualified physician or sports dietitian for medical guidance.
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              Catalog Accuracy &amp; Weather Forecasts
            </h3>
            <p>
              Event dates, fees, ITRA/UTMB points, and historical DNF% are compiled from public organizer sources and carry verification timestamps, but may change without notice. Open-Meteo alpine forecasts are model-based estimates and cannot replace local mountain weather advisories.
            </p>
          </section>
        {/if}
      </div>

      <!-- Footer -->
      <div class="flex items-center justify-between border-t border-grid-line bg-sheet-alt px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5">
        <span class="font-mono text-[11px] text-ink-muted">
          100% Free · Zero Login · Local-Only
        </span>
        <button
          type="button"
          onclick={onClose}
          class="rounded-md bg-trail-emerald px-4 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          Got It
        </button>
      </div>
    </div>
  </div>
{/if}
